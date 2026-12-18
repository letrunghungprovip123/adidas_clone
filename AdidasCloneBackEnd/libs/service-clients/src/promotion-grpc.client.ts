import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ClientGrpc, ClientProxyFactory, Transport } from '@nestjs/microservices';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { lastValueFrom, Observable, timeout } from 'rxjs';
import { COMMANDS, MessageActor } from '../../contracts/src';
import { DomainRpcException, mapDomainErrorCodeToStatus } from '../../bff-core/src/rfc7807.filter';

interface GrpcPromotionResponse {
  ok: boolean;
  data_json: string;
  error_code?: string;
  error_message?: string;
}

interface PromotionGrpcServiceClient {
  quote(data: Record<string, unknown>): Observable<GrpcPromotionResponse>;
  createHold(data: Record<string, unknown>): Observable<GrpcPromotionResponse>;
  commitHold(data: Record<string, unknown>): Observable<GrpcPromotionResponse>;
  releaseHold(data: Record<string, unknown>): Observable<GrpcPromotionResponse>;
  getHoldStatus(data: Record<string, unknown>): Observable<GrpcPromotionResponse>;
  listCoupons(data: Record<string, unknown>): Observable<GrpcPromotionResponse>;
  getCoupon(data: Record<string, unknown>): Observable<GrpcPromotionResponse>;
  createCoupon(data: Record<string, unknown>): Observable<GrpcPromotionResponse>;
  updateCoupon(data: Record<string, unknown>): Observable<GrpcPromotionResponse>;
  setCouponStatus(data: Record<string, unknown>): Observable<GrpcPromotionResponse>;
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
export class PromotionGrpcClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PromotionGrpcClient.name);
  private client: ClientGrpc | null = null;
  private service: PromotionGrpcServiceClient | null = null;

  onModuleInit() {
    this.initClient();
  }

  onModuleDestroy() {
    this.client = null;
    this.service = null;
  }

  private initClient(): void {
    if (process.env.V2_PROMOTION_GRPC_ENABLED === 'false') {
      return;
    }
    const host = process.env.V2_PROMOTION_GRPC_HOST || '127.0.0.1';
    const port = process.env.V2_PROMOTION_GRPC_PORT || '50057';
    try {
      this.client = ClientProxyFactory.create({
        transport: Transport.GRPC,
        options: {
          package: 'adidas.promotion.v1',
          protoPath: resolveProtoPath('promotion.proto'),
          url: `${host}:${port}`,
          loader: { keepCase: true, longs: Number }
        }
      }) as ClientGrpc;
      this.service = this.client.getService<PromotionGrpcServiceClient>('PromotionGrpcService');
      this.logger.log(`Promotion gRPC client initialized on ${host}:${port}`);
    } catch (e) {
      this.logger.warn(`Failed to initialize Promotion gRPC client: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  canHandle(cmd: string): boolean {
    if (!this.service || process.env.V2_PROMOTION_GRPC_ENABLED === 'false') return false;
    const handled: string[] = [
      COMMANDS.promotionCouponQuote,
      COMMANDS.promotionCouponList,
      COMMANDS.promotionCouponGet,
      COMMANDS.promotionCouponCreate,
      COMMANDS.promotionCouponUpdate,
      COMMANDS.promotionCouponStatus,
      COMMANDS.promotionHoldCreate,
      COMMANDS.promotionHoldCommit,
      COMMANDS.promotionHoldRelease,
      COMMANDS.promotionHoldStatusGet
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
    let call$: Observable<GrpcPromotionResponse> | null = null;

    if (cmd === COMMANDS.promotionCouponQuote) {
      call$ = this.service.quote({
        customer_id: Number(payload.customer_id),
        code: String(payload.code),
        subtotal_minor: Number(payload.subtotal_minor),
        currency: String(payload.currency || 'VND'),
        actor,
        internal_token: internalToken
      });
    } else if (cmd === COMMANDS.promotionCouponList) {
      call$ = this.service.listCoupons({
        page: payload.page ? Number(payload.page) : undefined,
        limit: payload.limit ? Number(payload.limit) : undefined,
        status: payload.status as string | undefined,
        actor,
        internal_token: internalToken
      });
    } else if (cmd === COMMANDS.promotionCouponGet) {
      call$ = this.service.getCoupon({
        id: payload.id !== undefined ? Number(payload.id) : undefined,
        code: payload.code as string | undefined,
        actor,
        internal_token: internalToken
      });
    } else if (cmd === COMMANDS.promotionCouponCreate) {
      call$ = this.service.createCoupon({
        data_json: JSON.stringify(payload.data ?? {}),
        idempotency_key: String(payload.idempotency_key || ''),
        actor,
        internal_token: internalToken
      });
    } else if (cmd === COMMANDS.promotionCouponUpdate) {
      call$ = this.service.updateCoupon({
        id: Number(payload.id),
        data_json: JSON.stringify(payload.data ?? payload.patch ?? {}),
        expected_version: Number(payload.expected_version ?? 1),
        idempotency_key: String(payload.idempotency_key || ''),
        actor,
        internal_token: internalToken
      });
    } else if (cmd === COMMANDS.promotionCouponStatus) {
      call$ = this.service.setCouponStatus({
        id: Number(payload.id),
        status: String(payload.status),
        idempotency_key: String(payload.idempotency_key || ''),
        actor,
        internal_token: internalToken
      });
    } else if (cmd === COMMANDS.promotionHoldCreate) {
      call$ = this.service.createHold({
        customer_id: Number(payload.customer_id),
        code: String(payload.code),
        subtotal_minor: Number(payload.subtotal_minor),
        currency: String(payload.currency || 'VND'),
        checkout_ref: String(payload.checkout_ref),
        idempotency_key: String(payload.idempotency_key),
        ttl_seconds: payload.ttl_seconds !== undefined ? Number(payload.ttl_seconds) : undefined,
        actor,
        internal_token: internalToken
      });
    } else if (cmd === COMMANDS.promotionHoldCommit) {
      call$ = this.service.commitHold({
        hold_id: String(payload.hold_id),
        actor,
        internal_token: internalToken
      });
    } else if (cmd === COMMANDS.promotionHoldRelease) {
      call$ = this.service.releaseHold({
        hold_id: String(payload.hold_id),
        actor,
        internal_token: internalToken
      });
    } else if (cmd === COMMANDS.promotionHoldStatusGet) {
      call$ = this.service.getHoldStatus({
        hold_id: String(payload.hold_id),
        actor,
        internal_token: internalToken
      });
    }

    if (!call$) return null;

    const timeoutMs = Number(process.env.V2_GRPC_TIMEOUT_MS) || 3000;
    const res = await lastValueFrom(call$.pipe(timeout(timeoutMs)));
    if (!res || !res.ok) {
      const code = res?.error_code || 'INTERNAL_ERROR';
      throw new DomainRpcException(
        code,
        res?.error_message || 'Promotion gRPC call failed',
        mapDomainErrorCodeToStatus(code)
      );
    }
    return JSON.parse(res.data_json) as T;
  }
}
