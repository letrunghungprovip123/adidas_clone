import { Controller, Logger } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';
import { timingSafeEqual } from 'node:crypto';
import { PaymentDomainService } from './payment.domain.service';
import { PaymentError } from './payment.core';

interface Actor {
  kind: 'customer' | 'admin' | 'system' | 'guest';
  subject_id?: string;
}

@Controller()
export class PaymentGrpcController {
  private readonly logger = new Logger(PaymentGrpcController.name);

  constructor(private readonly svc: PaymentDomainService) {}

  private authenticate(internalToken?: string, actor?: Actor, requireSystemOnly = true) {
    const expected = process.env.V2_PAYMENT_INTERNAL_TOKEN || '';
    const actual = typeof internalToken === 'string' ? internalToken : '';
    const e = Buffer.from(expected);
    const a = Buffer.from(actual);
    if (e.length < 32 || a.length !== e.length || !timingSafeEqual(a, e)) {
      throw new PaymentError('UNAUTHORIZED', 'Trusted internal payment token required');
    }
    if (!actor || !['system', 'admin', 'customer'].includes(actor.kind)) {
      throw new PaymentError('FORBIDDEN', 'Actor unavailable');
    }
    if (requireSystemOnly && actor.kind !== 'system' && actor.kind !== 'admin') {
      throw new PaymentError('FORBIDDEN', 'System or admin actor required for payment mutations');
    }
  }

  private handleSuccess(data: unknown) {
    return {
      ok: true,
      data_json: JSON.stringify(data ?? null)
    };
  }

  private handleError(error: unknown) {
    if (error instanceof PaymentError) {
      return {
        ok: false,
        data_json: '',
        error_code: error.code,
        error_message: error.message
      };
    }
    const msg = error instanceof Error ? error.message : String(error);
    this.logger.error(`Payment gRPC error: ${msg}`);
    return {
      ok: false,
      data_json: '',
      error_code: 'INTERNAL_ERROR',
      error_message: msg
    };
  }

  @GrpcMethod('PaymentGrpcService', 'CreateIntent')
  async createIntent(data: {
    order_id: number;
    checkout_ref: string;
    customer_id?: number;
    amount_minor: number;
    currency: string;
    payment_method: string;
    idempotency_key: string;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticate(data.internal_token, data.actor, true);
      const res = await this.svc.createIntent(data as any);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('PaymentGrpcService', 'GetIntent')
  async getIntent(data: {
    order_id?: number;
    provider_intent_id?: string;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticate(data.internal_token, data.actor, false);
      const res = await this.svc.getIntent(data);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('PaymentGrpcService', 'CancelOrStatus')
  async cancelOrStatus(data: {
    order_id?: number;
    idempotency_key?: string;
    action?: string;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticate(data.internal_token, data.actor, true);
      const res = await this.svc.cancelOrStatus(data as any);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('PaymentGrpcService', 'CreateRefund')
  async createRefund(data: {
    order_id: number;
    amount_minor?: number;
    reason: string;
    idempotency_key: string;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticate(data.internal_token, data.actor, true);
      const res = await this.svc.createRefund(data as any);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('PaymentGrpcService', 'AcceptWebhook')
  async acceptWebhook(data: {
    raw_body: string;
    signature: string;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticate(data.internal_token, data.actor, true);
      const res = await this.svc.handleWebhook(data.raw_body, data.signature);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }
}
