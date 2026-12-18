import { Controller, Logger } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';
import { timingSafeEqual } from 'node:crypto';
import { CustomerService } from './customer.service';
import { CustomerError } from './validation';

interface Actor {
  kind: 'customer' | 'admin' | 'system' | 'guest';
  subject_id?: string;
}

@Controller()
export class CustomerGrpcController {
  private readonly logger = new Logger(CustomerGrpcController.name);

  constructor(private readonly svc: CustomerService) {}

  private authenticated(internalToken?: string, actor?: Actor, privileged = false, customerId?: number) {
    const expected = process.env.V2_CUSTOMER_INTERNAL_TOKEN || '';
    const actual = typeof internalToken === 'string' ? internalToken : '';
    const e = Buffer.from(expected);
    const a = Buffer.from(actual);
    if (e.length < 32 || a.length !== e.length || !timingSafeEqual(a, e)) {
      throw new CustomerError('UNAUTHORIZED', 'Trusted internal transport required');
    }
    if (!actor || !['customer', 'admin', 'system', 'guest'].includes(actor.kind)) {
      throw new CustomerError('FORBIDDEN', 'Actor unavailable');
    }
    if (privileged) {
      if (actor.kind !== 'system') {
        throw new CustomerError('FORBIDDEN', 'Internal saga/identity service required');
      }
    } else if (actor.kind === 'customer') {
      if (customerId !== undefined && actor.subject_id !== String(customerId)) {
        throw new CustomerError('FORBIDDEN', 'Customer cannot access another account');
      }
    } else if (actor.kind !== 'system' && actor.kind !== 'admin' && actor.kind !== 'guest') {
      throw new CustomerError('FORBIDDEN', 'Customer or internal service required');
    }
  }

  private handleSuccess(data: unknown) {
    return {
      ok: true,
      data_json: JSON.stringify(data ?? null)
    };
  }

  private handleError(error: unknown) {
    if (error instanceof CustomerError) {
      return {
        ok: false,
        data_json: '',
        error_code: error.code,
        error_message: error.message
      };
    }
    const msg = error instanceof Error ? error.message : String(error);
    this.logger.error(`Customer gRPC error: ${msg}`);
    return {
      ok: false,
      data_json: '',
      error_code: 'INTERNAL_ERROR',
      error_message: msg
    };
  }

  // --- Cart ---

  @GrpcMethod('CustomerGrpcService', 'GetCart')
  async getCart(data: { customer_id?: number; session_id?: string; actor: Actor; internal_token?: string }) {
    try {
      if (data.customer_id) {
        this.authenticated(data.internal_token, data.actor, false, data.customer_id);
        const res = await this.svc.cartGet(data.customer_id);
        return this.handleSuccess(res);
      }
      return this.handleSuccess({ items: [], total_items: 0, total_quantity: 0 });
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'AddCartItem')
  async addCartItem(data: {
    customer_id?: number;
    session_id?: string;
    variant_id: number;
    quantity: number;
    idempotency_key?: string;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      if (!data.customer_id) {
        if (data.actor?.kind === 'guest') {
          this.authenticated(data.internal_token, data.actor, false);
          return this.handleSuccess({ guest_local_only: true, items: [], total_items: 0, total_quantity: 0 });
        }
        throw new CustomerError('UNAUTHORIZED', 'Customer authentication required');
      }
      this.authenticated(data.internal_token, data.actor, false, data.customer_id);
      const res = await this.svc.cartItemAdd(
        data.customer_id,
        data.variant_id,
        data.quantity,
        data.idempotency_key
      );
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'UpdateCartItem')
  async updateCartItem(data: {
    customer_id?: number;
    session_id?: string;
    variant_id: number;
    quantity: number;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      if (!data.customer_id) {
        if (data.actor?.kind === 'guest') {
          this.authenticated(data.internal_token, data.actor, false);
          return this.handleSuccess({ guest_local_only: true, items: [], total_items: 0, total_quantity: 0 });
        }
        throw new CustomerError('UNAUTHORIZED', 'Customer authentication required');
      }
      this.authenticated(data.internal_token, data.actor, false, data.customer_id);
      const res = await this.svc.cartItemUpdate(
        data.customer_id,
        data.variant_id,
        data.quantity
      );
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'RemoveCartItem')
  async removeCartItem(data: {
    customer_id?: number;
    session_id?: string;
    variant_id: number;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      if (!data.customer_id) {
        if (data.actor?.kind === 'guest') {
          this.authenticated(data.internal_token, data.actor, false);
          return this.handleSuccess({ guest_local_only: true, items: [], total_items: 0, total_quantity: 0 });
        }
        throw new CustomerError('UNAUTHORIZED', 'Customer authentication required');
      }
      this.authenticated(data.internal_token, data.actor, false, data.customer_id);
      const res = await this.svc.cartItemRemove(data.customer_id, data.variant_id);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'MergeCart')
  async mergeCart(data: {
    customer_id: number;
    items: Array<{ variant_id: number; quantity: number }>;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticated(data.internal_token, data.actor, false, data.customer_id);
      const res = await this.svc.cartMerge(data.customer_id, data.items);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'ClearCart')
  async clearCart(data: { customer_id?: number; actor: Actor; internal_token?: string }) {
    try {
      if (!data.customer_id) {
        if (data.actor?.kind === 'guest') {
          this.authenticated(data.internal_token, data.actor, false);
          return this.handleSuccess({ cleared: true, guest_local_only: true });
        }
        throw new CustomerError('UNAUTHORIZED', 'Customer authentication required');
      }
      this.authenticated(data.internal_token, data.actor, false, data.customer_id);
      const res = await this.svc.cartClear(data.customer_id);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  // --- Profile ---

  @GrpcMethod('CustomerGrpcService', 'GetProfile')
  async getProfile(data: { customer_id: number; actor: Actor; internal_token?: string }) {
    try {
      this.authenticated(data.internal_token, data.actor, false, data.customer_id);
      const res = await this.svc.profile(data.customer_id);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'UpdateProfile')
  async updateProfile(data: {
    customer_id: number;
    data_json: string;
    expected_version: number;
    idempotency_key: string;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticated(data.internal_token, data.actor, false, data.customer_id);
      const payload = JSON.parse(data.data_json || '{}');
      const res = await this.svc.updateProfile(
        data.customer_id,
        payload,
        data.expected_version,
        data.idempotency_key
      );
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'EnsureProfile')
  async ensureProfile(data: { customer_id: number; idempotency_key: string; actor: Actor; internal_token?: string }) {
    try {
      this.authenticated(data.internal_token, data.actor, true);
      const res = await this.svc.ensureProfile(data.customer_id, data.idempotency_key);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'ListProfiles')
  async listProfiles(data: { page: number; limit: number; actor: Actor; internal_token?: string }) {
    try {
      this.authenticated(data.internal_token, data.actor, false);
      const res = await this.svc.profileList(data.page, data.limit);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  // --- Addresses ---

  @GrpcMethod('CustomerGrpcService', 'ListAddresses')
  async listAddresses(data: { customer_id: number; actor: Actor; internal_token?: string }) {
    try {
      this.authenticated(data.internal_token, data.actor, false, data.customer_id);
      const res = await this.svc.addresses(data.customer_id);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'CreateAddress')
  async createAddress(data: {
    customer_id: number;
    data_json: string;
    idempotency_key: string;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticated(data.internal_token, data.actor, false, data.customer_id);
      const payload = JSON.parse(data.data_json || '{}');
      const res = await this.svc.createAddress(data.customer_id, payload, data.idempotency_key);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'UpdateAddress')
  async updateAddress(data: {
    customer_id: number;
    address_id: number;
    data_json: string;
    expected_version: number;
    idempotency_key: string;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticated(data.internal_token, data.actor, false, data.customer_id);
      const payload = JSON.parse(data.data_json || '{}');
      const res = await this.svc.updateAddress(
        data.customer_id,
        data.address_id,
        payload,
        data.expected_version,
        data.idempotency_key
      );
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'SetDefaultAddress')
  async setDefaultAddress(data: {
    customer_id: number;
    address_id: number;
    idempotency_key: string;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticated(data.internal_token, data.actor, false, data.customer_id);
      const res = await this.svc.defaultAddress(data.customer_id, data.address_id, data.idempotency_key);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'DeleteAddress')
  async deleteAddress(data: {
    customer_id: number;
    address_id: number;
    idempotency_key: string;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticated(data.internal_token, data.actor, false, data.customer_id);
      const res = await this.svc.deleteAddress(data.customer_id, data.address_id, data.idempotency_key);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'GetShippingAddress')
  async getShippingAddress(data: {
    customer_id: number;
    address_id: number;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticated(data.internal_token, data.actor, false, data.customer_id);
      const res = await this.svc.shippingAddress(data.customer_id, data.address_id);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  // --- Wishlist ---

  @GrpcMethod('CustomerGrpcService', 'GetWishlist')
  async getWishlist(data: { customer_id: number; page?: number; limit?: number; actor: Actor; internal_token?: string }) {
    try {
      this.authenticated(data.internal_token, data.actor, false, data.customer_id);
      const res = await this.svc.wishlist(data.customer_id, data.page, data.limit);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'AddWishlist')
  async addWishlist(data: {
    customer_id: number;
    product_id: number;
    idempotency_key: string;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticated(data.internal_token, data.actor, false, data.customer_id);
      const res = await this.svc.wishlistAdd(data.customer_id, data.product_id, data.idempotency_key);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'RemoveWishlist')
  async removeWishlist(data: {
    customer_id: number;
    product_id: number;
    idempotency_key: string;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticated(data.internal_token, data.actor, false, data.customer_id);
      const res = await this.svc.wishlistRemove(data.customer_id, data.product_id, data.idempotency_key);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  // --- Loyalty ---

  @GrpcMethod('CustomerGrpcService', 'GetLoyaltyBalance')
  async getLoyaltyBalance(data: { customer_id: number; actor: Actor; internal_token?: string }) {
    try {
      this.authenticated(data.internal_token, data.actor, false, data.customer_id);
      const res = await this.svc.balance(data.customer_id);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'GetLoyaltyLedger')
  async getLoyaltyLedger(data: {
    customer_id: number;
    page?: number;
    limit?: number;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticated(data.internal_token, data.actor, false, data.customer_id);
      const res = await this.svc.ledger(data.customer_id, data.page, data.limit);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'CreateLoyaltyHold')
  async createLoyaltyHold(data: {
    customer_id: number;
    points: number;
    checkout_ref: string;
    idempotency_key: string;
    ttl_seconds?: number;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticated(data.internal_token, data.actor, true);
      const res = await this.svc.hold(
        data.customer_id,
        data.points,
        data.checkout_ref,
        data.idempotency_key,
        data.ttl_seconds
      );
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'CommitLoyaltyHold')
  async commitLoyaltyHold(data: { hold_id: string; actor: Actor; internal_token?: string }) {
    try {
      this.authenticated(data.internal_token, data.actor, true);
      const res = await this.svc.changeHold(data.hold_id, 'COMMITTED');
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'ReleaseLoyaltyHold')
  async releaseLoyaltyHold(data: { hold_id: string; actor: Actor; internal_token?: string }) {
    try {
      this.authenticated(data.internal_token, data.actor, true);
      const res = await this.svc.changeHold(data.hold_id, 'RELEASED');
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'GetLoyaltyHoldStatus')
  async getLoyaltyHoldStatus(data: { hold_id: string; actor: Actor; internal_token?: string }) {
    try {
      this.authenticated(data.internal_token, data.actor, true);
      const res = await this.svc.holdStatus(data.hold_id);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CustomerGrpcService', 'AdjustLoyalty')
  async adjustLoyalty(data: {
    customer_id: number;
    delta_points: number;
    source_type: string;
    source_ref: string;
    idempotency_key: string;
    reason: string;
    actor: Actor;
    internal_token?: string;
  }) {
    try {
      this.authenticated(data.internal_token, data.actor, true);
      const res = await this.svc.adjustPoints(
        data.customer_id,
        data.delta_points,
        data.source_type as 'ORDER' | 'REFUND' | 'ADMIN',
        data.source_ref,
        data.idempotency_key,
        data.reason
      );
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }
}
