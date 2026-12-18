import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpException,
  HttpStatus,
  Param,
  Post,
  Query
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiHeader, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import { COMMANDS } from '../../../../libs/contracts/src';
import { CurrentUser, Roles, type GatewayUser } from '../../../../libs/bff-core/src';
import { RmqClientService } from '../../../../libs/service-clients/src';
import {
  AdminAdjustInventorySwaggerDto,
  AdminAdjustLoyaltySwaggerDto,
  AdminCreateUserSwaggerDto
} from '../swagger/admin.swagger';

@ApiTags('admin-users-loyalty')
@Roles('ADMIN')
@ApiBearerAuth()
@Controller()
export class AdminUsersLoyaltyController {
  constructor(private readonly rmq: RmqClientService) {}

  // --- Customer / User Admin Queries ---

  @Get(['api/v1/admin/users', 'users'])
  @ApiOperation({ summary: 'Admin list all users' })
  @ApiQuery({ name: 'page', required: false, example: '1' })
  @ApiQuery({ name: 'limit', required: false, example: '100' })
  @ApiResponse({ status: 200, description: 'Merged identity accounts and customer profiles' })
  async listUsers(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @CurrentUser() user?: GatewayUser
  ) {
    const p = page ? Number(page) : 1;
    const l = limit ? Number(limit) : 100;
    const idUrl = process.env.V2_IDENTITY_SERVICE_URL || 'http://127.0.0.1:4101';

    let accounts: Array<Record<string, unknown>> = [];
    let total = 0;

    try {
      const internalToken = process.env.V2_IDENTITY_INTERNAL_TOKEN || process.env.V2_CUSTOMER_INTERNAL_TOKEN || '';
      const resp = await fetch(`${idUrl}/api/v1/auth/accounts?page=${p}&limit=${l}`, {
        headers: internalToken ? { 'x-internal-token': internalToken } : undefined,
        signal: AbortSignal.timeout(4000)
      });
      if (resp.ok) {
        const body = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
        accounts = (Array.isArray(body?.data) ? body.data : Array.isArray(body) ? body : []) as Array<Record<string, unknown>>;
        total = Number(body?.total || accounts.length);
      }
    } catch {
      // Fallback
    }

    const customerProfiles: Record<number, Record<string, unknown>> = {};
    try {
      const res = await this.rmq.customer<Array<Record<string, unknown>>>(
        COMMANDS.customerProfileList,
        { page: p, limit: l },
        { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
      );
      const list = Array.isArray(res) ? res : [];
      for (const item of list) {
        const cid = Number(item.customer_id || item.id);
        if (cid) customerProfiles[cid] = item;
      }
    } catch {
      // Best-effort
    }

    if (accounts.length > 0) {
      const merged = accounts.map(acc => {
        const cid = Number(acc.id);
        const prof = customerProfiles[cid] || {};
        const roles = (Array.isArray(acc.roles) ? acc.roles : ['CUSTOMER']) as string[];
        return {
          id: cid,
          customer_id: cid,
          name: (prof.display_name as string) || (prof.name as string) || (typeof acc.email === 'string' ? acc.email.split('@')[0] : `User #${cid}`),
          email: acc.email,
          phone: (prof.phone as string) || '',
          address: (prof.address as string) || '',
          avatar_url: (prof.avatar_url as string) || '',
          roles,
          is_admin: roles.includes('ADMIN'),
          is_email_verified: Boolean(acc.email_verified),
          status: (acc.status as string) || 'ACTIVE',
          created_at: acc.created_at
        };
      });
      return { data: merged, total, page: p, limit: l };
    }

    // Fallback if identity account fetch fails
    const fallbackList = Object.values(customerProfiles);
    return { data: fallbackList, total: fallbackList.length, page: p, limit: l };
  }

  @Roles('ADMIN')
  @Get('api/v1/admin/users/profile')
  @ApiOperation({ summary: 'Admin inspect customer profile or current admin user profile' })
  @ApiQuery({ name: 'id', required: false, description: 'Optional target user ID (Admin only)' })
  @ApiQuery({ name: 'userId', required: false, description: 'Optional alias for id' })
  @ApiResponse({ status: 200, description: 'Resolved user profile' })
  async getCustomerProfile(
    @Query('id') id?: string,
    @Query('userId') userId?: string,
    @CurrentUser() user?: GatewayUser
  ) {
    // Admin inspecting a specific user by id
    if (id || userId) {
      const targetId = Number(id ?? userId);
      const res = await this.rmq.customer<Record<string, unknown>>(
        COMMANDS.customerProfileGet,
        { customer_id: targetId },
        { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
      );
      return res;
    }

    // Current Admin user details for admin login
    return {
      id: user?.user_id,
      customer_id: user?.user_id,
      email: user?.email || 'admin@adidas-clone.local',
      name: user?.email ? user.email.split('@')[0] : 'Admin',
      roles: user?.roles || ['ADMIN'],
      is_admin: true,
      status: 'ACTIVE'
    };
  }

  @Post(['api/v1/admin/users', 'users'])
  @ApiOperation({ summary: 'Admin create new user' })
  @ApiBody({ type: AdminCreateUserSwaggerDto })
  @ApiResponse({ status: 201, description: 'User account and customer profile created' })
  async createUser(
    @Body() body: Record<string, unknown>,
    @CurrentUser() user?: GatewayUser
  ) {
    const email = typeof body.email === 'string' ? body.email.trim() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('Valid email is required');
    }
    if (password.length < 12 || password.length > 128) {
      throw new BadRequestException('Password must be between 12 and 128 characters');
    }
    const name = String(body.name || email.split('@')[0]);

    const authRes = await fetch(`${process.env.V2_IDENTITY_SERVICE_URL || 'http://127.0.0.1:4101'}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(10000)
    });
    const authData = (await authRes.json().catch(() => ({}))) as Record<string, unknown>;
    if (!authRes.ok) {
      throw new HttpException(authData, authRes.status);
    }
    const accountId = (authData.account as Record<string, unknown>)?.id || authData.user_id;
    if (accountId) {
      await this.rmq.customer(
        COMMANDS.customerProfileEnsure,
        { customer_id: Number(accountId), idempotency_key: randomUUID() },
        { kind: 'system', subject_id: String(user?.user_id ?? 0) }
      );
      const patchData: Record<string, unknown> = { display_name: name };
      if (typeof body.phone === 'string' && body.phone.trim()) {
        patchData.phone = body.phone.trim();
      }
      await this.rmq.customer(
        COMMANDS.customerProfileUpdate,
        {
          customer_id: Number(accountId),
          data: patchData,
          patch: patchData,
          expected_version: 1,
          idempotency_key: randomUUID()
        },
        { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
      );
    }
    return { ok: true, message: 'User created successfully', data: { email, name, id: accountId } };
  }

  @Delete(['api/v1/admin/users/:id', 'users/:id'])
  @ApiOperation({ summary: 'Admin deactivate user account' })
  @ApiParam({ name: 'id', example: '2', description: 'User account ID' })
  @ApiResponse({ status: 200, description: 'User account deactivated' })
  async deleteUser(@Param('id') id: string) {
    const idUrl = process.env.V2_IDENTITY_SERVICE_URL || 'http://127.0.0.1:4101';
    const internalToken = process.env.V2_IDENTITY_INTERNAL_TOKEN || process.env.V2_CUSTOMER_INTERNAL_TOKEN || '';
    const resp = await fetch(`${idUrl}/api/v1/auth/accounts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: internalToken ? { 'x-internal-token': internalToken } : undefined,
      signal: AbortSignal.timeout(8000)
    });
    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    if (!resp.ok) {
      throw new HttpException(data, resp.status || HttpStatus.BAD_GATEWAY);
    }
    return data;
  }

  // --- Inventory Stock Management ---

  @Post(['api/v1/admin/inventory/:variantId/adjust', 'admin/inventory/:variantId/adjust'])
  @ApiOperation({ summary: 'Admin adjust real on-hand stock for a product variant' })
  @ApiParam({ name: 'variantId', example: '1', description: 'Product variant ID' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: AdminAdjustInventorySwaggerDto })
  @ApiResponse({ status: 201, description: 'Inventory stock adjusted and movement logged' })
  adjustInventoryStock(
    @Param('variantId') variantId: string,
    @Body() body: { delta: number; reason?: string },
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const delta = Number(body?.delta);
    if (!Number.isSafeInteger(delta) || delta === 0) {
      throw new BadRequestException('delta must be a non-zero integer');
    }
    return this.rmq.inventory(
      COMMANDS.inventoryStockAdjust,
      {
        variant_id: Number(variantId),
        delta,
        reason: (body?.reason || 'Admin manual stock adjustment').trim(),
        operation_key: idempotencyKey || `admin-stock-${variantId}-${randomUUID()}`
      },
      { kind: 'admin', subject_id: String(user.user_id) }
    );
  }

  // --- SQL Analytics Dashboard ---

  @Get(['api/v1/admin/analytics/summary', 'admin/analytics/summary'])
  @ApiOperation({ summary: 'Admin SQL-aggregated business analytics summary' })
  @ApiQuery({ name: 'range', required: false, enum: ['7d', '30d', '90d', 'all'], example: '30d', description: 'Aggregation time window' })
  @ApiResponse({ status: 200, description: 'Live PostgreSQL KPIs, revenue time-series, top SKUs & payment channel split' })
  async getAnalyticsSummary(
    @Query('range') range?: string,
    @CurrentUser() user?: GatewayUser
  ) {
    const cleanRange = ['7d', '30d', '90d', 'all'].includes(String(range || '').toLowerCase())
      ? String(range).toLowerCase()
      : '30d';

    const [orderAnalytics, customerTotal] = await Promise.all([
      this.rmq.order<Record<string, unknown>>(
        COMMANDS.orderAnalyticsSummaryGet,
        { range: cleanRange },
        { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
      ),
      this.fetchTotalCustomersCount(user?.user_id)
    ]);

    const kpis = (orderAnalytics?.kpis as Record<string, unknown>) || {};
    return {
      ...orderAnalytics,
      kpis: {
        ...kpis,
        total_customers: customerTotal
      }
    };
  }

  private async fetchTotalCustomersCount(adminId?: number): Promise<number> {
    const idUrl = process.env.V2_IDENTITY_SERVICE_URL || 'http://127.0.0.1:4101';
    try {
      const internalToken =
        process.env.V2_IDENTITY_INTERNAL_TOKEN || process.env.V2_CUSTOMER_INTERNAL_TOKEN || '';
      const resp = await fetch(`${idUrl}/api/v1/auth/accounts?page=1&limit=200`, {
        headers: internalToken ? { 'x-internal-token': internalToken } : undefined,
        signal: AbortSignal.timeout(3000)
      });
      if (resp.ok) {
        const body = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
        const accounts = (
          Array.isArray(body?.data) ? body.data : Array.isArray(body) ? body : []
        ) as Array<Record<string, unknown>>;
        if (accounts.length > 0) {
          const customersOnly = accounts.filter(acc => {
            const roles = Array.isArray(acc.roles) ? acc.roles : [];
            return !roles.includes('ADMIN');
          });
          return customersOnly.length || Number(body?.total || accounts.length);
        }
      }
    } catch {
      // Fallback to customer-service profile list
    }

    try {
      const res = await this.rmq.customer<Array<Record<string, unknown>>>(
        COMMANDS.customerProfileList,
        { page: 1, limit: 200 },
        { kind: 'admin', subject_id: String(adminId ?? 0) }
      );
      return Array.isArray(res) ? res.length : 0;
    } catch {
      return 0;
    }
  }

  // --- Admin Loyalty Wallet & CSKH Adjustments ---

  private computeNikeMemberTier(postedPoints: number) {
    const pts = Math.max(0, Number(postedPoints || 0));
    if (pts >= 5000) {
      return {
        tier_code: 'PLATINUM',
        tier_name: 'Nike Platinum',
        next_tier_name: null,
        next_tier_threshold: null,
        points_to_next_tier: 0,
        progress_pct: 100
      };
    }
    if (pts >= 2000) {
      return {
        tier_code: 'GOLD',
        tier_name: 'Nike Gold',
        next_tier_name: 'Nike Platinum',
        next_tier_threshold: 5000,
        points_to_next_tier: 5000 - pts,
        progress_pct: Math.min(100, Math.round(((pts - 2000) / 3000) * 100))
      };
    }
    if (pts >= 500) {
      return {
        tier_code: 'SILVER',
        tier_name: 'Nike Silver',
        next_tier_name: 'Nike Gold',
        next_tier_threshold: 2000,
        points_to_next_tier: 2000 - pts,
        progress_pct: Math.min(100, Math.round(((pts - 500) / 1500) * 100))
      };
    }
    return {
      tier_code: 'MEMBER',
      tier_name: 'Nike Member',
      next_tier_name: 'Nike Silver',
      next_tier_threshold: 500,
      points_to_next_tier: 500 - pts,
      progress_pct: Math.min(100, Math.round((pts / 500) * 100))
    };
  }

  @Get(['api/v1/admin/users/:id/loyalty', 'admin/users/:id/loyalty'])
  @ApiOperation({ summary: 'Admin inspect customer Nike Member loyalty wallet and immutable ledger' })
  @ApiParam({ name: 'id', example: '1', description: 'Customer account ID' })
  @ApiQuery({ name: 'page', required: false, example: '1' })
  @ApiQuery({ name: 'limit', required: false, example: '50' })
  @ApiResponse({ status: 200, description: 'Customer loyalty wallet, tier progress and ledger entries' })
  async getCustomerLoyaltyWallet(
    @Param('id') id: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @CurrentUser() user?: GatewayUser
  ) {
    const customerId = Number(id);
    if (!Number.isSafeInteger(customerId) || customerId <= 0) {
      throw new BadRequestException('Valid customer id is required');
    }

    // Ensure profile & wallet row exist for this account
    await this.rmq
      .customer(
        COMMANDS.customerProfileEnsure,
        { customer_id: customerId, idempotency_key: `admin-wallet-ensure:${customerId}` },
        { kind: 'system', subject_id: String(user?.user_id ?? 0) }
      )
      .catch(() => undefined);

    const [balanceRaw, ledgerRaw] = await Promise.all([
      this.rmq.customer<Record<string, unknown>>(
        COMMANDS.customerLoyaltyBalanceGet,
        { customer_id: customerId },
        { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
      ),
      this.rmq.customer<Record<string, unknown>>(
        COMMANDS.customerLoyaltyLedgerGet,
        {
          customer_id: customerId,
          page: page ? Number(page) : 1,
          limit: limit ? Number(limit) : 50
        },
        { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
      )
    ]);

    const postedPoints = Number(balanceRaw?.posted_points ?? 0);
    const reservedPoints = Number(balanceRaw?.reserved_points ?? 0);
    const availablePoints = Number(balanceRaw?.available_points ?? postedPoints - reservedPoints);
    const tier = this.computeNikeMemberTier(postedPoints);
    const ledgerItems = Array.isArray(ledgerRaw?.data)
      ? ledgerRaw.data
      : Array.isArray(ledgerRaw)
        ? ledgerRaw
        : [];

    return {
      customer_id: customerId,
      balance: {
        customer_id: customerId,
        posted_points: postedPoints,
        reserved_points: reservedPoints,
        available_points: availablePoints,
        version: Number(balanceRaw?.version ?? 1),
        ...tier
      },
      ledger: ledgerItems
    };
  }

  @Post(['api/v1/admin/users/:id/loyalty/adjust', 'admin/users/:id/loyalty/adjust'])
  @ApiOperation({ summary: 'Admin CSKH adjust customer loyalty points with mandatory audit reason' })
  @ApiParam({ name: 'id', example: '1', description: 'Customer account ID' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: AdminAdjustLoyaltySwaggerDto })
  @ApiResponse({ status: 201, description: 'Loyalty points adjusted and recorded in immutable ledger' })
  async adjustCustomerLoyaltyPoints(
    @Param('id') id: string,
    @Body() body: { delta_points?: number; delta?: number; reason?: string },
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const customerId = Number(id);
    if (!Number.isSafeInteger(customerId) || customerId <= 0) {
      throw new BadRequestException('Valid customer id is required');
    }
    const delta = Number(body?.delta_points ?? body?.delta);
    if (!Number.isSafeInteger(delta) || delta === 0 || Math.abs(delta) > 100000) {
      throw new BadRequestException('Số điểm điều chỉnh phải là số nguyên khác 0 (tối đa ±100,000 điểm)');
    }
    const rawReason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    if (rawReason.length < 5 || rawReason.length > 220) {
      throw new BadRequestException('Lý do kiểm toán (reason) bắt buộc từ 5 đến 220 ký tự');
    }

    const adminId = user?.user_id ?? 0;
    const opKey = idempotencyKey || randomUUID();
    const sourceRef = `admin-adj:${adminId}:${opKey}`;
    const auditReason = `[Admin #${adminId}] ${rawReason}`.slice(0, 250);

    await this.rmq
      .customer(
        COMMANDS.customerProfileEnsure,
        { customer_id: customerId, idempotency_key: `admin-wallet-ensure:${customerId}` },
        { kind: 'system', subject_id: String(adminId) }
      )
      .catch(() => undefined);

    const adjustRes = await this.rmq.customer<Record<string, unknown>>(
      COMMANDS.customerLoyaltyAdjust,
      {
        customer_id: customerId,
        delta_points: delta,
        source_type: 'ADMIN',
        source_ref: sourceRef,
        idempotency_key: opKey,
        reason: auditReason
      },
      { kind: 'system', subject_id: String(adminId) }
    );

    const updatedWallet = await this.getCustomerLoyaltyWallet(id, '1', '50', user);
    return {
      ok: true,
      adjustment: {
        ...adjustRes,
        delta_points: delta,
        source_type: 'ADMIN',
        source_ref: sourceRef,
        reason: auditReason
      },
      ...updatedWallet
    };
  }
}
