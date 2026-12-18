import { Controller, Logger } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';
import { timingSafeEqual } from 'node:crypto';
import { OrderDomainService } from './order.domain.service';
import { OrderError } from './order.core';

interface Actor {
  kind: 'customer' | 'admin' | 'system' | 'guest';
  subject_id?: string;
}

@Controller()
export class OrderGrpcController {
  private readonly logger = new Logger(OrderGrpcController.name);

  constructor(private readonly svc: OrderDomainService) {}

  private authenticate(internalToken?: string, actor?: Actor) {
    const expected = process.env.V2_ORDER_INTERNAL_TOKEN || '';
    const actual = typeof internalToken === 'string' ? internalToken : '';
    const e = Buffer.from(expected);
    const a = Buffer.from(actual);
    if (e.length < 32 || a.length !== e.length || !timingSafeEqual(a, e)) {
      throw new OrderError('UNAUTHORIZED', 'Trusted internal order token required');
    }
    if (!actor || !['customer', 'admin', 'system', 'guest'].includes(actor.kind)) {
      throw new OrderError('FORBIDDEN', 'Actor unavailable');
    }
  }

  private handleSuccess(data: unknown) {
    return {
      ok: true,
      data_json: JSON.stringify(data ?? null)
    };
  }

  private handleError(error: unknown) {
    if (error instanceof OrderError) {
      return {
        ok: false,
        data_json: '',
        error_code: error.code,
        error_message: error.message
      };
    }
    const msg = error instanceof Error ? error.message : String(error);
    this.logger.error(`Order gRPC error: ${msg}`);
    return {
      ok: false,
      data_json: '',
      error_code: 'INTERNAL_ERROR',
      error_message: msg
    };
  }

  @GrpcMethod('OrderGrpcService', 'Quote')
  async quote(data: { payload_json: string; actor: Actor; internal_token?: string }) {
    try {
      this.authenticate(data.internal_token, data.actor);
      const payload = JSON.parse(data.payload_json || '{}');
      const res = await this.svc.quote(payload);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('OrderGrpcService', 'GetPaymentQuote')
  async getPaymentQuote(data: { order_id: number; actor: Actor; internal_token?: string }) {
    try {
      this.authenticate(data.internal_token, data.actor);
      const res = await this.svc.getPaymentQuote({ order_id: data.order_id });
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('OrderGrpcService', 'Checkout')
  async checkout(data: { payload_json: string; actor: Actor; internal_token?: string }) {
    try {
      this.authenticate(data.internal_token, data.actor);
      const payload = JSON.parse(data.payload_json || '{}');
      const res = await this.svc.createCheckout(payload);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('OrderGrpcService', 'GetOrder')
  async getOrder(data: { order_id: number; customer_id?: number; actor: Actor; internal_token?: string }) {
    try {
      this.authenticate(data.internal_token, data.actor);
      const res = await this.svc.getOrder(
        { order_id: data.order_id, customer_id: data.customer_id },
        data.actor as any
      );
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('OrderGrpcService', 'LookupOrder')
  async lookupOrder(data: { query: string; contact?: string; actor: Actor; internal_token?: string }) {
    try {
      this.authenticate(data.internal_token, data.actor);
      const res = await this.svc.lookupOrder({
        query: data.query,
        contact: data.contact,
        order_code: data.query,
        email_or_phone: data.contact
      });
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('OrderGrpcService', 'ListOrders')
  async listOrders(data: {
    customer_id?: number;
    page?: number;
    limit?: number;
    status?: string;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticate(data.internal_token, data.actor);
      const res = await this.svc.listOrders(data as any, data.actor as any);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('OrderGrpcService', 'CancelOrder')
  async cancelOrder(data: { order_id: number; reason?: string; idempotency_key?: string; actor: Actor; internal_token?: string }) {
    try {
      this.authenticate(data.internal_token, data.actor);
      const res = await this.svc.cancelOrder(
        {
          order_id: data.order_id,
          reason: data.reason,
          idempotency_key: data.idempotency_key || `cancel-order-${data.order_id}`
        },
        data.actor as any
      );
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('OrderGrpcService', 'GuestCancelOrder')
  async guestCancelOrder(data: { order_id: number; contact: string; checkout_ref?: string; reason?: string; idempotency_key?: string; actor: Actor; internal_token?: string }) {
    try {
      this.authenticate(data.internal_token, data.actor);
      const res = await this.svc.guestCancelOrder({
        order_id: data.order_id,
        checkout_ref: data.checkout_ref,
        email_or_phone: data.contact,
        reason: data.reason,
        idempotency_key: data.idempotency_key || `guest-cancel-order-${data.order_id}`
      });
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('OrderGrpcService', 'AdminStatusUpdate')
  async adminStatusUpdate(data: { order_id: number; status: string; reason?: string; actor: Actor; internal_token?: string }) {
    try {
      this.authenticate(data.internal_token, data.actor);
      const res = await this.svc.adminUpdateStatus(
        { order_id: data.order_id, status: data.status, reason: data.reason },
        data.actor.kind
      );
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('OrderGrpcService', 'ShippingProvinces')
  async shippingProvinces() {
    try {
      const res = await this.svc.getShippingProvinces();
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('OrderGrpcService', 'ShippingDistricts')
  async shippingDistricts(data: { province_id?: number }) {
    try {
      const res = await this.svc.getShippingDistricts(Number(data.province_id));
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('OrderGrpcService', 'ShippingWards')
  async shippingWards(data: { district_id?: number }) {
    try {
      const res = await this.svc.getShippingWards(Number(data.district_id));
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('OrderGrpcService', 'ShippingFeeQuote')
  async shippingFeeQuote(data: { payload_json: string }) {
    try {
      const payload = JSON.parse(data.payload_json || '{}');
      const res = await this.svc.getShippingFeeQuote(payload);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('OrderGrpcService', 'ShippingWebhook')
  async shippingWebhook(data: { secret: string; body_json: string }) {
    try {
      const body = JSON.parse(data.body_json || '{}');
      const res = await this.svc.acceptShippingWebhook({ secret: data.secret, body });
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }
}
