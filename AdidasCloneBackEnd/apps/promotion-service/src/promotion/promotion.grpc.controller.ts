import { Controller, Logger } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';
import { timingSafeEqual } from 'node:crypto';
import { PromotionService } from './promotion.service';
import { PromotionError } from './validation';

interface Actor {
  kind: 'customer' | 'admin' | 'system' | 'guest';
  subject_id?: string;
}

@Controller()
export class PromotionGrpcController {
  private readonly logger = new Logger(PromotionGrpcController.name);

  constructor(private readonly svc: PromotionService) {}

  private authenticate(internalToken?: string, actor?: Actor, systemOnly = false) {
    const expected = process.env.V2_PROMOTION_INTERNAL_TOKEN || '';
    const actual = typeof internalToken === 'string' ? internalToken : '';
    const e = Buffer.from(expected);
    const a = Buffer.from(actual);
    if (e.length < 32 || a.length !== e.length || !timingSafeEqual(a, e)) {
      throw new PromotionError('UNAUTHORIZED', 'Trusted internal transport required');
    }
    if (!actor || !['customer', 'admin', 'system'].includes(actor.kind)) {
      throw new PromotionError('FORBIDDEN', 'Actor unavailable');
    }
    if (systemOnly && actor.kind !== 'system') {
      throw new PromotionError('FORBIDDEN', 'Internal saga service required');
    }
  }

  private handleSuccess(data: unknown) {
    return {
      ok: true,
      data_json: JSON.stringify(data ?? null)
    };
  }

  private handleError(error: unknown) {
    if (error instanceof PromotionError) {
      return {
        ok: false,
        data_json: '',
        error_code: error.code,
        error_message: error.message
      };
    }
    const msg = error instanceof Error ? error.message : String(error);
    this.logger.error(`Promotion gRPC error: ${msg}`);
    return {
      ok: false,
      data_json: '',
      error_code: 'INTERNAL_ERROR',
      error_message: msg
    };
  }

  @GrpcMethod('PromotionGrpcService', 'Quote')
  async quote(data: {
    customer_id: number;
    code: string;
    subtotal_minor: number;
    currency: string;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticate(data.internal_token, data.actor, false);
      const res = await this.svc.quote(data.customer_id, data.code, Number(data.subtotal_minor), data.currency);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('PromotionGrpcService', 'CreateHold')
  async createHold(data: {
    customer_id: number;
    code: string;
    subtotal_minor: number;
    currency: string;
    checkout_ref: string;
    idempotency_key: string;
    ttl_seconds?: number;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticate(data.internal_token, data.actor, true);
      const res = await this.svc.hold(
        data.customer_id,
        data.code,
        Number(data.subtotal_minor),
        data.currency,
        data.checkout_ref,
        data.idempotency_key,
        data.ttl_seconds
      );
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('PromotionGrpcService', 'CommitHold')
  async commitHold(data: { hold_id: string; actor: Actor; internal_token?: string }) {
    try {
      this.authenticate(data.internal_token, data.actor, true);
      const res = await this.svc.changeHold(data.hold_id, 'COMMITTED');
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('PromotionGrpcService', 'ReleaseHold')
  async releaseHold(data: { hold_id: string; actor: Actor; internal_token?: string }) {
    try {
      this.authenticate(data.internal_token, data.actor, true);
      const res = await this.svc.changeHold(data.hold_id, 'RELEASED');
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('PromotionGrpcService', 'GetHoldStatus')
  async getHoldStatus(data: { hold_id: string; actor: Actor; internal_token?: string }) {
    try {
      this.authenticate(data.internal_token, data.actor, true);
      const res = await this.svc.holdStatus(data.hold_id);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('PromotionGrpcService', 'ListCoupons')
  async listCoupons(data: { page?: number; limit?: number; status?: string; actor: Actor; internal_token?: string }) {
    try {
      this.authenticate(data.internal_token, data.actor, false);
      const res = await this.svc.listCoupons(data.page, data.limit, data.status);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('PromotionGrpcService', 'GetCoupon')
  async getCoupon(data: { id?: number; code?: string; actor: Actor; internal_token?: string }) {
    try {
      this.authenticate(data.internal_token, data.actor, false);
      const res = await this.svc.getCoupon(data.id, data.code);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('PromotionGrpcService', 'CreateCoupon')
  async createCoupon(data: { data_json: string; idempotency_key: string; actor: Actor; internal_token?: string }) {
    try {
      this.authenticate(data.internal_token, data.actor, false);
      const payload = JSON.parse(data.data_json || '{}');
      const res = await this.svc.createCoupon(payload, data.idempotency_key);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('PromotionGrpcService', 'UpdateCoupon')
  async updateCoupon(data: {
    id: number;
    data_json: string;
    expected_version: number;
    idempotency_key: string;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticate(data.internal_token, data.actor, false);
      const payload = JSON.parse(data.data_json || '{}');
      const res = await this.svc.updateCoupon(data.id, payload, data.expected_version, data.idempotency_key);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('PromotionGrpcService', 'SetCouponStatus')
  async setCouponStatus(data: { id: number; status: string; idempotency_key: string; actor: Actor; internal_token?: string }) {
    try {
      this.authenticate(data.internal_token, data.actor, false);
      const res = await this.svc.setCouponStatus(data.id, data.status, data.idempotency_key);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }
}
