import { Body, Controller, Delete, Get, Headers, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiHeader, ApiOperation, ApiParam, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import { COMMANDS } from '../../../../libs/contracts/src';
import { CurrentUser, Roles, type GatewayUser } from '../../../../libs/bff-core/src';
import { RmqClientService } from '../../../../libs/service-clients/src';
import { CreatePromotionSwaggerDto, UpdatePromotionSwaggerDto } from '../swagger/promotions.swagger';

@ApiTags('admin-promotions')
@Roles('ADMIN')
@ApiBearerAuth()
@Controller()
export class AdminPromotionsController {
  constructor(private readonly rmq: RmqClientService) {}

  @Get(['api/v1/admin/promotions', 'discounts'])
  @ApiOperation({ summary: 'Admin list all coupons' })
  @ApiQuery({ name: 'page', required: false, example: '1' })
  @ApiQuery({ name: 'limit', required: false, example: '20' })
  @ApiResponse({ status: 200, description: 'Paginated list of promotion coupons' })
  listCoupons(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @CurrentUser() user?: GatewayUser
  ) {
    return this.rmq.promotion(
      COMMANDS.promotionCouponList,
      {
        page: page ? Number(page) : 1,
        limit: limit ? Number(limit) : 20
      },
      { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
    );
  }

  @Post(['api/v1/admin/promotions', 'discounts'])
  @ApiOperation({ summary: 'Admin create coupon' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: CreatePromotionSwaggerDto })
  @ApiResponse({ status: 201, description: 'Promotion coupon created' })
  createCoupon(
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || randomUUID();
    const allowedCreateFields = [
      'code',
      'description',
      'discount_type',
      'percent_bps',
      'fixed_amount_minor',
      'max_discount_minor',
      'min_order_minor',
      'usage_limit',
      'per_customer_limit',
      'starts_at',
      'ends_at',
      'status'
    ];
    const cleanData: Record<string, unknown> = {};
    for (const k of allowedCreateFields) {
      if (body[k] !== undefined) {
        cleanData[k] = body[k];
      }
    }
    if (cleanData.status === undefined && body.is_active !== undefined) {
      cleanData.status = body.is_active ? 'ACTIVE' : 'INACTIVE';
    }
    if (cleanData.discount_type === 'PERCENT') {
      delete cleanData.fixed_amount_minor;
    } else if (cleanData.discount_type === 'FIXED') {
      delete cleanData.percent_bps;
      delete cleanData.max_discount_minor;
    }
    return this.rmq.promotion(
      COMMANDS.promotionCouponCreate,
      {
        data: cleanData,
        idempotency_key: key
      },
      { kind: 'admin', subject_id: String(user.user_id) }
    );
  }

  @Patch(['api/v1/admin/promotions/:id', 'discounts/:id'])
  @ApiOperation({ summary: 'Admin update coupon' })
  @ApiParam({ name: 'id', example: '1', description: 'Coupon ID' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: UpdatePromotionSwaggerDto })
  @ApiResponse({ status: 200, description: 'Coupon updated' })
  async updateCoupon(
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || randomUUID();
    const actor = { kind: 'admin' as const, subject_id: String(user.user_id) };
    const couponId = Number(id);

    const allowedUpdateFields = [
      'description',
      'percent_bps',
      'fixed_amount_minor',
      'max_discount_minor',
      'min_order_minor',
      'usage_limit',
      'per_customer_limit',
      'starts_at',
      'ends_at'
    ];
    const cleanPatch: Record<string, unknown> = {};
    for (const k of allowedUpdateFields) {
      if (body[k] !== undefined) {
        cleanPatch[k] = body[k];
      }
    }

    const nextStatus =
      body.status === 'ACTIVE' || body.status === 'INACTIVE'
        ? (body.status as string)
        : body.is_active !== undefined
        ? body.is_active
          ? 'ACTIVE'
          : 'INACTIVE'
        : undefined;

    if (Object.keys(cleanPatch).length === 0 && nextStatus) {
      return this.rmq.promotion(
        COMMANDS.promotionCouponStatus,
        {
          id: couponId,
          status: nextStatus,
          idempotency_key: key
        },
        actor
      );
    }

    let expectedVersion = body.expected_version ? Number(body.expected_version) : 0;
    if (!expectedVersion) {
      const current = await this.rmq
        .promotion<{ version?: number }>(COMMANDS.promotionCouponGet, { id: couponId }, actor)
        .catch(() => null);
      expectedVersion = Number(current?.version ?? 1);
    }

    const updated = await this.rmq.promotion(
      COMMANDS.promotionCouponUpdate,
      {
        id: couponId,
        data: cleanPatch,
        patch: cleanPatch,
        expected_version: expectedVersion,
        idempotency_key: key
      },
      actor
    );

    if (nextStatus) {
      return this.rmq.promotion(
        COMMANDS.promotionCouponStatus,
        {
          id: couponId,
          status: nextStatus,
          idempotency_key: `${key}-status`
        },
        actor
      );
    }

    return updated;
  }

  @Delete(['api/v1/admin/promotions/:id', 'discounts/:id'])
  @ApiOperation({ summary: 'Admin disable/delete coupon' })
  @ApiParam({ name: 'id', example: '1', description: 'Coupon ID to deactivate' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiResponse({ status: 200, description: 'Coupon set to INACTIVE' })
  deleteCoupon(
    @Param('id') id: string,
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || randomUUID();
    return this.rmq.promotion(
      COMMANDS.promotionCouponStatus,
      {
        id: Number(id),
        status: 'INACTIVE',
        idempotency_key: key
      },
      { kind: 'admin', subject_id: String(user.user_id) }
    );
  }
}
