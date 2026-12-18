import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Query
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiHeader, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import { CurrentUser, Public, RateLimit, type GatewayUser } from '../../../../libs/bff-core/src';
import { COMMANDS } from '../../../../libs/contracts/src';
import { RmqClientService } from '../../../../libs/service-clients/src';
import {
  CancelOrderSwaggerDto,
  CreateOrderSwaggerDto,
  CreatePaymentIntentSwaggerDto,
  CreateReturnRmaSwaggerDto,
  GuestCancelOrderSwaggerDto,
  GuestCreateReturnRmaSwaggerDto,
  GuestOrderLookupSwaggerDto,
  OrderQuoteSwaggerDto
} from '../swagger/order-commerce.swagger';

@ApiTags('orders')
@Controller()
export class OrdersController {
  constructor(private readonly rmq: RmqClientService) {}

  @Public()
  @ApiBearerAuth()
  @Post(['api/v1/orders/quote', 'orders/quote'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Calculate authoritative order quote with discounts and shipping' })
  @ApiBody({ type: OrderQuoteSwaggerDto })
  @ApiResponse({ status: 200, description: 'Authoritative subtotal, shipping fee, promo discount, loyalty discount and payable total' })
  quote(
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: GatewayUser | null
  ) {
    // Never trust client-supplied customer_id; derive exclusively from verified JWT.
    const safeBody: Record<string, unknown> = { ...(body || {}) };
    delete safeBody.customer_id;
    const customerId = user?.user_id ?? null;
    return this.rmq.order(
      COMMANDS.orderQuoteGet,
      {
        ...safeBody,
        customer_id: customerId
      },
      { kind: customerId ? 'customer' : 'guest', subject_id: customerId ? String(customerId) : undefined }
    );
  }

  @Public()
  @ApiBearerAuth()
  @RateLimit({ limit: 20, ttlSeconds: 60 })
  @Post(['api/v1/orders', 'orders'])
  @ApiOperation({ summary: 'Create order and execute 6-service checkout Saga' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key to prevent duplicate orders' })
  @ApiBody({ type: CreateOrderSwaggerDto })
  @ApiResponse({ status: 201, description: 'Order created with inventory reservation and payment intent' })
  checkout(
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: GatewayUser | null,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || (body.idempotency_key as string) || randomUUID();
    // Never trust client-supplied customer_id; unauthenticated callers are strictly guest.
    const safeBody: Record<string, unknown> = { ...(body || {}) };
    delete safeBody.customer_id;
    const customerId = user?.user_id ?? null;
    const actorKind = customerId ? ('customer' as const) : ('guest' as const);

    return this.rmq.order(
      COMMANDS.orderCheckoutCreate,
      {
        ...safeBody,
        customer_id: customerId,
        idempotency_key: key
      },
      { kind: actorKind, subject_id: customerId ? String(customerId) : undefined }
    );
  }

  @Public()
  @Post(['api/v1/orders/guest-checkout', 'orders/guest-checkout'])
  @ApiOperation({ summary: 'Guest checkout without member account' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: CreateOrderSwaggerDto })
  @ApiResponse({ status: 201, description: 'Guest order created' })
  guestCheckout(
    @Body() body: Record<string, unknown>,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || (body.idempotency_key as string) || randomUUID();
    const safeBody: Record<string, unknown> = { ...(body || {}) };
    delete safeBody.customer_id;
    return this.rmq.order(
      COMMANDS.orderCheckoutCreate,
      {
        ...safeBody,
        customer_id: null,
        idempotency_key: key
      },
      { kind: 'guest' }
    );
  }

  @ApiBearerAuth()
  @Get(['api/v1/orders', 'orders'])
  @ApiOperation({ summary: 'List orders for authenticated customer' })
  @ApiQuery({ name: 'page', required: false, example: '1' })
  @ApiQuery({ name: 'limit', required: false, example: '20' })
  @ApiResponse({ status: 200, description: 'Paginated order history for authenticated member' })
  listOrders(
    @CurrentUser() user: GatewayUser,
    @Query('page') page?: string,
    @Query('limit') limit?: string
  ) {
    return this.rmq.order(
      COMMANDS.orderList,
      {
        page: page ? Number(page) : 1,
        limit: limit ? Number(limit) : 20
      },
      { kind: 'customer', subject_id: String(user.user_id) }
    );
  }

  @Public()
  @RateLimit({ limit: 30, ttlSeconds: 60 })
  @Post(['api/v1/orders/lookup', 'orders/lookup'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Public unified order lookup by order_code and email_or_phone' })
  @ApiBody({ type: GuestOrderLookupSwaggerDto })
  @ApiResponse({ status: 200, description: 'Matched order details and timeline' })
  @ApiResponse({ status: 404, description: 'Order not found or contact does not match' })
  lookupOrder(
    @Body()
    body: {
      order_code?: string;
      order_id?: number | string;
      checkout_ref?: string;
      access_code?: string;
      email_or_phone?: string;
      email?: string;
      phone?: string;
    }
  ) {
    return this.rmq.order(
      COMMANDS.orderLookup,
      { ...body },
      { kind: 'guest' }
    );
  }

  @Public()
  @RateLimit({ limit: 15, ttlSeconds: 60 })
  @Post(['api/v1/orders/:id/guest-cancel', 'orders/:id/guest-cancel'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Public guest order cancellation verified by checkout_ref and email_or_phone' })
  @ApiParam({ name: 'id', example: '101', description: 'Order ID or code' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: GuestCancelOrderSwaggerDto })
  @ApiResponse({ status: 200, description: 'Guest order cancelled and inventory released' })
  guestCancelOrder(
    @Param('id') id: string,
    @Body()
    body: {
      reason?: string;
      checkout_ref?: string;
      access_code?: string;
      guest_access_code?: string;
      email_or_phone?: string;
      email?: string;
      phone?: string;
    },
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || randomUUID();
    return this.rmq.order(
      COMMANDS.orderGuestCancel,
      {
        order_id: id,
        checkout_ref: body?.checkout_ref ?? body?.access_code ?? body?.guest_access_code,
        email_or_phone: body?.email_or_phone ?? body?.email ?? body?.phone,
        reason: body?.reason || 'Customer cancellation via Order Lookup',
        idempotency_key: key
      },
      { kind: 'guest' }
    );
  }

  @ApiBearerAuth()
  @Get(['api/v1/orders/:id', 'orders/:id'])
  @ApiOperation({ summary: 'Get order detail by order id' })
  @ApiParam({ name: 'id', example: '101', description: 'Numeric order ID' })
  @ApiResponse({ status: 200, description: 'Full order details, items and status history' })
  getOrder(
    @Param('id') id: string,
    @CurrentUser() user: GatewayUser
  ) {
    return this.rmq.order(
      COMMANDS.orderGet,
      { order_id: Number(id) },
      { kind: user.roles?.includes('ADMIN') ? 'admin' : 'customer', subject_id: String(user.user_id) }
    );
  }

  @ApiBearerAuth()
  @Post(['api/v1/orders/:id/cancel', 'orders/:id/cancel'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancel pending order and refund payment if captured' })
  @ApiParam({ name: 'id', example: '101', description: 'Order ID to cancel' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: CancelOrderSwaggerDto })
  @ApiResponse({ status: 200, description: 'Order cancelled and inventory released' })
  cancelOrder(
    @Param('id') id: string,
    @Body() body: { reason?: string },
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || randomUUID();
    return this.rmq.order(
      COMMANDS.orderCancel,
      {
        order_id: Number(id),
        reason: body?.reason || 'Customer cancellation',
        idempotency_key: key
      },
      { kind: 'customer', subject_id: String(user.user_id) }
    );
  }

  @Public()
  @ApiBearerAuth()
  @RateLimit({ limit: 15, ttlSeconds: 60 })
  @Post(['api/v1/orders/paymentIntent', 'orders/paymentIntent'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Create PaymentIntent for an existing order using authoritative quote' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: CreatePaymentIntentSwaggerDto })
  @ApiResponse({ status: 200, description: 'Stripe PaymentIntent client_secret created using server-side authoritative payable amount' })
  async paymentIntent(
    @Body() body: { order_id?: number; checkout_ref?: string },
    @CurrentUser() user: GatewayUser | null,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const orderId = Number(body?.order_id ?? 0);
    if (!Number.isSafeInteger(orderId) || orderId <= 0) {
      throw new BadRequestException('Valid order_id is required to create a PaymentIntent');
    }

    // Fetch authoritative payable amount and ownership from order-service; never trust client amount.
    const quote = await this.rmq.order<{
      order_id: number;
      checkout_ref: string;
      customer_id: number | null;
      currency: string;
      payable_minor: number;
      status: string;
    }>(
      COMMANDS.orderPaymentQuoteGet,
      { order_id: orderId },
      { kind: 'system' }
    );

    if (quote.customer_id !== null) {
      const isOwner = user?.user_id === quote.customer_id;
      const isAdmin = user?.roles?.includes('ADMIN') ?? false;
      if (!isOwner && !isAdmin) {
        throw new ForbiddenException('You are not authorized to initiate payment for this order');
      }
    } else {
      const isAdmin = user?.roles?.includes('ADMIN') ?? false;
      const providedRef = String(body?.checkout_ref ?? '').trim().toLowerCase();
      const expectedRef = String(quote.checkout_ref ?? '').trim().toLowerCase();
      if (!isAdmin && (!providedRef || !expectedRef || providedRef !== expectedRef)) {
        throw new ForbiddenException('Missing or invalid checkout_ref for guest payment initialization');
      }
    }

    const key = idempotencyKey || `pi-order-${quote.order_id}`;
    return this.rmq.payment(
      COMMANDS.paymentIntentCreate,
      {
        order_id: quote.order_id,
        checkout_ref: quote.checkout_ref,
        customer_id: quote.customer_id,
        amount_minor: quote.payable_minor,
        currency: quote.currency || 'VND',
        payment_method: 'CARD',
        idempotency_key: key
      },
      { kind: 'system' }
    );
  }

  // --- Post-Delivery Return / RMA Endpoints ---

  @Public()
  @RateLimit({ limit: 30, ttlSeconds: 60 })
  @Post(['api/v1/orders/:id/verify-payment', 'orders/:id/verify-payment'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Server-side Stripe PaymentIntent verification & outbox reconciliation' })
  @ApiParam({ name: 'id', example: '101', description: 'Order ID' })
  @ApiResponse({ status: 200, description: 'PaymentIntent reconciled with Stripe API' })
  verifyOrderPayment(@Param('id') id: string) {
    const orderId = Number(id);
    if (!Number.isSafeInteger(orderId) || orderId <= 0) {
      throw new BadRequestException('Valid order_id is required');
    }
    return this.rmq.payment(
      COMMANDS.paymentIntentCancelOrStatus,
      { order_id: orderId, action: 'SYNC' },
      { kind: 'system' }
    );
  }

  @ApiBearerAuth()
  @Post(['api/v1/orders/:id/returns', 'orders/:id/returns'])
  @ApiOperation({ summary: 'Customer create post-delivery return / RMA request for a DELIVERED order' })
  @ApiParam({ name: 'id', example: '101', description: 'DELIVERED order ID' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: CreateReturnRmaSwaggerDto })
  @ApiResponse({ status: 201, description: 'Member RMA return request created' })
  createReturnRequest(
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const isAdmin = user?.roles?.includes('ADMIN') ?? false;
    const key = idempotencyKey || (typeof body?.idempotency_key === 'string' ? body.idempotency_key : randomUUID());
    return this.rmq.order(
      COMMANDS.orderReturnCreate,
      {
        ...(body || {}),
        order_id: Number(id),
        idempotency_key: key
      },
      { kind: isAdmin ? 'admin' : 'customer', subject_id: String(user.user_id) }
    );
  }

  @Public()
  @RateLimit({ limit: 10, ttlSeconds: 60 })
  @Post(['api/v1/orders/:id/guest-returns', 'orders/:id/guest-returns'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Public Guest & Cross-Device return / RMA request verified by email_or_phone' })
  @ApiParam({ name: 'id', example: '101', description: 'DELIVERED guest order ID' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: GuestCreateReturnRmaSwaggerDto })
  @ApiResponse({ status: 200, description: 'Guest RMA return request created (BANK_TRANSFER enforced)' })
  guestCreateReturnRequest(
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || (typeof body?.idempotency_key === 'string' ? body.idempotency_key : randomUUID());
    return this.rmq.order(
      COMMANDS.orderGuestReturnCreate,
      {
        ...(body || {}),
        order_id: id,
        idempotency_key: key
      },
      { kind: 'guest' }
    );
  }

  @ApiBearerAuth()
  @Get(['api/v1/orders/:id/returns', 'orders/:id/returns'])
  @ApiOperation({ summary: 'List return / RMA requests and items for an order' })
  @ApiParam({ name: 'id', example: '101', description: 'Order ID' })
  @ApiResponse({ status: 200, description: 'List of RMA return requests for the order' })
  listOrderReturns(
    @Param('id') id: string,
    @CurrentUser() user: GatewayUser
  ) {
    const isAdmin = user?.roles?.includes('ADMIN') ?? false;
    return this.rmq.order(
      COMMANDS.orderReturnListByOrder,
      { order_id: Number(id) },
      { kind: isAdmin ? 'admin' : 'customer', subject_id: String(user.user_id) }
    );
  }
}
