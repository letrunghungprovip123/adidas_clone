import { Controller, Get, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Ctx, MessagePattern, Payload, RmqContext } from '@nestjs/microservices';
import { timingSafeEqual } from 'node:crypto';
import { COMMANDS } from '../../../../libs/contracts/src';
import { ShippingError } from '../shipping/shipping.core';
import { OrderDatabase } from './database';
import { OrderError } from './order.core';
import { OrderDomainService } from './order.domain.service';

type Actor = { kind: 'customer' | 'admin' | 'system' | 'guest'; subject_id?: string };
type Envelope = {
  contract_version: number;
  actor: Actor;
  payload: Record<string, unknown>;
  internal_token?: string;
  correlation_id?: string;
};
type Access = 'any' | 'customer_or_admin' | 'admin_or_system';

@Controller('health')
export class OrderHealthController {
  constructor(private readonly db: OrderDatabase) {}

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
      throw new ServiceUnavailableException('Order PostgreSQL unavailable');
    }
  }
}

@Controller()
export class OrderRmqController {
  private readonly logger = new Logger(OrderRmqController.name);

  constructor(private readonly svc: OrderDomainService) {}

  private authenticate(env: Envelope, access: Access) {
    const expected = process.env.V2_ORDER_INTERNAL_TOKEN || '';
    const actual = typeof env?.internal_token === 'string' ? env.internal_token : '';
    const e = Buffer.from(expected);
    const a = Buffer.from(actual);
    if (e.length < 32 || a.length !== e.length || !timingSafeEqual(a, e)) {
      throw new OrderError('UNAUTHORIZED', 'Trusted internal order token required');
    }
    if (!env.actor || !['customer', 'admin', 'system', 'guest'].includes(env.actor.kind)) {
      throw new OrderError('FORBIDDEN', 'Actor unavailable');
    }
    if (access === 'admin_or_system' && env.actor.kind !== 'admin' && env.actor.kind !== 'system') {
      throw new OrderError('FORBIDDEN', 'Admin or system actor required');
    }
    if (access === 'customer_or_admin' && env.actor.kind === 'guest') {
      throw new OrderError('FORBIDDEN', 'Authenticated customer, admin, or system actor required');
    }
  }

  private async handle(
    ctx: RmqContext,
    payload: unknown,
    access: Access,
    fn: (v: Record<string, unknown>, actor: Actor) => Promise<unknown>
  ) {
    const ch = ctx.getChannelRef();
    const message = ctx.getMessage();
    try {
      const env = payload as Envelope;
      if (!env || env.contract_version !== 1 || !env.payload || typeof env.payload !== 'object' || Array.isArray(env.payload)) {
        throw new OrderError('VALIDATION_FAILED', 'Versioned envelope and object payload required');
      }
      this.authenticate(env, access);
      if (env.actor.kind === 'customer' && env.payload.customer_id !== undefined && env.payload.customer_id !== null) {
        if (String(env.payload.customer_id) !== String(env.actor.subject_id)) {
          throw new OrderError('FORBIDDEN', 'Customer cannot act on behalf of another customer_id');
        }
      }
      const result = await fn(env.payload, env.actor);
      ch.ack(message);
      return { ok: true, data: result, correlation_id: env.correlation_id ?? null };
    } catch (e) {
      if (e instanceof OrderError && !e.retryable) {
        ch.ack(message);
        return { ok: false, error: { code: e.code, message: e.message } };
      }
      if (e instanceof ShippingError && !e.retryable) {
        ch.ack(message);
        const mapped =
          e.code === 'AUTH_FAILED'
            ? 'UNAUTHORIZED'
            : e.code === 'NOT_FOUND'
              ? 'NOT_FOUND'
              : 'VALIDATION_FAILED';
        return { ok: false, error: { code: mapped, message: e.message } };
      }
      this.logger.error(
        `Unexpected or transient Order failure; moved to DLQ: ${e instanceof Error ? e.message : String(e)}`
      );
      ch.nack(message, false, false);
      return { ok: false, error: { code: 'DEPENDENCY_UNAVAILABLE', message: 'Order service unavailable' } };
    }
  }

  @MessagePattern({ cmd: COMMANDS.orderQuoteGet })
  quote(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'any', x => this.svc.quote(x));
  }

  @MessagePattern({ cmd: COMMANDS.orderPaymentQuoteGet })
  paymentQuote(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'admin_or_system', x => this.svc.getPaymentQuote(x));
  }

  @MessagePattern({ cmd: COMMANDS.orderCheckoutCreate })
  checkout(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'any', x => this.svc.createCheckout(x));
  }

  @MessagePattern({ cmd: COMMANDS.orderGet })
  get(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'customer_or_admin', (x, actor) => this.svc.getOrder(x, actor));
  }

  @MessagePattern({ cmd: COMMANDS.orderLookup })
  lookup(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'any', x => this.svc.lookupOrder(x));
  }

  @MessagePattern({ cmd: COMMANDS.orderList })
  list(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'customer_or_admin', (x, actor) => this.svc.listOrders(x, actor));
  }

  @MessagePattern({ cmd: COMMANDS.orderCancel })
  cancel(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'customer_or_admin', (x, actor) => this.svc.cancelOrder(x, actor));
  }

  @MessagePattern({ cmd: COMMANDS.orderGuestCancel })
  guestCancel(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'any', x => this.svc.guestCancelOrder(x));
  }

  @MessagePattern({ cmd: COMMANDS.orderAdminStatusUpdate })
  adminStatus(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'admin_or_system', (x, actor) => this.svc.adminUpdateStatus(x, actor.kind));
  }

  @MessagePattern({ cmd: COMMANDS.orderAnalyticsSummaryGet })
  analyticsSummary(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'admin_or_system', x => this.svc.getAnalyticsSummary(x));
  }

  @MessagePattern({ cmd: COMMANDS.orderReturnCreate })
  returnCreate(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'customer_or_admin', (x, actor) => this.svc.createReturnRequest(x, actor));
  }

  @MessagePattern({ cmd: COMMANDS.orderGuestReturnCreate })
  guestReturnCreate(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'any', x => this.svc.guestCreateReturnRequest(x));
  }

  @MessagePattern({ cmd: COMMANDS.orderReturnListByOrder })
  returnListByOrder(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'customer_or_admin', (x, actor) => this.svc.listOrderReturns(x, actor));
  }

  @MessagePattern({ cmd: COMMANDS.orderReturnAdminList })
  returnAdminList(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'admin_or_system', x => this.svc.adminListReturns(x));
  }

  @MessagePattern({ cmd: COMMANDS.orderReturnAdminGet })
  returnAdminGet(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'admin_or_system', x => this.svc.adminGetReturn(x));
  }

  @MessagePattern({ cmd: COMMANDS.orderReturnAdminReview })
  returnAdminReview(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'admin_or_system', (x, actor) => this.svc.adminReviewReturn(x, actor));
  }

  @MessagePattern({ cmd: COMMANDS.orderReturnAdminReceive })
  returnAdminReceive(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'admin_or_system', (x, actor) => this.svc.adminReceiveReturn(x, actor));
  }

  @MessagePattern({ cmd: COMMANDS.orderReturnAdminSettle })
  returnAdminSettle(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'admin_or_system', (x, actor) => this.svc.adminSettleReturn(x, actor));
  }

  @MessagePattern({ cmd: COMMANDS.orderShippingWebhookAccept })
  shippingWebhook(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'admin_or_system', x => this.svc.acceptShippingWebhook(x));
  }

  @MessagePattern({ cmd: COMMANDS.orderShippingProvincesGet })
  shippingProvinces(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'any', () => this.svc.getShippingProvinces());
  }

  @MessagePattern({ cmd: COMMANDS.orderShippingDistrictsGet })
  shippingDistricts(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'any', x => this.svc.getShippingDistricts(x?.province_id));
  }

  @MessagePattern({ cmd: COMMANDS.orderShippingWardsGet })
  shippingWards(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'any', x => this.svc.getShippingWards(x?.district_id));
  }

  @MessagePattern({ cmd: COMMANDS.orderShippingFeeQuote })
  shippingFeeQuote(@Payload() p: unknown, @Ctx() c: RmqContext) {
    return this.handle(c, p, 'any', x => this.svc.getShippingFeeQuote(x));
  }
}
