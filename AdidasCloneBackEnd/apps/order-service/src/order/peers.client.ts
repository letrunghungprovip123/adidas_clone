import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ClientGrpc, ClientProxy, ClientProxyFactory, Transport } from '@nestjs/microservices';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { lastValueFrom, Observable, timeout } from 'rxjs';
import { randomUUID } from 'node:crypto';
import { COMMANDS, COMMAND_QUEUES } from '../../../../libs/contracts/src';
import { OrderError, type CatalogQuotedLine, type ShippingAddressSnapshot } from './order.core';

export const ORDER_SAGA_PEERS = Symbol('ORDER_SAGA_PEERS');

export interface OrderSagaPeers {
  catalogQuote(items: Array<{ variant_id: number; quantity: number }>): Promise<{ items: CatalogQuotedLine[] }>;
  customerShippingAddress(customerId: number, addressId: number): Promise<ShippingAddressSnapshot>;
  promotionQuote(input: {
    customer_id: number;
    code: string;
    subtotal_minor: number;
    currency: string;
  }): Promise<{ coupon_id: number; code: string; discount_minor: number }>;
  promotionHoldCreate(input: {
    customer_id: number;
    code: string;
    subtotal_minor: number;
    currency: string;
    checkout_ref: string;
    idempotency_key: string;
    ttl_seconds?: number;
  }): Promise<{ id: string; coupon_id: number; code: string; discount_minor: number; status: string }>;
  promotionHoldCommit(holdId: string): Promise<{ id: string; status: string }>;
  promotionHoldRelease(holdId: string): Promise<{ id: string; status: string }>;
  loyaltyHoldCreate(input: {
    customer_id: number;
    points: number;
    checkout_ref: string;
    idempotency_key: string;
    ttl_seconds?: number;
  }): Promise<{ id: string; points: number; status: string }>;
  loyaltyHoldCommit(holdId: string): Promise<{ id: string; status: string }>;
  loyaltyHoldRelease(holdId: string): Promise<{ id: string; status: string }>;
  loyaltyAdjust(input: {
    customer_id: number;
    delta_points: number;
    source_type: 'ORDER' | 'REFUND' | 'ADMIN';
    source_ref: string;
    idempotency_key: string;
    reason: string;
  }): Promise<{ customer_id: number; posted_points: string | number }>;
  loyaltyBalanceGet?(customerId: number): Promise<{
    customer_id: number;
    posted_points: string | number;
    reserved_points: string | number;
    available_points: string | number;
  }>;
  inventoryReserve(input: {
    checkout_ref: string;
    idempotency_key: string;
    items: Array<{ variant_id: number; quantity: number }>;
    ttl_seconds?: number;
  }): Promise<{ id: string; status: string }>;
  inventoryCommit(reservationId: string): Promise<{ id: string; status: string }>;
  inventoryRelease(reservationId: string): Promise<{ id: string; status: string }>;
  inventoryStockAdjust?(input: {
    variant_id: number;
    delta: number;
    reason: string;
    operation_key: string;
  }): Promise<Record<string, unknown>>;
  inventoryRmaQuarantine?(input: {
    variant_id: number;
    quantity: number;
    rma_code: string;
    order_id?: number;
    reason_code?: string;
    note?: string;
    operation_key: string;
  }): Promise<Record<string, unknown>>;
  paymentIntentCreate(input: {
    order_id: number;
    checkout_ref: string;
    customer_id: number | null;
    amount_minor: number;
    currency: string;
    payment_method: 'CARD' | 'COD';
    idempotency_key: string;
  }): Promise<{
    id: string;
    provider_intent_id: string;
    client_secret: string | null;
    status: string;
  }>;
  paymentIntentCancel(orderId: number, idempotencyKey: string): Promise<{ status: string }>;
  paymentRefundCreate(input: {
    order_id: number;
    amount_minor?: number;
    reason: string;
    idempotency_key: string;
  }): Promise<{ id: string; provider_refund_id: string; amount_minor: number; status: string }>;
}

type RmqReply<T> = { ok: boolean; data?: T; error?: { code?: string; message?: string } };

interface GrpcGenericResponse {
  ok: boolean;
  data_json: string;
  error_code?: string;
  error_message?: string;
}

interface CatalogGrpcServiceClient {
  getCheckoutItems(data: { items: Array<{ variant_id: number; quantity: number }> }): Observable<GrpcGenericResponse>;
}

interface CustomerGrpcServiceClient {
  getShippingAddress(data: {
    customer_id: number;
    address_id: number;
    actor: { kind: string; subject_id?: string };
    internal_token?: string;
  }): Observable<GrpcGenericResponse>;
  createLoyaltyHold(data: {
    customer_id: number;
    points: number;
    checkout_ref: string;
    idempotency_key: string;
    ttl_seconds?: number;
    actor: { kind: string; subject_id?: string };
    internal_token?: string;
  }): Observable<GrpcGenericResponse>;
  commitLoyaltyHold(data: {
    hold_id: string;
    actor: { kind: string; subject_id?: string };
    internal_token?: string;
  }): Observable<GrpcGenericResponse>;
  releaseLoyaltyHold(data: {
    hold_id: string;
    actor: { kind: string; subject_id?: string };
    internal_token?: string;
  }): Observable<GrpcGenericResponse>;
  adjustLoyalty(data: {
    customer_id: number;
    delta_points: number;
    source_type: string;
    source_ref: string;
    idempotency_key: string;
    reason: string;
    actor: { kind: string; subject_id?: string };
    internal_token?: string;
  }): Observable<GrpcGenericResponse>;
}

interface PromotionGrpcServiceClient {
  quote(data: {
    customer_id: number;
    code: string;
    subtotal_minor: number;
    currency: string;
    actor: { kind: string; subject_id?: string };
    internal_token?: string;
  }): Observable<GrpcGenericResponse>;
  createHold(data: {
    customer_id: number;
    code: string;
    subtotal_minor: number;
    currency: string;
    checkout_ref: string;
    idempotency_key: string;
    ttl_seconds?: number;
    actor: { kind: string; subject_id?: string };
    internal_token?: string;
  }): Observable<GrpcGenericResponse>;
  commitHold(data: {
    hold_id: string;
    actor: { kind: string; subject_id?: string };
    internal_token?: string;
  }): Observable<GrpcGenericResponse>;
  releaseHold(data: {
    hold_id: string;
    actor: { kind: string; subject_id?: string };
    internal_token?: string;
  }): Observable<GrpcGenericResponse>;
}

interface InventoryGrpcServiceClient {
  reserve(data: {
    checkout_ref: string;
    idempotency_key: string;
    items: Array<{ variant_id: number; quantity: number }>;
    ttl_seconds?: number;
    internal_token?: string;
  }): Observable<GrpcGenericResponse>;
  commit(data: { reservation_id: string; internal_token?: string }): Observable<GrpcGenericResponse>;
  release(data: { reservation_id: string; internal_token?: string }): Observable<GrpcGenericResponse>;
}

interface PaymentGrpcServiceClient {
  createIntent(data: {
    order_id: number;
    checkout_ref: string;
    customer_id?: number | null;
    amount_minor: number;
    currency: string;
    payment_method: string;
    idempotency_key: string;
    actor: { kind: string; subject_id?: string };
    internal_token?: string;
  }): Observable<GrpcGenericResponse>;
  cancelOrStatus(data: {
    order_id?: number;
    idempotency_key?: string;
    action?: string;
    actor: { kind: string; subject_id?: string };
    internal_token?: string;
  }): Observable<GrpcGenericResponse>;
  createRefund(data: {
    order_id: number;
    amount_minor?: number;
    reason: string;
    idempotency_key: string;
    actor: { kind: string; subject_id?: string };
    internal_token?: string;
  }): Observable<GrpcGenericResponse>;
}

function resolveProtoPath(filename: string): string {
  const candidates = [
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
export class RmqOrderSagaPeers implements OrderSagaPeers, OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RmqOrderSagaPeers.name);
  private readonly clients = new Map<string, ClientProxy>();

  private catalogClient: ClientGrpc | null = null;
  private catalogSvc: CatalogGrpcServiceClient | null = null;

  private customerClient: ClientGrpc | null = null;
  private customerSvc: CustomerGrpcServiceClient | null = null;

  private promotionClient: ClientGrpc | null = null;
  private promotionSvc: PromotionGrpcServiceClient | null = null;

  private inventoryClient: ClientGrpc | null = null;
  private inventorySvc: InventoryGrpcServiceClient | null = null;

  private paymentClient: ClientGrpc | null = null;
  private paymentSvc: PaymentGrpcServiceClient | null = null;

  onModuleInit() {
    this.initGrpcClients();
  }

  private initGrpcClients(): void {
    // Catalog
    if (process.env.V2_CATALOG_GRPC_ENABLED !== 'false') {
      try {
        const host = process.env.V2_CATALOG_GRPC_HOST || '127.0.0.1';
        const port = process.env.V2_CATALOG_GRPC_PORT || '50053';
        this.catalogClient = ClientProxyFactory.create({
          transport: Transport.GRPC,
          options: {
            package: 'adidas.catalog.v1',
            protoPath: resolveProtoPath('catalog.proto'),
            url: `${host}:${port}`,
            loader: { keepCase: true, longs: Number }
          }
        }) as ClientGrpc;
        this.catalogSvc = this.catalogClient.getService<CatalogGrpcServiceClient>('CatalogGrpcService');
      } catch (e) {
        this.logger.warn(`Failed to initialize Catalog gRPC client: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    // Customer
    if (process.env.V2_CUSTOMER_GRPC_ENABLED !== 'false') {
      try {
        const host = process.env.V2_CUSTOMER_GRPC_HOST || '127.0.0.1';
        const port = process.env.V2_CUSTOMER_GRPC_PORT || '50052';
        this.customerClient = ClientProxyFactory.create({
          transport: Transport.GRPC,
          options: {
            package: 'adidas.customer.v1',
            protoPath: resolveProtoPath('customer.proto'),
            url: `${host}:${port}`,
            loader: { keepCase: true, longs: Number }
          }
        }) as ClientGrpc;
        this.customerSvc = this.customerClient.getService<CustomerGrpcServiceClient>('CustomerGrpcService');
      } catch (e) {
        this.logger.warn(`Failed to initialize Customer gRPC client: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    // Promotion
    if (process.env.V2_PROMOTION_GRPC_ENABLED !== 'false') {
      try {
        const host = process.env.V2_PROMOTION_GRPC_HOST || '127.0.0.1';
        const port = process.env.V2_PROMOTION_GRPC_PORT || '50057';
        this.promotionClient = ClientProxyFactory.create({
          transport: Transport.GRPC,
          options: {
            package: 'adidas.promotion.v1',
            protoPath: resolveProtoPath('promotion.proto'),
            url: `${host}:${port}`,
            loader: { keepCase: true, longs: Number }
          }
        }) as ClientGrpc;
        this.promotionSvc = this.promotionClient.getService<PromotionGrpcServiceClient>('PromotionGrpcService');
      } catch (e) {
        this.logger.warn(`Failed to initialize Promotion gRPC client: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    // Inventory
    if (process.env.V2_INVENTORY_GRPC_ENABLED !== 'false') {
      try {
        const host = process.env.V2_INVENTORY_GRPC_HOST || '127.0.0.1';
        const port = process.env.V2_INVENTORY_GRPC_PORT || '50054';
        this.inventoryClient = ClientProxyFactory.create({
          transport: Transport.GRPC,
          options: {
            package: 'adidas.inventory.v1',
            protoPath: resolveProtoPath('inventory.proto'),
            url: `${host}:${port}`,
            loader: { keepCase: true, longs: Number }
          }
        }) as ClientGrpc;
        this.inventorySvc = this.inventoryClient.getService<InventoryGrpcServiceClient>('InventoryGrpcService');
      } catch (e) {
        this.logger.warn(`Failed to initialize Inventory gRPC client: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    // Payment
    if (process.env.V2_PAYMENT_GRPC_ENABLED !== 'false') {
      try {
        const host = process.env.V2_PAYMENT_GRPC_HOST || '127.0.0.1';
        const port = process.env.V2_PAYMENT_GRPC_PORT || '50056';
        this.paymentClient = ClientProxyFactory.create({
          transport: Transport.GRPC,
          options: {
            package: 'adidas.payment.v1',
            protoPath: resolveProtoPath('payment.proto'),
            url: `${host}:${port}`,
            loader: { keepCase: true, longs: Number }
          }
        }) as ClientGrpc;
        this.paymentSvc = this.paymentClient.getService<PaymentGrpcServiceClient>('PaymentGrpcService');
      } catch (e) {
        this.logger.warn(`Failed to initialize Payment gRPC client: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }

  private async callGrpc<T>(call$: Observable<GrpcGenericResponse> | null | undefined): Promise<T | null> {
    if (!call$) return null;
    const timeoutMs = Number(process.env.V2_GRPC_TIMEOUT_MS) || 4000;
    const res = await lastValueFrom(call$.pipe(timeout(timeoutMs)));
    if (!res.ok) {
      const code = res.error_code || 'CONFLICT';
      const msg = res.error_message || 'gRPC call rejected';
      if (code === 'NOT_FOUND') throw new OrderError('NOT_FOUND', msg);
      if (code === 'VALIDATION_FAILED') throw new OrderError('VALIDATION_FAILED', msg);
      if (code === 'IDEMPOTENCY_CONFLICT') throw new OrderError('IDEMPOTENCY_CONFLICT', msg);
      if (code === 'DEPENDENCY_UNAVAILABLE') throw new OrderError('DEPENDENCY_UNAVAILABLE', msg, true);
      throw new OrderError('CONFLICT', msg);
    }
    return JSON.parse(res.data_json || '{}') as T;
  }

  private getUri(): string {
    const user = process.env.V2_ORDER_RMQ_USER || process.env.V2_RABBITMQ_USER || 'v2_local_user';
    const pass = process.env.V2_ORDER_RMQ_PASSWORD || process.env.V2_RABBITMQ_PASSWORD || '';
    const host = process.env.V2_ORDER_RMQ_HOST || 'rabbitmq';
    const port = process.env.V2_ORDER_RMQ_PORT || '5672';
    return `amqp://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${host}:${port}`;
  }

  private clientFor(queue: string, dlxPrefix: string): ClientProxy {
    let c = this.clients.get(queue);
    if (!c) {
      c = ClientProxyFactory.create({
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
      this.clients.set(queue, c);
    }
    return c;
  }

  private async rpc<T>(
    queue: string,
    dlxPrefix: string,
    cmd: string,
    payload: Record<string, unknown>,
    internalToken?: string
  ): Promise<T> {
    const client = this.clientFor(queue, dlxPrefix);
    const envelope: Record<string, unknown> = {
      contract_version: 1,
      message_id: randomUUID(),
      correlation_id: randomUUID(),
      occurred_at: new Date().toISOString(),
      actor: { kind: 'system' },
      payload
    };
    if (internalToken) {
      envelope.internal_token = internalToken;
    }
    let reply: RmqReply<T>;
    try {
      reply = await lastValueFrom(client.send<RmqReply<T>>({ cmd }, envelope).pipe(timeout(6000)));
    } catch {
      throw new OrderError('DEPENDENCY_UNAVAILABLE', `RPC command ${cmd} timed out or failed`, true);
    }
    if (!reply || !reply.ok || reply.data === undefined) {
      const code = reply?.error?.code || 'CONFLICT';
      const msg = reply?.error?.message || `Command ${cmd} rejected`;
      if (code === 'NOT_FOUND') throw new OrderError('NOT_FOUND', msg);
      if (code === 'VALIDATION_FAILED') throw new OrderError('VALIDATION_FAILED', msg);
      if (code === 'IDEMPOTENCY_CONFLICT') throw new OrderError('IDEMPOTENCY_CONFLICT', msg);
      if (code === 'DEPENDENCY_UNAVAILABLE') throw new OrderError('DEPENDENCY_UNAVAILABLE', msg, true);
      throw new OrderError('CONFLICT', msg);
    }
    return reply.data;
  }

  async catalogQuote(items: Array<{ variant_id: number; quantity: number }>): Promise<{ items: CatalogQuotedLine[] }> {
    if (this.catalogSvc && process.env.V2_CATALOG_GRPC_ENABLED !== 'false') {
      try {
        const res = await this.callGrpc<{ items: CatalogQuotedLine[] }>(
          this.catalogSvc.getCheckoutItems({ items })
        );
        if (res) return res;
      } catch (err) {
        if (err instanceof OrderError) throw err;
        this.logger.warn(`catalogQuote gRPC failed, falling back to RMQ: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return this.rpc<{ items: CatalogQuotedLine[] }>(
      COMMAND_QUEUES.catalog,
      'catalog',
      COMMANDS.catalogCheckoutItemsGet,
      { items }
    );
  }

  async customerShippingAddress(customerId: number, addressId: number): Promise<ShippingAddressSnapshot> {
    if (this.customerSvc && process.env.V2_CUSTOMER_GRPC_ENABLED !== 'false') {
      try {
        const res = await this.callGrpc<ShippingAddressSnapshot>(
          this.customerSvc.getShippingAddress({
            customer_id: customerId,
            address_id: addressId,
            actor: { kind: 'system' },
            internal_token: process.env.V2_CUSTOMER_INTERNAL_TOKEN
          })
        );
        if (res) return res;
      } catch (err) {
        if (err instanceof OrderError) throw err;
        this.logger.warn(`customerShippingAddress gRPC failed, falling back to RMQ: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return this.rpc<ShippingAddressSnapshot>(
      COMMAND_QUEUES.customer,
      'customer',
      COMMANDS.customerShippingAddressGet,
      { customer_id: customerId, address_id: addressId },
      process.env.V2_CUSTOMER_INTERNAL_TOKEN
    );
  }

  async promotionQuote(input: {
    customer_id: number;
    code: string;
    subtotal_minor: number;
    currency: string;
  }): Promise<{ coupon_id: number; code: string; discount_minor: number }> {
    if (this.promotionSvc && process.env.V2_PROMOTION_GRPC_ENABLED !== 'false') {
      try {
        const res = await this.callGrpc<{ coupon_id: number; code: string; discount_minor: number }>(
          this.promotionSvc.quote({
            ...input,
            actor: { kind: 'system' },
            internal_token: process.env.V2_PROMOTION_INTERNAL_TOKEN
          })
        );
        if (res) return res;
      } catch (err) {
        if (err instanceof OrderError) throw err;
        this.logger.warn(`promotionQuote gRPC failed, falling back to RMQ: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return this.rpc<{ coupon_id: number; code: string; discount_minor: number }>(
      COMMAND_QUEUES.promotion,
      'promotion',
      COMMANDS.promotionCouponQuote,
      input,
      process.env.V2_PROMOTION_INTERNAL_TOKEN
    );
  }

  async promotionHoldCreate(input: {
    customer_id: number;
    code: string;
    subtotal_minor: number;
    currency: string;
    checkout_ref: string;
    idempotency_key: string;
    ttl_seconds?: number;
  }): Promise<{ id: string; coupon_id: number; code: string; discount_minor: number; status: string }> {
    if (this.promotionSvc && process.env.V2_PROMOTION_GRPC_ENABLED !== 'false') {
      try {
        const res = await this.callGrpc<{ id: string; coupon_id: number; code: string; discount_minor: number; status: string }>(
          this.promotionSvc.createHold({
            ...input,
            actor: { kind: 'system' },
            internal_token: process.env.V2_PROMOTION_INTERNAL_TOKEN
          })
        );
        if (res) return res;
      } catch (err) {
        if (err instanceof OrderError) throw err;
        this.logger.warn(`promotionHoldCreate gRPC failed, falling back to RMQ: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return this.rpc<{ id: string; coupon_id: number; code: string; discount_minor: number; status: string }>(
      COMMAND_QUEUES.promotion,
      'promotion',
      COMMANDS.promotionHoldCreate,
      input,
      process.env.V2_PROMOTION_INTERNAL_TOKEN
    );
  }

  async promotionHoldCommit(holdId: string): Promise<{ id: string; status: string }> {
    if (this.promotionSvc && process.env.V2_PROMOTION_GRPC_ENABLED !== 'false') {
      try {
        const res = await this.callGrpc<{ id: string; status: string }>(
          this.promotionSvc.commitHold({
            hold_id: holdId,
            actor: { kind: 'system' },
            internal_token: process.env.V2_PROMOTION_INTERNAL_TOKEN
          })
        );
        if (res) return res;
      } catch (err) {
        if (err instanceof OrderError) throw err;
        this.logger.warn(`promotionHoldCommit gRPC failed, falling back to RMQ: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return this.rpc<{ id: string; status: string }>(
      COMMAND_QUEUES.promotion,
      'promotion',
      COMMANDS.promotionHoldCommit,
      { hold_id: holdId },
      process.env.V2_PROMOTION_INTERNAL_TOKEN
    );
  }

  async promotionHoldRelease(holdId: string): Promise<{ id: string; status: string }> {
    if (this.promotionSvc && process.env.V2_PROMOTION_GRPC_ENABLED !== 'false') {
      try {
        const res = await this.callGrpc<{ id: string; status: string }>(
          this.promotionSvc.releaseHold({
            hold_id: holdId,
            actor: { kind: 'system' },
            internal_token: process.env.V2_PROMOTION_INTERNAL_TOKEN
          })
        );
        if (res) return res;
      } catch (err) {
        if (err instanceof OrderError) throw err;
        this.logger.warn(`promotionHoldRelease gRPC failed, falling back to RMQ: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return this.rpc<{ id: string; status: string }>(
      COMMAND_QUEUES.promotion,
      'promotion',
      COMMANDS.promotionHoldRelease,
      { hold_id: holdId },
      process.env.V2_PROMOTION_INTERNAL_TOKEN
    );
  }

  async loyaltyHoldCreate(input: {
    customer_id: number;
    points: number;
    checkout_ref: string;
    idempotency_key: string;
    ttl_seconds?: number;
  }): Promise<{ id: string; points: number; status: string }> {
    if (this.customerSvc && process.env.V2_CUSTOMER_GRPC_ENABLED !== 'false') {
      try {
        const res = await this.callGrpc<{ id: string; points: number; status: string }>(
          this.customerSvc.createLoyaltyHold({
            ...input,
            actor: { kind: 'system' },
            internal_token: process.env.V2_CUSTOMER_INTERNAL_TOKEN
          })
        );
        if (res) return res;
      } catch (err) {
        if (err instanceof OrderError) throw err;
        this.logger.warn(`loyaltyHoldCreate gRPC failed, falling back to RMQ: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return this.rpc<{ id: string; points: number; status: string }>(
      COMMAND_QUEUES.customer,
      'customer',
      COMMANDS.customerLoyaltyHoldCreate,
      input,
      process.env.V2_CUSTOMER_INTERNAL_TOKEN
    );
  }

  async loyaltyHoldCommit(holdId: string): Promise<{ id: string; status: string }> {
    if (this.customerSvc && process.env.V2_CUSTOMER_GRPC_ENABLED !== 'false') {
      try {
        const res = await this.callGrpc<{ id: string; status: string }>(
          this.customerSvc.commitLoyaltyHold({
            hold_id: holdId,
            actor: { kind: 'system' },
            internal_token: process.env.V2_CUSTOMER_INTERNAL_TOKEN
          })
        );
        if (res) return res;
      } catch (err) {
        if (err instanceof OrderError) throw err;
        this.logger.warn(`loyaltyHoldCommit gRPC failed, falling back to RMQ: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return this.rpc<{ id: string; status: string }>(
      COMMAND_QUEUES.customer,
      'customer',
      COMMANDS.customerLoyaltyHoldCommit,
      { hold_id: holdId },
      process.env.V2_CUSTOMER_INTERNAL_TOKEN
    );
  }

  async loyaltyHoldRelease(holdId: string): Promise<{ id: string; status: string }> {
    if (this.customerSvc && process.env.V2_CUSTOMER_GRPC_ENABLED !== 'false') {
      try {
        const res = await this.callGrpc<{ id: string; status: string }>(
          this.customerSvc.releaseLoyaltyHold({
            hold_id: holdId,
            actor: { kind: 'system' },
            internal_token: process.env.V2_CUSTOMER_INTERNAL_TOKEN
          })
        );
        if (res) return res;
      } catch (err) {
        if (err instanceof OrderError) throw err;
        this.logger.warn(`loyaltyHoldRelease gRPC failed, falling back to RMQ: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return this.rpc<{ id: string; status: string }>(
      COMMAND_QUEUES.customer,
      'customer',
      COMMANDS.customerLoyaltyHoldRelease,
      { hold_id: holdId },
      process.env.V2_CUSTOMER_INTERNAL_TOKEN
    );
  }

  async loyaltyAdjust(input: {
    customer_id: number;
    delta_points: number;
    source_type: 'ORDER' | 'REFUND' | 'ADMIN';
    source_ref: string;
    idempotency_key: string;
    reason: string;
  }): Promise<{ customer_id: number; posted_points: string | number }> {
    if (this.customerSvc && process.env.V2_CUSTOMER_GRPC_ENABLED !== 'false') {
      try {
        const res = await this.callGrpc<{ customer_id: number; posted_points: string | number }>(
          this.customerSvc.adjustLoyalty({
            ...input,
            actor: { kind: 'system' },
            internal_token: process.env.V2_CUSTOMER_INTERNAL_TOKEN
          })
        );
        if (res) return res;
      } catch (err) {
        if (err instanceof OrderError) throw err;
        this.logger.warn(`loyaltyAdjust gRPC failed, falling back to RMQ: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return this.rpc<{ customer_id: number; posted_points: string | number }>(
      COMMAND_QUEUES.customer,
      'customer',
      COMMANDS.customerLoyaltyAdjust,
      input,
      process.env.V2_CUSTOMER_INTERNAL_TOKEN
    );
  }

  async inventoryReserve(input: {
    checkout_ref: string;
    idempotency_key: string;
    items: Array<{ variant_id: number; quantity: number }>;
    ttl_seconds?: number;
  }): Promise<{ id: string; status: string }> {
    if (this.inventorySvc && process.env.V2_INVENTORY_GRPC_ENABLED !== 'false') {
      try {
        const res = await this.callGrpc<{ id: string; status: string }>(
          this.inventorySvc.reserve({ ...input, internal_token: process.env.V2_INVENTORY_INTERNAL_TOKEN })
        );
        if (res) return res;
      } catch (err) {
        if (err instanceof OrderError) throw err;
        this.logger.warn(`inventoryReserve gRPC failed, falling back to RMQ: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return this.rpc<{ id: string; status: string }>(
      COMMAND_QUEUES.inventory,
      'inventory',
      COMMANDS.inventoryReservationCreate,
      input
    );
  }

  async inventoryCommit(reservationId: string): Promise<{ id: string; status: string }> {
    if (this.inventorySvc && process.env.V2_INVENTORY_GRPC_ENABLED !== 'false') {
      try {
        const res = await this.callGrpc<{ id: string; status: string }>(
          this.inventorySvc.commit({ reservation_id: reservationId, internal_token: process.env.V2_INVENTORY_INTERNAL_TOKEN })
        );
        if (res) return res;
      } catch (err) {
        if (err instanceof OrderError) throw err;
        this.logger.warn(`inventoryCommit gRPC failed, falling back to RMQ: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return this.rpc<{ id: string; status: string }>(
      COMMAND_QUEUES.inventory,
      'inventory',
      COMMANDS.inventoryReservationCommit,
      { reservation_id: reservationId }
    );
  }

  async inventoryRelease(reservationId: string): Promise<{ id: string; status: string }> {
    if (this.inventorySvc && process.env.V2_INVENTORY_GRPC_ENABLED !== 'false') {
      try {
        const res = await this.callGrpc<{ id: string; status: string }>(
          this.inventorySvc.release({ reservation_id: reservationId, internal_token: process.env.V2_INVENTORY_INTERNAL_TOKEN })
        );
        if (res) return res;
      } catch (err) {
        if (err instanceof OrderError) throw err;
        this.logger.warn(`inventoryRelease gRPC failed, falling back to RMQ: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return this.rpc<{ id: string; status: string }>(
      COMMAND_QUEUES.inventory,
      'inventory',
      COMMANDS.inventoryReservationRelease,
      { reservation_id: reservationId }
    );
  }

  async loyaltyBalanceGet(customerId: number): Promise<{
    customer_id: number;
    posted_points: string | number;
    reserved_points: string | number;
    available_points: string | number;
  }> {
    return this.rpc<{
      customer_id: number;
      posted_points: string | number;
      reserved_points: string | number;
      available_points: string | number;
    }>(
      COMMAND_QUEUES.customer,
      'customer',
      COMMANDS.customerLoyaltyBalanceGet,
      { customer_id: customerId },
      process.env.V2_CUSTOMER_INTERNAL_TOKEN
    );
  }

  async inventoryStockAdjust(input: {
    variant_id: number;
    delta: number;
    reason: string;
    operation_key: string;
  }): Promise<Record<string, unknown>> {
    return this.rpc<Record<string, unknown>>(
      COMMAND_QUEUES.inventory,
      'inventory',
      COMMANDS.inventoryStockAdjust,
      input,
      process.env.V2_INVENTORY_INTERNAL_TOKEN || process.env.V2_CATALOG_WRITE_TOKEN
    );
  }

  async inventoryRmaQuarantine(input: {
    variant_id: number;
    quantity: number;
    rma_code: string;
    order_id?: number;
    reason_code?: string;
    note?: string;
    operation_key: string;
  }): Promise<Record<string, unknown>> {
    return this.rpc<Record<string, unknown>>(
      COMMAND_QUEUES.inventory,
      'inventory',
      COMMANDS.inventoryBatchRmaQuarantine,
      input,
      process.env.V2_INVENTORY_INTERNAL_TOKEN || process.env.V2_CATALOG_WRITE_TOKEN
    );
  }

  async paymentIntentCreate(input: {
    order_id: number;
    checkout_ref: string;
    customer_id: number | null;
    amount_minor: number;
    currency: string;
    payment_method: 'CARD' | 'COD';
    idempotency_key: string;
  }): Promise<{
    id: string;
    provider_intent_id: string;
    client_secret: string | null;
    status: string;
  }> {
    if (this.paymentSvc && process.env.V2_PAYMENT_GRPC_ENABLED !== 'false') {
      try {
        const res = await this.callGrpc<{
          id: string;
          provider_intent_id: string;
          client_secret: string | null;
          status: string;
        }>(
          this.paymentSvc.createIntent({
            ...input,
            customer_id: input.customer_id ?? undefined,
            actor: { kind: 'system' },
            internal_token: process.env.V2_PAYMENT_INTERNAL_TOKEN
          })
        );
        if (res) return res;
      } catch (err) {
        if (err instanceof OrderError) throw err;
        this.logger.warn(`paymentIntentCreate gRPC failed, falling back to RMQ: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return this.rpc<{
      id: string;
      provider_intent_id: string;
      client_secret: string | null;
      status: string;
    }>(
      COMMAND_QUEUES.payment,
      'payment',
      COMMANDS.paymentIntentCreate,
      input,
      process.env.V2_PAYMENT_INTERNAL_TOKEN
    );
  }

  async paymentIntentCancel(orderId: number, idempotencyKey: string): Promise<{ status: string }> {
    if (this.paymentSvc && process.env.V2_PAYMENT_GRPC_ENABLED !== 'false') {
      try {
        const res = await this.callGrpc<{ status: string }>(
          this.paymentSvc.cancelOrStatus({
            order_id: orderId,
            action: 'CANCEL',
            idempotency_key: idempotencyKey,
            actor: { kind: 'system' },
            internal_token: process.env.V2_PAYMENT_INTERNAL_TOKEN
          })
        );
        if (res) return res;
      } catch (err) {
        if (err instanceof OrderError) throw err;
        this.logger.warn(`paymentIntentCancel gRPC failed, falling back to RMQ: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return this.rpc<{ status: string }>(
      COMMAND_QUEUES.payment,
      'payment',
      COMMANDS.paymentIntentCancelOrStatus,
      { order_id: orderId, action: 'CANCEL', idempotency_key: idempotencyKey },
      process.env.V2_PAYMENT_INTERNAL_TOKEN
    );
  }

  async paymentRefundCreate(input: {
    order_id: number;
    amount_minor?: number;
    reason: string;
    idempotency_key: string;
  }): Promise<{ id: string; provider_refund_id: string; amount_minor: number; status: string }> {
    if (this.paymentSvc && process.env.V2_PAYMENT_GRPC_ENABLED !== 'false') {
      try {
        const res = await this.callGrpc<{ id: string; provider_refund_id: string; amount_minor: number; status: string }>(
          this.paymentSvc.createRefund({
            ...input,
            actor: { kind: 'system' },
            internal_token: process.env.V2_PAYMENT_INTERNAL_TOKEN
          })
        );
        if (res) return res;
      } catch (err) {
        if (err instanceof OrderError) throw err;
        this.logger.warn(`paymentRefundCreate gRPC failed, falling back to RMQ: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return this.rpc<{ id: string; provider_refund_id: string; amount_minor: number; status: string }>(
      COMMAND_QUEUES.payment,
      'payment',
      COMMANDS.paymentRefundCreate,
      input,
      process.env.V2_PAYMENT_INTERNAL_TOKEN
    );
  }

  async onModuleDestroy() {
    for (const c of this.clients.values()) {
      await c.close().catch(() => undefined);
    }
    this.clients.clear();
    (this.catalogClient as any)?.close?.();
    (this.customerClient as any)?.close?.();
    (this.promotionClient as any)?.close?.();
    (this.inventoryClient as any)?.close?.();
    (this.paymentClient as any)?.close?.();
  }
}
