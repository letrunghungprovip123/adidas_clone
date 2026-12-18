import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags
} from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import { COMMANDS } from '../../../../libs/contracts/src';
import { CurrentUser, Roles, type GatewayUser } from '../../../../libs/bff-core/src';
import { RmqClientService } from '../../../../libs/service-clients/src';

type CatalogVariantMeta = {
  variant_id: number;
  product_id: number;
  sku: string;
  size: string;
  color: string;
  variant_status: string;
  product_name: string;
  product_slug: string;
  product_status: string;
  base_price_vnd: string;
  sale_price_vnd?: string | null;
  category_id: number | null;
  category_name: string | null;
  image_url: string | null;
};

type InventoryStockRow = {
  variant_id: number;
  sku: string | null;
  on_hand_qty: number;
  reserved_qty: number;
  available_qty: number;
  pending_qc_qty: number;
  rma_quarantine_qty: number;
  clearance_qty: number;
  damaged_qty: number;
  status: 'ACTIVE' | 'DISABLED';
  last_sold_at: string | null;
  oldest_available_received_at: string | null;
  max_aging_days: number;
  pending_qc_batches: number;
  pending_rma_batches: number;
  active_batch_count: number;
  updated_at: string;
};

type InventoryBatchItem = {
  id: string;
  lot_code: string;
  variant_id: number;
  sku: string | null;
  origin_type: string;
  source_ref: string | null;
  qc_status: string;
  initial_qty: number;
  remaining_qty: number;
  note: string | null;
  received_at: string;
  qc_by: string | null;
  qc_at: string | null;
  qc_note: string | null;
  aging_days: number;
  last_sold_at?: string | null;
  created_at: string;
  updated_at: string;
};

@ApiTags('admin-inventory')
@Roles('ADMIN')
@ApiBearerAuth()
@Controller()
export class AdminInventoryController {
  constructor(private readonly rmq: RmqClientService) {}

  private async loadCatalogVariantMap(user?: GatewayUser): Promise<Map<number, CatalogVariantMeta>> {
    const res = await this.rmq.catalog<{ items: CatalogVariantMeta[] }>(
      COMMANDS.catalogVariantList,
      {},
      { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
    );
    const map = new Map<number, CatalogVariantMeta>();
    for (const item of res?.items ?? []) {
      map.set(Number(item.variant_id), item);
    }
    return map;
  }

  @Get(['api/v1/admin/inventory/overview', 'admin/inventory/overview'])
  @ApiOperation({ summary: 'Admin warehouse stock matrix across all products, colors, and sizes' })
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'size', required: false })
  @ApiQuery({ name: 'color', required: false })
  @ApiQuery({ name: 'category', required: false })
  @ApiQuery({ name: 'filter', required: false, enum: ['ALL', 'LOW_STOCK', 'OUT_OF_STOCK', 'PENDING_QC', 'HAS_RMA', 'AGING_30'] })
  @ApiQuery({ name: 'page', required: false })
  @ApiQuery({ name: 'limit', required: false })
  @ApiResponse({ status: 200, description: 'Enriched warehouse stock matrix with KPIs and facets' })
  async getOverview(
    @Query('q') q?: string,
    @Query('size') size?: string,
    @Query('color') color?: string,
    @Query('category') category?: string,
    @Query('filter') filter?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @CurrentUser() user?: GatewayUser
  ) {
    const [invRes, catalogMap] = await Promise.all([
      this.rmq.inventory<{ items: InventoryStockRow[]; kpis: Record<string, number> }>(
        COMMANDS.inventoryStockList,
        {},
        { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
      ),
      this.loadCatalogVariantMap(user)
    ]);

    const sizesSet = new Set<string>();
    const colorsSet = new Set<string>();
    const categoriesSet = new Set<string>();

    const enriched = (invRes?.items ?? []).map(row => {
      const meta = catalogMap.get(Number(row.variant_id));
      if (meta?.size) sizesSet.add(meta.size);
      if (meta?.color) colorsSet.add(meta.color);
      if (meta?.category_name) categoriesSet.add(meta.category_name);
      return {
        ...row,
        product_id: meta?.product_id ?? null,
        product_name: meta?.product_name ?? `Variant #${row.variant_id}`,
        product_slug: meta?.product_slug ?? null,
        product_status: meta?.product_status ?? null,
        size: meta?.size ?? '—',
        color: meta?.color ?? '—',
        category_id: meta?.category_id ?? null,
        category_name: meta?.category_name ?? 'Chưa phân loại',
        base_price_vnd: meta?.base_price_vnd ?? '0',
        sale_price_vnd: meta?.sale_price_vnd ?? null,
        image_url: meta?.image_url ?? null
      };
    });

    const queryText = (q || '').trim().toLowerCase();
    const filterKey = (filter || 'ALL').toUpperCase();

    const filtered = enriched.filter(item => {
      if (size && size !== 'ALL' && item.size !== size) return false;
      if (color && color !== 'ALL' && item.color.toLowerCase() !== color.toLowerCase()) return false;
      if (category && category !== 'ALL' && item.category_name !== category) return false;
      if (filterKey === 'OUT_OF_STOCK' && item.available_qty > 0) return false;
      if (filterKey === 'LOW_STOCK' && !(item.available_qty > 0 && item.available_qty <= 5)) return false;
      if (filterKey === 'PENDING_QC' && item.pending_qc_qty <= 0) return false;
      if (filterKey === 'HAS_RMA' && item.rma_quarantine_qty <= 0) return false;
      if (filterKey === 'AGING_30' && !(item.available_qty > 0 && item.max_aging_days >= 30)) return false;
      if (queryText) {
        const hay = `${item.product_name} ${item.sku || ''} ${item.size} ${item.color} ${item.category_name}`.toLowerCase();
        if (!hay.includes(queryText)) return false;
      }
      return true;
    });

    const pageNum = Math.max(1, Number(page || 1));
    const pageLimit = Math.min(Math.max(1, Number(limit || 50)), 500);
    const start = (pageNum - 1) * pageLimit;
    const paged = filtered.slice(start, start + pageLimit);

    return {
      items: paged,
      total: filtered.length,
      page: pageNum,
      limit: pageLimit,
      kpis: invRes?.kpis ?? {},
      facets: {
        sizes: [...sizesSet].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
        colors: [...colorsSet].sort(),
        categories: [...categoriesSet].sort()
      }
    };
  }

  @Get(['api/v1/admin/inventory/batches', 'admin/inventory/batches'])
  @ApiOperation({ summary: 'List inventory batches for Inbound QC, RMA Quarantine, or Aging analysis' })
  @ApiQuery({ name: 'origin_type', required: false })
  @ApiQuery({ name: 'qc_status', required: false })
  @ApiQuery({ name: 'variant_id', required: false })
  @ApiQuery({ name: 'min_aging_days', required: false })
  @ApiQuery({ name: 'only_remaining', required: false })
  @ApiQuery({ name: 'q', required: false })
  @ApiResponse({ status: 200, description: 'Enriched inventory batches with KPI summary' })
  async listBatches(
    @Query('origin_type') originType?: string,
    @Query('qc_status') qcStatus?: string,
    @Query('variant_id') variantId?: string,
    @Query('min_aging_days') minAgingDays?: string,
    @Query('only_remaining') onlyRemaining?: string,
    @Query('q') q?: string,
    @CurrentUser() user?: GatewayUser
  ) {
    const [batchRes, catalogMap] = await Promise.all([
      this.rmq.inventory<{ items: InventoryBatchItem[]; summary: Record<string, number> }>(
        COMMANDS.inventoryBatchList,
        {
          origin_type: originType || undefined,
          qc_status: qcStatus || undefined,
          variant_id: variantId ? Number(variantId) : undefined,
          min_aging_days: minAgingDays !== undefined ? Number(minAgingDays) : undefined,
          only_remaining: onlyRemaining === 'true',
          sort: onlyRemaining === 'true' ? 'oldest' : 'newest',
          limit: 2000
        },
        { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
      ),
      this.loadCatalogVariantMap(user)
    ]);

    const queryText = (q || '').trim().toLowerCase();
    const enriched = (batchRes?.items ?? [])
      .map(b => {
        const meta = catalogMap.get(Number(b.variant_id));
        return {
          ...b,
          product_id: meta?.product_id ?? null,
          product_name: meta?.product_name ?? `Variant #${b.variant_id}`,
          size: meta?.size ?? '—',
          color: meta?.color ?? '—',
          category_name: meta?.category_name ?? 'Chưa phân loại',
          base_price_vnd: meta?.base_price_vnd ?? '0',
          image_url: meta?.image_url ?? null
        };
      })
      .filter(b => {
        if (!queryText) return true;
        const hay = `${b.lot_code} ${b.source_ref || ''} ${b.product_name} ${b.sku || ''} ${b.size} ${b.color} ${b.note || ''}`.toLowerCase();
        return hay.includes(queryText);
      });

    return {
      items: enriched,
      summary: batchRes?.summary ?? {}
    };
  }

  @Get(['api/v1/admin/inventory/aging', 'admin/inventory/aging'])
  @ApiOperation({ summary: 'Aging inventory report grouped by days in stock for clearance decisions' })
  @ApiQuery({ name: 'bucket', required: false, enum: ['ALL', '0_30', '31_60', '61_90', 'OVER_90', 'NO_RECENT_SALE'] })
  @ApiQuery({ name: 'q', required: false })
  @ApiResponse({ status: 200, description: 'Aging inventory batches with bucket KPIs' })
  async getAgingReport(
    @Query('bucket') bucket?: string,
    @Query('q') q?: string,
    @CurrentUser() user?: GatewayUser
  ) {
    const res = await this.listBatches(undefined, 'AVAILABLE', undefined, undefined, 'true', q, user);
    const bucketKey = (bucket || 'ALL').toUpperCase();
    const nowMs = Date.now();
    const thirtyDaysMs = 30 * 86400 * 1000;

    const filtered = res.items
      .filter(item => {
        const d = Number(item.aging_days ?? 0);
        if (bucketKey === '0_30') return d <= 30;
        if (bucketKey === '31_60') return d > 30 && d <= 60;
        if (bucketKey === '61_90') return d > 60 && d <= 90;
        if (bucketKey === 'OVER_90') return d > 90;
        if (bucketKey === 'NO_RECENT_SALE') {
          if (!item.last_sold_at) return true;
          return nowMs - new Date(item.last_sold_at).getTime() >= thirtyDaysMs;
        }
        return true;
      })
      .sort((a, b) => Number(b.aging_days ?? 0) - Number(a.aging_days ?? 0));

    return {
      items: filtered,
      summary: res.summary
    };
  }

  @Post(['api/v1/admin/inventory/inbound', 'admin/inventory/inbound'])
  @ApiOperation({ summary: 'Receive a new inbound stock batch into PENDING_QC (isolated from sellable stock)' })
  @ApiHeader({ name: 'idempotency-key', required: false })
  @ApiResponse({ status: 201, description: 'Inbound batch created in PENDING_QC' })
  inboundReceive(
    @Body()
    body: {
      variant_id: number;
      quantity: number;
      lot_code?: string;
      source_ref?: string;
      note?: string;
    },
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const variantId = Number(body?.variant_id);
    const quantity = Number(body?.quantity);
    if (!Number.isSafeInteger(variantId) || variantId <= 0) {
      throw new BadRequestException('variant_id phải là số nguyên dương');
    }
    if (!Number.isSafeInteger(quantity) || quantity <= 0) {
      throw new BadRequestException('quantity phải lớn hơn 0');
    }
    return this.rmq.inventory(
      COMMANDS.inventoryBatchInbound,
      {
        variant_id: variantId,
        quantity,
        lot_code: body?.lot_code?.trim() || undefined,
        source_ref: body?.source_ref?.trim() || undefined,
        note: body?.note?.trim() || undefined,
        operation_key: idempotencyKey || `inbound-${variantId}-${randomUUID()}`
      },
      { kind: 'admin', subject_id: String(user.user_id) }
    );
  }

  @Post(['api/v1/admin/inventory/batches/:id/qc', 'admin/inventory/batches/:id/qc'])
  @ApiOperation({ summary: 'End-of-day QC inspection: approve passed units into sellable stock and isolate failed units' })
  @ApiParam({ name: 'id', description: 'Batch UUID' })
  @ApiHeader({ name: 'idempotency-key', required: false })
  @ApiResponse({ status: 201, description: 'Batch QC completed' })
  qcInspectBatch(
    @Param('id') batchId: string,
    @Body() body: { pass_qty: number; fail_qty: number; qc_note?: string },
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const passQty = Number(body?.pass_qty ?? 0);
    const failQty = Number(body?.fail_qty ?? 0);
    if (!Number.isSafeInteger(passQty) || passQty < 0 || !Number.isSafeInteger(failQty) || failQty < 0) {
      throw new BadRequestException('pass_qty và fail_qty phải là số nguyên không âm');
    }
    if (passQty + failQty <= 0) {
      throw new BadRequestException('Tổng số lượng kiểm định phải lớn hơn 0');
    }
    return this.rmq.inventory(
      COMMANDS.inventoryBatchQc,
      {
        batch_id: batchId,
        pass_qty: passQty,
        fail_qty: failQty,
        qc_note: body?.qc_note?.trim() || undefined,
        operation_key: idempotencyKey || `qc-${batchId}-${randomUUID()}`
      },
      { kind: 'admin', subject_id: String(user.user_id) }
    );
  }

  @Post(['api/v1/admin/inventory/batches/:id/rma-resolve', 'admin/inventory/batches/:id/rma-resolve'])
  @ApiOperation({ summary: 'Resolve a quarantined RMA return batch: restock as new, mark for clearance, or write off as damaged' })
  @ApiParam({ name: 'id', description: 'RMA Batch UUID' })
  @ApiHeader({ name: 'idempotency-key', required: false })
  @ApiResponse({ status: 201, description: 'RMA batch disposition completed' })
  rmaResolveBatch(
    @Param('id') batchId: string,
    @Body() body: { disposition: 'RESTOCK_NEW' | 'CLEARANCE' | 'DAMAGED'; qc_note?: string },
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const disposition = String(body?.disposition || '').toUpperCase();
    if (!['RESTOCK_NEW', 'CLEARANCE', 'DAMAGED'].includes(disposition)) {
      throw new BadRequestException('disposition phải là RESTOCK_NEW, CLEARANCE hoặc DAMAGED');
    }
    return this.rmq.inventory(
      COMMANDS.inventoryBatchRmaResolve,
      {
        batch_id: batchId,
        disposition,
        qc_note: body?.qc_note?.trim() || undefined,
        operation_key: idempotencyKey || `rma-resolve-${batchId}-${randomUUID()}`
      },
      { kind: 'admin', subject_id: String(user.user_id) }
    );
  }
}
