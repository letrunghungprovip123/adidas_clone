import { Controller, Get, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Ctx, MessagePattern, Payload, RmqContext } from '@nestjs/microservices';
import { timingSafeEqual } from 'node:crypto';
import { COMMANDS } from '../../../../libs/contracts/src';
import { PaymentDatabase } from './database';
import { PaymentDomainService } from './payment.domain.service';
import { PaymentError } from './payment.core';

type Actor = { kind: 'customer' | 'admin' | 'system' | 'guest'; subject_id?: string };
type Envelope = {
  contract_version: number;
  actor: Actor;
  payload: Record<string, unknown>;
  internal_token?: string;
  correlation_id?: string;
};

@Controller('health')
export class PaymentHealthController {
  constructor(private readonly db: PaymentDatabase) {}

  @Get('live')
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  async ready() {
    try {
      await this.db.ready();
      return { status: 'ok', info: { postgres: { status: 'up' } } };
    } catch {
      throw new ServiceUnavailableException('Payment PostgreSQL unavailable');
    }
  }
}

@Controller()
export class PaymentRmqController {
  private readonly logger = new Logger(PaymentRmqController.name);

  constructor(private readonly svc: PaymentDomainService) {}

  private authenticate(env: Envelope, requireSystemOnly = true) {
    const expected = process.env.V2_PAYMENT_INTERNAL_TOKEN || '';
    const actual = typeof env?.internal_token === 'string' ? env.internal_token : '';
    const e = Buffer.from(expected);
    const a = Buffer.from(actual);
    if (e.length < 32 || a.length !== e.length || !timingSafeEqual(a, e)) {
      throw new PaymentError('UNAUTHORIZED', 'Trusted internal payment token required');
    }
    if (!env.actor || !['system', 'admin', 'customer'].includes(env.actor.kind)) {
      throw new PaymentError('FORBIDDEN', 'Actor unavailable');
    }
    if (requireSystemOnly && env.actor.kind !== 'system' && env.actor.kind !== 'admin') {
      throw new PaymentError('FORBIDDEN', 'System or admin actor required for payment mutations');
    }
  }

  private async handle(
    ctx: RmqContext,
    payload: unknown,
    requireSystemOnly: boolean,
    fn: (v: Record<string, unknown>) => Promise<unknown>
  ) {
    const ch = ctx.getChannelRef();
    const message = ctx.getMessage();
    try {
      const env = payload as Envelope;
      if (!env || env.contract_version !== 1 || !env.payload || typeof env.payload !== 'object' || Array.isArray(env.payload)) {
        throw new PaymentError('VALIDATION_FAILED', 'Versioned envelope and object payload required');
      }
      this.authenticate(env, requireSystemOnly);
      const result = await fn(env.payload);
      ch.ack(message);
      return { ok: true, data: result, correlation_id: env.correlation_id ?? null };
    } catch (e) {
      if (e instanceof PaymentError && !e.retryable) {
        ch.ack(message);
        return { ok: false, error: { code: e.code, message: e.message } };
      }
      this.logger.error('Unexpected or transient Payment failure; moved to DLQ');
      ch.nack(message, false, false);
      return { ok: false, error: { code: 'DEPENDENCY_UNAVAILABLE', message: 'Payment service unavailable' } };
    }
  }

  @MessagePattern({ cmd: COMMANDS.paymentIntentCreate })
  create(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, true, x => this.svc.createIntent(x));
  }

  @MessagePattern({ cmd: COMMANDS.paymentIntentGet })
  get(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, false, x => this.svc.getIntent(x));
  }

  @MessagePattern({ cmd: COMMANDS.paymentIntentCancelOrStatus })
  cancelOrStatus(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, true, x => this.svc.cancelOrStatus(x));
  }

  @MessagePattern({ cmd: COMMANDS.paymentRefundCreate })
  refund(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, true, x => this.svc.createRefund(x));
  }

  @MessagePattern({ cmd: COMMANDS.paymentWebhookAccept })
  webhook(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, true, x =>
      this.svc.handleWebhook(String(x.raw_body ?? ''), x.signature)
    );
  }
}
