import { Controller, Logger } from '@nestjs/common';
import { Ctx, MessagePattern, Payload, RmqContext } from '@nestjs/microservices';
import { timingSafeEqual } from 'node:crypto';
import { COMMANDS } from '../../../../libs/contracts/src';
import { InventoryService } from './inventory.service';
import {
  InventoryError,
  type InboundReceiveInput,
  type QcInspectInput,
  type ReserveRequest,
  type RmaQuarantineInput,
  type RmaResolveInput
} from './inventory.types';

type Envelope = {
  contract_version?: number;
  correlation_id?: string;
  actor?: { kind?: string; subject_id?: string };
  internal_token?: string;
  admin_token?: string;
  payload?: unknown;
};

@Controller()
export class InventoryRmqController {
  private readonly log = new Logger(InventoryRmqController.name);
  constructor(private readonly inventory: InventoryService) {}

  private assertPrivileged(env: Envelope) {
    const expected = process.env.V2_INVENTORY_INTERNAL_TOKEN || process.env.V2_CATALOG_WRITE_TOKEN || '';
    const actual =
      typeof env.internal_token === 'string'
        ? env.internal_token
        : typeof env.admin_token === 'string'
          ? env.admin_token
          : '';
    const eBuf = Buffer.from(expected);
    const aBuf = Buffer.from(actual);
    if (eBuf.length < 24 || aBuf.length !== eBuf.length || !timingSafeEqual(aBuf, eBuf)) {
      throw new InventoryError('FORBIDDEN', 'Trusted internal inventory token required');
    }
    if (!env.actor || !['admin', 'system'].includes(String(env.actor.kind))) {
      throw new InventoryError('FORBIDDEN', 'Admin or system actor required');
    }
  }

  private async handle(
    context: RmqContext,
    input: unknown,
    callback: (payload: Record<string, unknown>, env: Envelope) => Promise<unknown>,
    privileged = false
  ) {
    const channel = context.getChannelRef();
    const message = context.getMessage();
    try {
      const env = input as Envelope;
      if (!env || env.contract_version !== 1 || !env.payload || typeof env.payload !== 'object')
        throw new InventoryError('VALIDATION_FAILED', 'Expected v1 envelope with payload');
      if (privileged) {
        this.assertPrivileged(env);
      }
      const result = await callback(env.payload as Record<string, unknown>, env);
      channel.ack(message);
      return { ok: true, data: result, correlation_id: env.correlation_id ?? null };
    } catch (e) {
      if (e instanceof InventoryError) {
        channel.ack(message);
        return { ok: false, error: { code: e.code, message: e.message } };
      }
      this.log.error('transient inventory operation failed; dead lettering; retry with same idempotency key');
      channel.nack(message, false, false);
      return { ok: false, error: { code: 'DEPENDENCY_UNAVAILABLE', message: 'Transient inventory failure' } };
    }
  }

  @MessagePattern({ cmd: COMMANDS.inventoryReservationCreate })
  reserve(@Payload() env: unknown, @Ctx() context: RmqContext) {
    return this.handle(context, env, p => this.inventory.reserve(p as ReserveRequest));
  }

  @MessagePattern({ cmd: COMMANDS.inventoryReservationCommit })
  commit(@Payload() env: unknown, @Ctx() context: RmqContext) {
    return this.handle(context, env, p => this.inventory.changeReservation(p.reservation_id as string, 'COMMITTED'));
  }

  @MessagePattern({ cmd: COMMANDS.inventoryReservationRelease })
  release(@Payload() env: unknown, @Ctx() context: RmqContext) {
    return this.handle(context, env, p => this.inventory.changeReservation(p.reservation_id as string, 'RELEASED'));
  }

  @MessagePattern({ cmd: COMMANDS.inventoryAvailabilityGet })
  availability(@Payload() env: unknown, @Ctx() context: RmqContext) {
    return this.handle(context, env, p => this.inventory.availability(p.variant_id as number));
  }

  @MessagePattern({ cmd: COMMANDS.inventoryReservationStatusGet })
  status(@Payload() env: unknown, @Ctx() context: RmqContext) {
    return this.handle(context, env, p => this.inventory.status(p.reservation_id as string));
  }

  @MessagePattern({ cmd: COMMANDS.inventoryVariantEnsure })
  ensureVariant(@Payload() env: unknown, @Ctx() context: RmqContext) {
    return this.handle(context, env, p => this.inventory.ensureVariant(p.variant_id as number, p.sku as string));
  }

  @MessagePattern({ cmd: COMMANDS.inventoryVariantSetStatus })
  setStatus(@Payload() env: unknown, @Ctx() context: RmqContext) {
    return this.handle(context, env, p =>
      this.inventory.setVariantStatus(p.variant_id as number, p.status as 'ACTIVE' | 'DISABLED')
    );
  }

  @MessagePattern({ cmd: COMMANDS.inventoryStockAdjust })
  adjustStock(@Payload() env: unknown, @Ctx() context: RmqContext) {
    return this.handle(
      context,
      env,
      (p, e) =>
        this.inventory.adjustStock(
          Number(p.variant_id),
          Number(p.delta),
          String(p.operation_key || p.idempotency_key || ''),
          String(p.reason || 'Admin stock adjustment'),
          e.actor?.subject_id ? String(e.actor.subject_id) : undefined
        ),
      true
    );
  }

  @MessagePattern({ cmd: COMMANDS.inventoryStockList })
  listStock(@Payload() env: unknown, @Ctx() context: RmqContext) {
    return this.handle(context, env, () => this.inventory.listStockOverview(), true);
  }

  @MessagePattern({ cmd: COMMANDS.inventoryBatchList })
  listBatches(@Payload() env: unknown, @Ctx() context: RmqContext) {
    return this.handle(
      context,
      env,
      p =>
        this.inventory.listBatches({
          origin_type: p.origin_type ? String(p.origin_type) : undefined,
          qc_status: p.qc_status ? String(p.qc_status) : undefined,
          variant_id: p.variant_id ? Number(p.variant_id) : undefined,
          min_aging_days: p.min_aging_days !== undefined ? Number(p.min_aging_days) : undefined,
          only_remaining: Boolean(p.only_remaining),
          sort: p.sort === 'oldest' ? 'oldest' : 'newest',
          limit: p.limit ? Number(p.limit) : undefined
        }),
      true
    );
  }

  @MessagePattern({ cmd: COMMANDS.inventoryBatchInbound })
  inboundReceive(@Payload() env: unknown, @Ctx() context: RmqContext) {
    return this.handle(
      context,
      env,
      (p, e) =>
        this.inventory.inboundReceive({
          variant_id: Number(p.variant_id),
          quantity: Number(p.quantity),
          lot_code: p.lot_code ? String(p.lot_code) : undefined,
          source_ref: p.source_ref ? String(p.source_ref) : undefined,
          note: p.note ? String(p.note) : undefined,
          operation_key: String(p.operation_key || ''),
          actor_id: e.actor?.subject_id ? String(e.actor.subject_id) : undefined
        } as InboundReceiveInput),
      true
    );
  }

  @MessagePattern({ cmd: COMMANDS.inventoryBatchQc })
  qcInspect(@Payload() env: unknown, @Ctx() context: RmqContext) {
    return this.handle(
      context,
      env,
      (p, e) =>
        this.inventory.qcInspectBatch({
          batch_id: String(p.batch_id || ''),
          pass_qty: Number(p.pass_qty),
          fail_qty: Number(p.fail_qty),
          qc_note: p.qc_note ? String(p.qc_note) : undefined,
          operation_key: String(p.operation_key || ''),
          actor_id: e.actor?.subject_id ? String(e.actor.subject_id) : undefined
        } as QcInspectInput),
      true
    );
  }

  @MessagePattern({ cmd: COMMANDS.inventoryBatchRmaQuarantine })
  rmaQuarantine(@Payload() env: unknown, @Ctx() context: RmqContext) {
    return this.handle(
      context,
      env,
      (p, e) =>
        this.inventory.rmaQuarantineReceive({
          variant_id: Number(p.variant_id),
          quantity: Number(p.quantity),
          rma_code: String(p.rma_code || ''),
          order_id: p.order_id ? Number(p.order_id) : undefined,
          reason_code: p.reason_code ? String(p.reason_code) : undefined,
          note: p.note ? String(p.note) : undefined,
          operation_key: String(p.operation_key || ''),
          actor_id: e.actor?.subject_id ? String(e.actor.subject_id) : 'system'
        } as RmaQuarantineInput),
      true
    );
  }

  @MessagePattern({ cmd: COMMANDS.inventoryBatchRmaResolve })
  rmaResolve(@Payload() env: unknown, @Ctx() context: RmqContext) {
    return this.handle(
      context,
      env,
      (p, e) =>
        this.inventory.rmaResolveBatch({
          batch_id: String(p.batch_id || ''),
          disposition: String(p.disposition || '') as RmaResolveInput['disposition'],
          qc_note: p.qc_note ? String(p.qc_note) : undefined,
          operation_key: String(p.operation_key || ''),
          actor_id: e.actor?.subject_id ? String(e.actor.subject_id) : undefined
        }),
      true
    );
  }
}
