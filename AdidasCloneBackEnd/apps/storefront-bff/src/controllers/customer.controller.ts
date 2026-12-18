import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Query
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiHeader, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import { CurrentUser, Roles, type GatewayUser } from '../../../../libs/bff-core/src';
import { COMMANDS } from '../../../../libs/contracts/src';
import { RmqClientService } from '../../../../libs/service-clients/src';
import {
  AddWishlistSwaggerDto,
  CreateAddressSwaggerDto,
  UpdateAddressSwaggerDto,
  UpdateCustomerProfileSwaggerDto
} from '../swagger/customer-cart.swagger';

@ApiTags('customer')
@ApiBearerAuth()
@Controller()
export class CustomerController {
  constructor(private readonly rmq: RmqClientService) {}

  // --- Profile ---

  @Get(['api/v1/customer/profile'])
  @ApiOperation({ summary: 'Get current customer profile' })
  @ApiResponse({ status: 200, description: 'Current authenticated customer profile' })
  profile(@CurrentUser() user: GatewayUser) {
    return this.rmq.customer(
      COMMANDS.customerProfileGet,
      { customer_id: user.user_id },
      { kind: 'customer', subject_id: String(user.user_id) }
    );
  }

  @Roles('ADMIN', 'CUSTOMER')
  @Get(['users/getById'])
  @ApiOperation({ summary: 'Resolve current customer profile or admin self-profile on login' })
  @ApiQuery({ name: 'id', required: false, description: 'Optional target user ID (Admin only)' })
  @ApiQuery({ name: 'userId', required: false, description: 'Optional alias for id' })
  @ApiResponse({ status: 200, description: 'Resolved user profile' })
  async getById(
    @Query('id') id?: string,
    @Query('userId') userId?: string,
    @CurrentUser() user?: GatewayUser,
    @Headers('authorization') authHeader?: string
  ) {
    const isAdmin = user?.roles?.includes('ADMIN') ?? false;

    // Normal customer querying their own profile
    if (!isAdmin) {
      if (!user?.user_id) {
        return {
          id: 0,
          customer_id: 0,
          email: '',
          name: 'Guest',
          roles: ['CUSTOMER'],
          is_admin: false,
          status: 'ACTIVE'
        };
      }

      let userEmail = user.email || '';
      let socialProvider: string | null =
        user.auth_provider && user.auth_provider !== 'local' ? user.auth_provider : null;
      let hasPassword = !socialProvider;

      if (authHeader) {
        try {
          const idUrl = process.env.V2_IDENTITY_SERVICE_URL || 'http://127.0.0.1:4101';
          const meResp = await fetch(`${idUrl}/api/v1/auth/me`, {
            headers: { authorization: authHeader },
            signal: AbortSignal.timeout(3000)
          });
          if (meResp.ok) {
            const meData = (await meResp.json().catch(() => ({}))) as Record<string, unknown>;
            const acc = (meData.account || meData) as Record<string, unknown> | undefined;
            if (!userEmail && typeof acc?.email === 'string') {
              userEmail = acc.email;
            }
            if (typeof acc?.social_provider === 'string' && acc.social_provider.trim()) {
              socialProvider = acc.social_provider.trim().toLowerCase();
            }
            if (typeof acc?.has_password === 'boolean') {
              hasPassword = acc.has_password;
            }
          }
        } catch {
          // preserve best-effort
        }
      }

      try {
        const res = await this.rmq.customer<Record<string, unknown>>(
          COMMANDS.customerProfileGet,
          { customer_id: user.user_id },
          { kind: 'customer', subject_id: String(user.user_id) }
        );
        const profile = res as Record<string, unknown> | undefined;
        return {
          id: user.user_id,
          customer_id: user.user_id,
          email: userEmail,
          name: (typeof profile?.display_name === 'string' ? profile.display_name : undefined) || userEmail?.split('@')[0] || 'User',
          phone: typeof profile?.phone === 'string' ? profile.phone : '',
          address: typeof profile?.address === 'string' ? profile.address : '',
          avatar_url: typeof profile?.avatar_url === 'string' ? profile.avatar_url : '',
          social_provider: socialProvider,
          has_password: hasPassword,
          roles: user.roles || ['CUSTOMER'],
          is_admin: false,
          status: typeof profile?.status === 'string' ? profile.status : 'ACTIVE'
        };
      } catch {
        return {
          id: user.user_id,
          customer_id: user.user_id,
          email: userEmail,
          name: userEmail?.split('@')[0] || 'User',
          social_provider: socialProvider,
          has_password: hasPassword,
          roles: user.roles || ['CUSTOMER'],
          is_admin: false,
          status: 'ACTIVE'
        };
      }
    }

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

  @Patch(['api/v1/customer/profile', 'users/:id'])
  @ApiOperation({ summary: 'Update customer profile' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: UpdateCustomerProfileSwaggerDto })
  @ApiResponse({ status: 200, description: 'Updated customer profile with incremented version' })
  async updateProfile(
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: GatewayUser,
    @Param('id') id?: string,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || randomUUID();
    const isAdmin = user.roles?.includes('ADMIN') ?? false;
    const targetId = id && isAdmin ? Number(id) : user.user_id;
    const actor = { kind: isAdmin ? ('admin' as const) : ('customer' as const), subject_id: String(user.user_id) };

    const cleanPatch: Record<string, unknown> = {};
    const displayName = body?.display_name ?? body?.name;
    if (typeof displayName === 'string' && displayName.trim()) {
      cleanPatch.display_name = displayName.trim();
    }
    if (body?.phone !== undefined) {
      cleanPatch.phone = typeof body.phone === 'string' && body.phone.trim() ? body.phone.trim() : null;
    }
    if (body?.avatar_url !== undefined) {
      cleanPatch.avatar_url = typeof body.avatar_url === 'string' && body.avatar_url.trim() ? body.avatar_url.trim() : null;
    }

    if (isAdmin) {
      await this.rmq
        .customer(
          COMMANDS.customerProfileEnsure,
          { customer_id: targetId, idempotency_key: `admin-profile-ensure:${targetId}` },
          { kind: 'system', subject_id: String(user.user_id) }
        )
        .catch(() => undefined);
    }

    let expectedVersion = body?.expected_version ? Number(body.expected_version) : 0;
    if (!expectedVersion) {
      const current = await this.rmq.customer<{ version?: number | string }>(
        COMMANDS.customerProfileGet,
        { customer_id: targetId },
        actor
      ).catch(() => null);
      expectedVersion = Number(current?.version ?? 1);
    }

    return this.rmq.customer(
      COMMANDS.customerProfileUpdate,
      {
        customer_id: targetId,
        data: cleanPatch,
        patch: cleanPatch,
        expected_version: expectedVersion,
        idempotency_key: key
      },
      actor
    );
  }

  // --- Addresses ---

  @Get(['api/v1/customer/addresses', 'addresses/byId', 'addresses'])
  @ApiOperation({ summary: 'List customer shipping addresses' })
  @ApiResponse({ status: 200, description: 'List of saved shipping addresses' })
  addresses(@CurrentUser() user: GatewayUser) {
    return this.rmq.customer(
      COMMANDS.customerAddressList,
      { customer_id: user.user_id },
      { kind: 'customer', subject_id: String(user.user_id) }
    );
  }

  @Post(['api/v1/customer/addresses', 'addresses'])
  @ApiOperation({ summary: 'Create shipping address' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: CreateAddressSwaggerDto })
  @ApiResponse({ status: 201, description: 'Shipping address created' })
  createAddress(
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || randomUUID();
    return this.rmq.customer(
      COMMANDS.customerAddressCreate,
      {
        customer_id: user.user_id,
        data: body,
        idempotency_key: key
      },
      { kind: 'customer', subject_id: String(user.user_id) }
    );
  }

  @Patch(['api/v1/customer/addresses/:id', 'addresses/:id'])
  @ApiOperation({ summary: 'Update shipping address' })
  @ApiParam({ name: 'id', example: '1', description: 'Address ID' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: UpdateAddressSwaggerDto })
  @ApiResponse({ status: 200, description: 'Shipping address updated' })
  updateAddress(
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || randomUUID();
    const patchData: Record<string, unknown> = { ...(body || {}) };
    const expectedVersion = Number(patchData.expected_version ?? 1);
    delete patchData.expected_version;
    delete patchData.is_default;
    return this.rmq.customer(
      COMMANDS.customerAddressUpdate,
      {
        customer_id: user.user_id,
        address_id: Number(id),
        data: patchData,
        patch: patchData,
        expected_version: expectedVersion,
        idempotency_key: key
      },
      { kind: 'customer', subject_id: String(user.user_id) }
    );
  }

  @Post(['api/v1/customer/addresses/:id/default', 'addresses/:id/default'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Set address as default' })
  @ApiParam({ name: 'id', example: '1', description: 'Address ID to set as default' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiResponse({ status: 200, description: 'Address marked as default' })
  defaultAddress(
    @Param('id') id: string,
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || randomUUID();
    return this.rmq.customer(
      COMMANDS.customerAddressDefault,
      {
        customer_id: user.user_id,
        address_id: Number(id),
        idempotency_key: key
      },
      { kind: 'customer', subject_id: String(user.user_id) }
    );
  }

  @Delete(['api/v1/customer/addresses/:id', 'addresses/:id'])
  @ApiOperation({ summary: 'Soft delete shipping address' })
  @ApiParam({ name: 'id', example: '1', description: 'Address ID to delete' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiResponse({ status: 200, description: 'Shipping address deleted' })
  deleteAddress(
    @Param('id') id: string,
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || randomUUID();
    return this.rmq.customer(
      COMMANDS.customerAddressDelete,
      {
        customer_id: user.user_id,
        address_id: Number(id),
        idempotency_key: key
      },
      { kind: 'customer', subject_id: String(user.user_id) }
    );
  }

  // --- Loyalty Points (READ-ONLY — mutations are exclusively handled by Order Saga or Admin CSKH) ---

  @Get(['api/v1/customer/loyalty', 'loyalty-point/me'])
  @ApiOperation({ summary: 'Get current loyalty balance' })
  @ApiResponse({ status: 200, description: 'Nike Member Digital Pass wallet balance' })
  loyaltyBalance(@CurrentUser() user: GatewayUser) {
    return this.rmq.customer(
      COMMANDS.customerLoyaltyBalanceGet,
      { customer_id: user.user_id },
      { kind: 'customer', subject_id: String(user.user_id) }
    );
  }

  @Get(['api/v1/customer/loyalty/ledger', 'loyalty-point/ledger'])
  @ApiOperation({ summary: 'Get customer loyalty ledger history' })
  @ApiQuery({ name: 'page', required: false, example: '1', description: 'Page number (default 1)' })
  @ApiQuery({ name: 'limit', required: false, example: '20', description: 'Items per page (default 20)' })
  @ApiResponse({ status: 200, description: 'Immutable loyalty ledger transactions' })
  loyaltyLedger(
    @CurrentUser() user: GatewayUser,
    @Query('page') page?: string,
    @Query('limit') limit?: string
  ) {
    return this.rmq.customer(
      COMMANDS.customerLoyaltyLedgerGet,
      { customer_id: user.user_id, page: Number(page) || 1, limit: Number(limit) || 20 },
      { kind: 'customer', subject_id: String(user.user_id) }
    );
  }

  // --- Wishlist / Favorites ---

  @Get(['api/v1/customer/wishlist', 'favorites'])
  @ApiOperation({ summary: 'List customer favorite products' })
  @ApiResponse({ status: 200, description: 'List of customer favorited product IDs' })
  wishlist(@CurrentUser() user: GatewayUser) {
    return this.rmq.customer(
      COMMANDS.customerWishlistGet,
      { customer_id: user.user_id },
      { kind: 'customer', subject_id: String(user.user_id) }
    );
  }

  @Post(['api/v1/customer/wishlist', 'favorites'])
  @ApiOperation({ summary: 'Add product to favorites' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: AddWishlistSwaggerDto })
  @ApiResponse({ status: 201, description: 'Product added to favorites' })
  addWishlist(
    @Body() body: { product_id?: number; productId?: number },
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || randomUUID();
    const prodId = Number(body.product_id ?? body.productId);
    return this.rmq.customer(
      COMMANDS.customerWishlistAdd,
      {
        customer_id: user.user_id,
        product_id: prodId,
        idempotency_key: key
      },
      { kind: 'customer', subject_id: String(user.user_id) }
    );
  }

  @Delete(['api/v1/customer/wishlist/:productId', 'favorites/:productId'])
  @ApiOperation({ summary: 'Remove product from favorites' })
  @ApiParam({ name: 'productId', example: '1', description: 'Product ID to remove' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiResponse({ status: 200, description: 'Product removed from favorites' })
  removeWishlist(
    @Param('productId') productId: string,
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || randomUUID();
    return this.rmq.customer(
      COMMANDS.customerWishlistRemove,
      {
        customer_id: user.user_id,
        product_id: Number(productId),
        idempotency_key: key
      },
      { kind: 'customer', subject_id: String(user.user_id) }
    );
  }
}
