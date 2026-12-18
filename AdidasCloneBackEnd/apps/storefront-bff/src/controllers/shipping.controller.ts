import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post
} from '@nestjs/common';
import { ApiBody, ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../../../../libs/bff-core/src';
import { COMMANDS } from '../../../../libs/contracts/src';
import { RmqClientService } from '../../../../libs/service-clients/src';
import { ShippingFeeQuoteSwaggerDto } from '../swagger/order-commerce.swagger';

@ApiTags('shipping')
@Public()
@Controller()
export class ShippingController {
  constructor(private readonly rmq: RmqClientService) {}

  @Get(['api/v1/shipping/provinces', 'shipping/provinces'])
  @ApiOperation({ summary: 'Get list of Vietnam provinces from carrier' })
  @ApiResponse({ status: 200, description: 'List of GHN Vietnam provinces' })
  provinces() {
    return this.rmq.order(
      COMMANDS.orderShippingProvincesGet,
      {},
      { kind: 'guest' }
    );
  }

  @Get(['api/v1/shipping/districts/:provinceId', 'shipping/districts/:provinceId'])
  @ApiOperation({ summary: 'Get list of districts in province' })
  @ApiParam({ name: 'provinceId', example: '202', description: 'GHN Province ID (202 = Ho Chi Minh City)' })
  @ApiResponse({ status: 200, description: 'List of GHN districts for the province' })
  districts(@Param('provinceId') provinceId: string) {
    return this.rmq.order(
      COMMANDS.orderShippingDistrictsGet,
      { province_id: Number(provinceId) },
      { kind: 'guest' }
    );
  }

  @Get(['api/v1/shipping/wards/:districtId', 'shipping/wards/:districtId'])
  @ApiOperation({ summary: 'Get list of wards in district' })
  @ApiParam({ name: 'districtId', example: '1449', description: 'GHN District ID (1449 = District 7)' })
  @ApiResponse({ status: 200, description: 'List of GHN wards for the district' })
  wards(@Param('districtId') districtId: string) {
    return this.rmq.order(
      COMMANDS.orderShippingWardsGet,
      { district_id: Number(districtId) },
      { kind: 'guest' }
    );
  }

  @Post(['api/v1/shipping/fee-quote', 'shipping/fee-quote'])
  @HttpCode(200)
  @ApiOperation({ summary: 'Get shipping fee quote for destination and parcel' })
  @ApiBody({ type: ShippingFeeQuoteSwaggerDto })
  @ApiResponse({ status: 200, description: 'Calculated GHN shipping fee in VND' })
  feeQuote(@Body() body: Record<string, unknown>) {
    return this.rmq.order(
      COMMANDS.orderShippingFeeQuote,
      body,
      { kind: 'guest' }
    );
  }
}
