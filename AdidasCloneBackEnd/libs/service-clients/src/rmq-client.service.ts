import { Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { ClientProxy, ClientProxyFactory, Transport } from '@nestjs/microservices';
import { randomUUID } from 'node:crypto';
import { lastValueFrom, timeout } from 'rxjs';
import { COMMAND_QUEUES, MessageActor } from '../../contracts/src';
import { DomainRpcException, mapDomainErrorCodeToStatus } from '../../bff-core/src/rfc7807.filter';
import { MetricsService } from '../../observability/src/metrics.service';
import { getActiveTraceContext } from '../../observability/src/tracing.middleware';
import { CatalogGrpcClient } from './catalog-grpc.client';
import { CircuitBreaker } from './circuit-breaker';
import { CustomerGrpcClient } from './customer-grpc.client';
import { OrderGrpcClient } from './order-grpc.client';
import { PromotionGrpcClient } from './promotion-grpc.client';

interface RmqReply<T> {
  ok: boolean;
  data?: T;
  error?: {
    code?: string;
    message?: string;
  };
  correlation_id?: string | null;
}

@Injectable()
export class RmqClientService implements OnModuleDestroy {
  private readonly logger = new Logger(RmqClientService.name);
  private readonly clients = new Map<string, ClientProxy>();
  private readonly grpcBreakers = {
    catalog: new CircuitBreaker({ failureThreshold: 5, cooldownMs: 15_000 }),
    customer: new CircuitBreaker({ failureThreshold: 5, cooldownMs: 15_000 }),
    order: new CircuitBreaker({ failureThreshold: 5, cooldownMs: 15_000 }),
    promotion: new CircuitBreaker({ failureThreshold: 5, cooldownMs: 15_000 })
  };

  constructor(
    @Optional() private readonly catalogGrpc?: CatalogGrpcClient,
    @Optional() private readonly customerGrpc?: CustomerGrpcClient,
    @Optional() private readonly orderGrpc?: OrderGrpcClient,
    @Optional() private readonly promotionGrpc?: PromotionGrpcClient,
    @Optional() private readonly metrics?: MetricsService
  ) {}

  getCircuitStates() {
    return {
      catalog: this.grpcBreakers.catalog.getSnapshot(),
      customer: this.grpcBreakers.customer.getSnapshot(),
      order: this.grpcBreakers.order.getSnapshot(),
      promotion: this.grpcBreakers.promotion.getSnapshot()
    };
  }

  onModuleDestroy() {
    for (const c of this.clients.values()) {
      c.close();
    }
    this.clients.clear();
  }

  private getUri(): string {
    const user = process.env.V2_GATEWAY_RMQ_USER || process.env.V2_RABBITMQ_USER || 'v2_local_user';
    const pass = process.env.V2_GATEWAY_RMQ_PASSWORD || process.env.V2_RABBITMQ_PASSWORD || '';
    const host = process.env.V2_GATEWAY_RMQ_HOST || '127.0.0.1';
    const port = process.env.V2_GATEWAY_RMQ_PORT || process.env.V2_RABBITMQ_HOST_PORT || '5672';
    return `amqp://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${host}:${port}`;
  }

  getClient(queue: string, dlxPrefix: string): ClientProxy {
    let client = this.clients.get(queue);
    if (!client) {
      client = ClientProxyFactory.create({
        transport: Transport.RMQ,
        options: {
          urls: [this.getUri()],
          queue,
          queueOptions: {
            durable: true,
            arguments: {
              'x-dead-letter-exchange': `${dlxPrefix}.dlx`,
              'x-dead-letter-routing-key': `${dlxPrefix}.failed`
            }
          }
        }
      });
      this.clients.set(queue, client);
    }
    return client;
  }

  async send<T>(
    queue: string,
    dlxPrefix: string,
    cmd: string,
    payload: Record<string, unknown>,
    actor: MessageActor,
    internalToken?: string,
    correlationId?: string
  ): Promise<T> {
    const client = this.getClient(queue, dlxPrefix);
    const trace = getActiveTraceContext();
    const corrId = correlationId || trace?.traceId || randomUUID();

    const envelope: Record<string, unknown> = {
      contract_version: 1,
      actor,
      payload,
      correlation_id: corrId,
      ...(trace ? { traceparent: trace.traceparent } : {})
    };

    if (internalToken) {
      envelope.internal_token = internalToken;
      envelope.admin_token = internalToken;
    }

    try {
      const res = await lastValueFrom(
        client.send<RmqReply<T>>({ cmd }, envelope).pipe(timeout(20_000))
      );

      if (!res || !res.ok) {
        const code = res?.error?.code || 'INTERNAL_ERROR';
        const msg = res?.error?.message || 'Domain call failed';
        throw new DomainRpcException(code, msg, mapDomainErrorCodeToStatus(code));
      }

      return res.data as T;
    } catch (err) {
      if (err instanceof DomainRpcException) throw err;
      const msg = err instanceof Error ? err.stack || err.message : JSON.stringify(err);
      this.logger.error(`RMQ RPC failed [${cmd} on ${queue}]: ${msg}`);
      throw new DomainRpcException(
        'DEPENDENCY_UNAVAILABLE',
        `Service dependency unavailable for command ${cmd}`,
        503
      );
    }
  }

  private async tryGrpcWithBreaker<T>(
    serviceName: keyof typeof this.grpcBreakers,
    cmd: string,
    call: () => Promise<T | null>
  ): Promise<T | null> {
    const breaker = this.grpcBreakers[serviceName];
    if (!breaker.canExecute()) {
      this.metrics?.recordGrpcCall(serviceName, cmd, 'CIRCUIT_OPEN', 0);
      return null;
    }
    const start = process.hrtime.bigint();
    try {
      const result = await call();
      const duration = Number(process.hrtime.bigint() - start) / 1e9;
      if (result !== null) {
        breaker.recordSuccess();
        this.metrics?.recordGrpcCall(serviceName, cmd, 'OK', duration);
        return result;
      }
      return null;
    } catch (err) {
      const duration = Number(process.hrtime.bigint() - start) / 1e9;
      if (err instanceof DomainRpcException && err.getStatus() < 500) {
        breaker.recordSuccess();
        this.metrics?.recordGrpcCall(serviceName, cmd, 'DOMAIN_ERROR', duration);
        throw err;
      }
      breaker.recordFailure();
      this.metrics?.recordGrpcCall(serviceName, cmd, 'ERROR', duration);
      this.logger.warn(
        `${serviceName} gRPC call failed for [${cmd}], falling back to RMQ: ${err instanceof Error ? err.message : String(err)}`
      );
      return null;
    }
  }

  async catalog<T>(cmd: string, payload: Record<string, unknown>, actor: MessageActor = { kind: 'guest' }): Promise<T> {
    if (this.catalogGrpc?.canHandle(cmd)) {
      const result = await this.tryGrpcWithBreaker('catalog', cmd, () =>
        this.catalogGrpc!.execute<T>(cmd, payload)
      );
      if (result !== null) return result;
    }
    return this.send<T>(
      COMMAND_QUEUES.catalog,
      'catalog',
      cmd,
      payload,
      actor,
      process.env.V2_CATALOG_WRITE_TOKEN
    );
  }

  async customer<T>(cmd: string, payload: Record<string, unknown>, actor: MessageActor): Promise<T> {
    if (this.customerGrpc?.canHandle(cmd)) {
      const result = await this.tryGrpcWithBreaker('customer', cmd, () =>
        this.customerGrpc!.execute<T>(cmd, payload, actor, process.env.V2_CUSTOMER_INTERNAL_TOKEN)
      );
      if (result !== null) return result;
    }
    return this.send<T>(
      COMMAND_QUEUES.customer,
      'customer',
      cmd,
      payload,
      actor,
      process.env.V2_CUSTOMER_INTERNAL_TOKEN
    );
  }

  async order<T>(cmd: string, payload: Record<string, unknown>, actor: MessageActor): Promise<T> {
    if (this.orderGrpc?.canHandle(cmd)) {
      const result = await this.tryGrpcWithBreaker('order', cmd, () =>
        this.orderGrpc!.execute<T>(cmd, payload, actor, process.env.V2_ORDER_INTERNAL_TOKEN)
      );
      if (result !== null) return result;
    }
    return this.send<T>(
      COMMAND_QUEUES.order,
      'order',
      cmd,
      payload,
      actor,
      process.env.V2_ORDER_INTERNAL_TOKEN
    );
  }

  async payment<T>(cmd: string, payload: Record<string, unknown>, actor: MessageActor): Promise<T> {
    return this.send<T>(
      COMMAND_QUEUES.payment,
      'payment',
      cmd,
      payload,
      actor,
      process.env.V2_PAYMENT_INTERNAL_TOKEN
    );
  }

  async promotion<T>(cmd: string, payload: Record<string, unknown>, actor: MessageActor): Promise<T> {
    if (this.promotionGrpc?.canHandle(cmd)) {
      const result = await this.tryGrpcWithBreaker('promotion', cmd, () =>
        this.promotionGrpc!.execute<T>(cmd, payload, actor, process.env.V2_PROMOTION_INTERNAL_TOKEN)
      );
      if (result !== null) return result;
    }
    return this.send<T>(
      COMMAND_QUEUES.promotion,
      'promotion',
      cmd,
      payload,
      actor,
      process.env.V2_PROMOTION_INTERNAL_TOKEN
    );
  }

  async inventory<T>(cmd: string, payload: Record<string, unknown>, actor: MessageActor): Promise<T> {
    return this.send<T>(
      COMMAND_QUEUES.inventory,
      'inventory',
      cmd,
      payload,
      actor,
      process.env.V2_INVENTORY_INTERNAL_TOKEN || process.env.V2_CATALOG_WRITE_TOKEN
    );
  }
}
