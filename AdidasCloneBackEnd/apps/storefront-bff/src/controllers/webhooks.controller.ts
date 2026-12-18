import {
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
  Req
} from '@nestjs/common';
import { ApiBody, ApiHeader, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { Public } from '../../../../libs/bff-core/src';
import { COMMANDS } from '../../../../libs/contracts/src';
import { RmqClientService } from '../../../../libs/service-clients/src';
import { GhnWebhookSwaggerDto, StripeWebhookSwaggerDto } from '../swagger/order-commerce.swagger';

@ApiTags('webhooks')
@Public()
@Controller()
export class WebhooksController {
  constructor(private readonly rmq: RmqClientService) {}

  @Post(['api/v1/webhooks/stripe', 'webhooks/stripe'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Signed Stripe webhook receiver' })
  @ApiHeader({ name: 'stripe-signature', required: false, description: 'HMAC-SHA256 Stripe-Signature header (t=...,v1=...)' })
  @ApiBody({ type: StripeWebhookSwaggerDto })
  @ApiResponse({ status: 200, description: 'Webhook accepted and verified (idempotent)' })
  async stripeWebhook(
    @Headers('stripe-signature') signature: string,
    @Body() body: unknown,
    @Req() req: Request & { rawBody?: Buffer }
  ) {
    let rawBodyStr = '';
    if (req.rawBody && Buffer.isBuffer(req.rawBody)) {
      rawBodyStr = req.rawBody.toString('utf8');
    } else if (typeof body === 'string') {
      rawBodyStr = body;
    } else {
      rawBodyStr = JSON.stringify(body);
    }

    return this.rmq.payment(
      COMMANDS.paymentWebhookAccept,
      {
        raw_body: rawBodyStr,
        signature: signature || ''
      },
      { kind: 'system' }
    );
  }

  @Post(['api/v1/webhooks/ghn', 'webhooks/ghn', 'shipping/webhook'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Signed GHN carrier shipping webhook receiver' })
  @ApiHeader({ name: 'token', required: false, description: 'Optional GHN webhook verification secret' })
  @ApiHeader({ name: 'x-token', required: false, description: 'Optional GHN webhook verification secret alias' })
  @ApiHeader({ name: 'Token', required: false, description: 'Optional GHN webhook verification secret alias' })
  @ApiBody({ type: GhnWebhookSwaggerDto })
  @ApiResponse({ status: 200, description: 'GHN status event processed' })
  async ghnWebhook(
    @Headers('token') tokenHeader: string | undefined,
    @Headers('x-token') xTokenHeader: string | undefined,
    @Headers('Token') tokenCapitalHeader: string | undefined,
    @Body() body: Record<string, unknown>
  ) {
    const secret = tokenHeader || xTokenHeader || tokenCapitalHeader || '';
    return this.rmq.order(
      COMMANDS.orderShippingWebhookAccept,
      {
        secret,
        body
      },
      { kind: 'system' }
    );
  }
}
