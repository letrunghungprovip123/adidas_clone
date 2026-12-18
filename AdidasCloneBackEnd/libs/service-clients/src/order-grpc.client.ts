import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ClientGrpc, ClientProxyFactory, Transport } from '@nestjs/microservices';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { lastValueFrom, Observable, timeout } from 'rxjs';
import { COMMANDS, MessageActor } from '../../contracts/src';
import { DomainRpcException, mapDomainErrorCodeToStatus } from '../../bff-core/src/rfc7807.filter';

interface GrpcOrderResponse {
  ok: boolean;
  data_json: string;
  error_code?: string;
  error_message?: string;
}

interface OrderGrpcServiceClient {
  quote(data: Record<string, unknown>): Observable<GrpcOrderResponse>;
  getPaymentQuote(data: Record<string, unknown>): Observable<GrpcOrderResponse>;
  checkout(data: Record<string, unknown>): Observable<GrpcOrderResponse>;
  getOrder(data: Record<string, unknown>): Observable<GrpcOrderResponse>;
  lookupOrder(data: Record<string, unknown>): Observable<GrpcOrderResponse>;
  listOrders(data: Record<string, unknown>): Observable<GrpcOrderResponse>;
  cancelOrder(data: Record<string, unknown>): Observable<GrpcOrderResponse>;
  guestCancelOrder(data: Record<string, unknown>): Observable<GrpcOrderResponse>;
  adminStatusUpdate(data: Record<string, unknown>): Observable<GrpcOrderResponse>;
  shippingProvinces(data: Record<string, unknown>): Observable<GrpcOrderResponse>;
  shippingDistricts(data: Record<string, unknown>): Observable<GrpcOrderResponse>;
  shippingWards(data: Record<string, unknown>): Observable<GrpcOrderResponse>;
  shippingFeeQuote(data: Record<string, unknown>): Observable<GrpcOrderResponse>;
  shippingWebhook(data: Record<string, unknown>): Observable<GrpcOrderResponse>;
}

function resolveProtoPath(filename: string): string {
  const candidates = [
    join(__dirname, '../../contracts/proto', filename),
    join(__dirname, '../../../../libs/contracts/proto', filename),
    join(__dirname, '../../../libs/contracts/proto', filename),
    join(process.cwd(), 'libs/contracts/proto', filename),
    join(process.cwd(), 'AdidasCloneBackEnd/libs/contracts/proto', filename)
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return candidates[0];
}

@Injectable()
export class OrderGrpcClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OrderGrpcClient.name);
  private client: ClientGrpc | null = null;
  private service: OrderGrpcServiceClient | null = null;

  onModuleInit() {
    this.initClient();
  }

  onModuleDestroy() {
    this.client = null;
    this.service = null;
  }

  private initClient(): void {
    if (process.env.V2_ORDER_GRPC_ENABLED === 'false') {
      return;
    }
    const host = process.env.V2_ORDER_GRPC_HOST || '127.0.0.1';
    const port = process.env.V2_ORDER_GRPC_PORT || '50055';
    try {
      this.client = ClientProxyFactory.create({
        transport: Transport.GRPC,
        options: {
          package: 'adidas.order.v1',
          protoPath: resolveProtoPath('order.proto'),
          url: `${host}:${port}`,
          loader: { keepCase: true, longs: Number }
        }
      }) as ClientGrpc;
      this.service = this.client.getService<OrderGrpcServiceClient>('OrderGrpcService');
      this.logger.log(`Order gRPC client initialized on ${host}:${port}`);
    } catch (e) {
      this.logger.warn(`Failed to initialize Order gRPC client: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  canHandle(cmd: string): boolean {
    if (!this.service || process.env.V2_ORDER_GRPC_ENABLED === 'false') return false;
    const handled: string[] = [
      COMMANDS.orderQuoteGet,
      COMMANDS.orderPaymentQuoteGet,
      COMMANDS.orderCheckoutCreate,
      COMMANDS.orderGet,
      COMMANDS.orderLookup,
      COMMANDS.orderList,
      COMMANDS.orderCancel,
      COMMANDS.orderGuestCancel,
      COMMANDS.orderAdminStatusUpdate,
      COMMANDS.orderShippingProvincesGet,
      COMMANDS.orderShippingDistrictsGet,
      COMMANDS.orderShippingWardsGet,
      COMMANDS.orderShippingFeeQuote,
      COMMANDS.orderShippingWebhookAccept
    ];
    return handled.includes(cmd);
  }

  async execute<T>(
    cmd: string,
    payload: Record<string, unknown>,
    actor: MessageActor,
    internalToken?: string
  ): Promise<T | null> {
    if (!this.service) return null;
    let call$: Observable<GrpcOrderResponse> | null = null;

    if (cmd === COMMANDS.orderQuoteGet) {
      call$ = this.service.quote({
        payload_json: JSON.stringify(payload),
        actor,
        internal_token: internalToken
      });
    } else if (cmd === COMMANDS.orderPaymentQuoteGet) {
      call$ = this.service.getPaymentQuote({
        order_id: Number(payload.order_id),
        actor,
        internal_token: internalToken
      });
    } else if (cmd === COMMANDS.orderCheckoutCreate) {
      call$ = this.service.checkout({
        payload_json: JSON.stringify(payload),
        actor,
        internal_token: internalToken
      });
    } else if (cmd === COMMANDS.orderGet) {
      call$ = this.service.getOrder({
        order_id: Number(payload.order_id),
        customer_id: payload.customer_id !== undefined ? Number(payload.customer_id) : undefined,
        actor,
        internal_token: internalToken
      });
    } else if (cmd === COMMANDS.orderLookup) {
      call$ = this.service.lookupOrder({
        query: String(payload.order_code ?? payload.query ?? payload.order_id ?? ''),
        contact: (payload.email_or_phone ?? payload.email ?? payload.phone ?? '') as string,
        actor,
        internal_token: internalToken
      });
    } else if (cmd === COMMANDS.orderList) {
      call$ = this.service.listOrders({
        customer_id: payload.customer_id !== undefined ? Number(payload.customer_id) : undefined,
        page: payload.page ? Number(payload.page) : undefined,
        limit: payload.limit ? Number(payload.limit) : undefined,
        status: payload.status as string | undefined,
        actor,
        internal_token: internalToken
      });
    } else if (cmd === COMMANDS.orderCancel) {
      call$ = this.service.cancelOrder({
        order_id: Number(payload.order_id),
        reason: payload.reason as string | undefined,
        actor,
        internal_token: internalToken
      });
    } else if (cmd === COMMANDS.orderGuestCancel) {
      call$ = this.service.guestCancelOrder({
        order_id: Number(payload.order_id),
        contact: String(payload.email_or_phone ?? payload.contact ?? ''),
        reason: payload.reason as string | undefined,
        actor,
        internal_token: internalToken
      });
    } else if (cmd === COMMANDS.orderAdminStatusUpdate) {
      // order.proto lacks notes/tracking_number/carrier; delegate to RMQ when supplied to avoid silent field drops
      if (payload.notes || payload.tracking_number || payload.carrier) {
        return null;
      }
      call$ = this.service.adminStatusUpdate({
        order_id: Number(payload.order_id),
        status: String(payload.status),
        reason: payload.reason as string | undefined,
        actor,
        internal_token: internalToken
      });
    } else if (cmd === COMMANDS.orderShippingProvincesGet) {
      call$ = this.service.shippingProvinces({});
    } else if (cmd === COMMANDS.orderShippingDistrictsGet) {
      call$ = this.service.shippingDistricts({
        province_id: Number(payload.province_id)
      });
    } else if (cmd === COMMANDS.orderShippingWardsGet) {
      call$ = this.service.shippingWards({
        district_id: Number(payload.district_id)
      });
    } else if (cmd === COMMANDS.orderShippingFeeQuote) {
      call$ = this.service.shippingFeeQuote({
        payload_json: JSON.stringify(payload)
      });
    } else if (cmd === COMMANDS.orderShippingWebhookAccept) {
      call$ = this.service.shippingWebhook({
        secret: String(payload.secret || ''),
        body_json: JSON.stringify(payload.body ?? payload)
      });
    }

    if (!call$) return null;

    const timeoutMs = Number(process.env.V2_GRPC_TIMEOUT_MS) || 5000;
    const res = await lastValueFrom(call$.pipe(timeout(timeoutMs)));
    if (!res || !res.ok) {
      const code = res?.error_code || 'INTERNAL_ERROR';
      throw new DomainRpcException(
        code,
        res?.error_message || 'Order gRPC call failed',
        mapDomainErrorCodeToStatus(code)
      );
    }
    return JSON.parse(res.data_json) as T;
  }
}
