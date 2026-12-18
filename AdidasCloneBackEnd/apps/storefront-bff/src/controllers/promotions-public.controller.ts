import {
  Body,
  Controller,
  HttpCode,
  Post
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, type GatewayUser } from '../../../../libs/bff-core/src';
import { COMMANDS } from '../../../../libs/contracts/src';
import { RmqClientService } from '../../../../libs/service-clients/src';
import { ApplyPromotionSwaggerDto } from '../swagger/order-commerce.swagger';

@ApiTags('promotions')
@Controller()
export class PromotionsPublicController {
  constructor(private readonly rmq: RmqClientService) {}

  @Public()
  @ApiBearerAuth()
  @Post(['api/v1/promotions/quote', 'discounts/apply'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Apply coupon code to calculate discount quote' })
  @ApiBody({ type: ApplyPromotionSwaggerDto })
  @ApiResponse({ status: 200, description: 'Calculated coupon discount amount' })
  @ApiResponse({ status: 404, description: 'Coupon not found or expired' })
  quote(
    @Body() body: { code: string; subtotal_minor?: number; subtotal?: number; total?: number; order_amount?: number },
    @CurrentUser() user: GatewayUser | null
  ) {
    const subtotal = Number(body.subtotal_minor ?? body.subtotal ?? body.total ?? body.order_amount ?? 0);
    const customerId = user?.user_id ? Number(user.user_id) : 1;
    const actor = user?.user_id
      ? { kind: 'customer' as const, subject_id: String(user.user_id) }
      : { kind: 'system' as const };
    return this.rmq.promotion(
      COMMANDS.promotionCouponQuote,
      {
        code: body.code,
        subtotal_minor: subtotal,
        customer_id: customerId,
        currency: 'VND'
      },
      actor
    );
  }
}
