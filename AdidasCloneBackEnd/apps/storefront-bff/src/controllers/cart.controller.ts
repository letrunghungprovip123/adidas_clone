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
import { CurrentUser, Public, type GatewayUser } from '../../../../libs/bff-core/src';
import { COMMANDS } from '../../../../libs/contracts/src';
import { RmqClientService } from '../../../../libs/service-clients/src';
import {
  AddCartItemSwaggerDto,
  MergeCartSwaggerDto,
  UpdateCartItemSwaggerDto
} from '../swagger/customer-cart.swagger';

@ApiTags('cart')
@Controller()
export class CartController {
  constructor(private readonly rmq: RmqClientService) {}

  private resolveCartOwner(user?: GatewayUser, sessionIdHeader?: string, sessionIdQuery?: string) {
    if (user && user.user_id) {
      return { customerId: user.user_id, sessionId: null, actorKind: 'customer' as const };
    }
    const sessionId = sessionIdHeader || sessionIdQuery || randomUUID();
    return { customerId: null, sessionId, actorKind: 'guest' as const };
  }

  @Public()
  @ApiBearerAuth()
  @Get(['api/v1/cart', 'cart'])
  @ApiOperation({ summary: 'Get current shopping cart' })
  @ApiHeader({ name: 'x-session-id', required: false, description: 'Optional guest session ID' })
  @ApiQuery({ name: 'session_id', required: false, description: 'Optional guest session ID query fallback' })
  @ApiResponse({ status: 200, description: 'Current shopping cart items and totals' })
  async getCart(
    @CurrentUser() user: GatewayUser | null,
    @Headers('x-session-id') sessionIdHeader?: string,
    @Query('session_id') sessionIdQuery?: string
  ) {
    const owner = this.resolveCartOwner(user || undefined, sessionIdHeader, sessionIdQuery);
    return this.rmq.customer(
      COMMANDS.customerCartGet,
      { customer_id: owner.customerId, session_id: owner.sessionId },
      { kind: owner.actorKind, subject_id: owner.customerId ? String(owner.customerId) : owner.sessionId! }
    );
  }

  @Public()
  @ApiBearerAuth()
  @Post(['api/v1/cart/items', 'cart/items'])
  @ApiOperation({ summary: 'Add an item to the shopping cart' })
  @ApiHeader({ name: 'x-session-id', required: false, description: 'Optional guest session ID' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: AddCartItemSwaggerDto })
  @ApiResponse({ status: 201, description: 'Item added to cart' })
  async addItem(
    @Body() body: { variant_id: number; quantity?: number },
    @CurrentUser() user: GatewayUser | null,
    @Headers('x-session-id') sessionIdHeader?: string,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const owner = this.resolveCartOwner(user || undefined, sessionIdHeader);
    const key = idempotencyKey || randomUUID();
    return this.rmq.customer(
      COMMANDS.customerCartItemAdd,
      {
        customer_id: owner.customerId,
        session_id: owner.sessionId,
        variant_id: body.variant_id,
        quantity: body.quantity ?? 1,
        idempotency_key: key
      },
      { kind: owner.actorKind, subject_id: owner.customerId ? String(owner.customerId) : owner.sessionId! }
    );
  }

  @Public()
  @ApiBearerAuth()
  @Patch(['api/v1/cart/items/:id', 'cart/items/:id'])
  @ApiOperation({ summary: 'Update cart item quantity' })
  @ApiParam({ name: 'id', example: '1', description: 'Cart item or variant ID' })
  @ApiHeader({ name: 'x-session-id', required: false, description: 'Optional guest session ID' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: UpdateCartItemSwaggerDto })
  @ApiResponse({ status: 200, description: 'Cart item quantity updated' })
  async updateItem(
    @Param('id') itemId: string,
    @Body() body: { quantity: number },
    @CurrentUser() user: GatewayUser | null,
    @Headers('x-session-id') sessionIdHeader?: string,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const owner = this.resolveCartOwner(user || undefined, sessionIdHeader);
    const key = idempotencyKey || randomUUID();
    return this.rmq.customer(
      COMMANDS.customerCartItemUpdate,
      {
        customer_id: owner.customerId,
        session_id: owner.sessionId,
        item_id: Number(itemId),
        variant_id: typeof (body as Record<string, unknown>)?.variant_id === 'number'
          ? Number((body as Record<string, unknown>).variant_id)
          : Number(itemId),
        quantity: body.quantity,
        idempotency_key: key
      },
      { kind: owner.actorKind, subject_id: owner.customerId ? String(owner.customerId) : owner.sessionId! }
    );
  }

  @Public()
  @ApiBearerAuth()
  @Delete(['api/v1/cart/items/:id', 'cart/items/:id'])
  @ApiOperation({ summary: 'Remove an item from cart' })
  @ApiParam({ name: 'id', example: '1', description: 'Cart item or variant ID' })
  @ApiHeader({ name: 'x-session-id', required: false, description: 'Optional guest session ID' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiResponse({ status: 200, description: 'Item removed from cart' })
  async removeItem(
    @Param('id') itemId: string,
    @CurrentUser() user: GatewayUser | null,
    @Headers('x-session-id') sessionIdHeader?: string,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const owner = this.resolveCartOwner(user || undefined, sessionIdHeader);
    const key = idempotencyKey || randomUUID();
    return this.rmq.customer(
      COMMANDS.customerCartItemRemove,
      {
        customer_id: owner.customerId,
        session_id: owner.sessionId,
        item_id: Number(itemId),
        variant_id: Number(itemId),
        idempotency_key: key
      },
      { kind: owner.actorKind, subject_id: owner.customerId ? String(owner.customerId) : owner.sessionId! }
    );
  }

  @ApiBearerAuth()
  @Post(['api/v1/cart/merge', 'cart/merge'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Merge guest cart into logged-in customer cart' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: MergeCartSwaggerDto })
  @ApiResponse({ status: 200, description: 'Guest cart merged into authenticated customer cart' })
  async mergeCart(
    @Body() body: { guest_session_id?: string; items?: Array<{ variant_id: number; quantity: number }> },
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || randomUUID();
    return this.rmq.customer(
      COMMANDS.customerCartMerge,
      {
        customer_id: user.user_id,
        guest_session_id: body?.guest_session_id,
        items: Array.isArray(body?.items) ? body.items : [],
        idempotency_key: key
      },
      { kind: 'customer', subject_id: String(user.user_id) }
    );
  }

  @Public()
  @ApiBearerAuth()
  @Delete(['api/v1/cart', 'cart'])
  @ApiOperation({ summary: 'Clear all items in cart' })
  @ApiHeader({ name: 'x-session-id', required: false, description: 'Optional guest session ID' })
  @ApiResponse({ status: 200, description: 'Shopping cart cleared' })
  async clearCart(
    @CurrentUser() user: GatewayUser | null,
    @Headers('x-session-id') sessionIdHeader?: string
  ) {
    const owner = this.resolveCartOwner(user || undefined, sessionIdHeader);
    return this.rmq.customer(
      COMMANDS.customerCartClear,
      { customer_id: owner.customerId, session_id: owner.sessionId },
      { kind: owner.actorKind, subject_id: owner.customerId ? String(owner.customerId) : owner.sessionId! }
    );
  }
}
