import { Controller, Logger } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';
import { timingSafeEqual } from 'node:crypto';
import { InventoryService } from './inventory.service';
import { InventoryError, type ReserveRequest } from './inventory.types';

@Controller()
export class InventoryGrpcController {
  private readonly logger = new Logger(InventoryGrpcController.name);

  constructor(private readonly inventory: InventoryService) {}

  private authenticate(internalToken?: string) {
    const expected = process.env.V2_INVENTORY_INTERNAL_TOKEN || '';
    if (!expected && process.env.NODE_ENV !== 'production') {
      return;
    }
    const actual = typeof internalToken === 'string' ? internalToken : '';
    const eBuf = Buffer.from(expected);
    const aBuf = Buffer.from(actual);
    if (eBuf.length < 24 || aBuf.length !== eBuf.length || !timingSafeEqual(aBuf, eBuf)) {
      throw new InventoryError('FORBIDDEN', 'Trusted internal inventory gRPC token required');
    }
  }

  private handleSuccess(data: unknown) {
    return {
      ok: true,
      data_json: JSON.stringify(data ?? null)
    };
  }

  private handleError(error: unknown) {
    if (error instanceof InventoryError) {
      return {
        ok: false,
        data_json: '',
        error_code: error.code,
        error_message: error.message
      };
    }
    const msg = error instanceof Error ? error.message : String(error);
    this.logger.error(`Inventory gRPC error: ${msg}`);
    return {
      ok: false,
      data_json: '',
      error_code: 'INTERNAL_ERROR',
      error_message: msg
    };
  }

  @GrpcMethod('InventoryGrpcService', 'Reserve')
  async reserve(data: {
    checkout_ref: string;
    idempotency_key: string;
    items: Array<{ variant_id: number; quantity: number }>;
    ttl_seconds?: number;
    internal_token?: string;
  }) {
    try {
      this.authenticate(data.internal_token);
      const res = await this.inventory.reserve(data as ReserveRequest);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('InventoryGrpcService', 'Commit')
  async commit(data: { reservation_id: string; internal_token?: string }) {
    try {
      this.authenticate(data.internal_token);
      const res = await this.inventory.changeReservation(data.reservation_id, 'COMMITTED');
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('InventoryGrpcService', 'Release')
  async release(data: { reservation_id: string; internal_token?: string }) {
    try {
      this.authenticate(data.internal_token);
      const res = await this.inventory.changeReservation(data.reservation_id, 'RELEASED');
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('InventoryGrpcService', 'GetAvailability')
  async getAvailability(data: { variant_id: number }) {
    try {
      const res = await this.inventory.availability(Number(data.variant_id));
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('InventoryGrpcService', 'GetStatus')
  async getStatus(data: { reservation_id: string }) {
    try {
      const res = await this.inventory.status(data.reservation_id);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('InventoryGrpcService', 'EnsureVariant')
  async ensureVariant(data: { variant_id: number; sku: string }) {
    try {
      const res = await this.inventory.ensureVariant(Number(data.variant_id), String(data.sku));
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('InventoryGrpcService', 'SetVariantStatus')
  async setVariantStatus(data: { variant_id: number; status: 'ACTIVE' | 'DISABLED' }) {
    try {
      const res = await this.inventory.setVariantStatus(Number(data.variant_id), data.status);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }
}
