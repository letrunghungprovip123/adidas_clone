import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreatePromotionSwaggerDto {
  @ApiProperty({ example: 'NIKE2026', description: 'Unique uppercase coupon code' })
  code!: string;

  @ApiPropertyOptional({ example: '10% off member exclusive promo' })
  description?: string;

  @ApiProperty({ example: 'PERCENT', enum: ['PERCENT', 'FIXED'] })
  discount_type!: 'PERCENT' | 'FIXED';

  @ApiPropertyOptional({ example: 1000, description: 'Basis points for PERCENT (1000 = 10%)' })
  percent_bps?: number;

  @ApiPropertyOptional({ example: 200000, description: 'Fixed discount in VND minor units for FIXED type' })
  fixed_amount_minor?: number;

  @ApiPropertyOptional({ example: 500000, description: 'Maximum discount cap in VND minor units' })
  max_discount_minor?: number;

  @ApiPropertyOptional({ example: 1000000, description: 'Minimum order subtotal in VND minor units' })
  min_order_minor?: number;

  @ApiPropertyOptional({ example: 500, description: 'Global redemption cap' })
  usage_limit?: number;

  @ApiPropertyOptional({ example: 1, description: 'Per-customer redemption cap' })
  per_customer_limit?: number;

  @ApiPropertyOptional({ example: '2026-01-01T00:00:00.000Z' })
  starts_at?: string;

  @ApiPropertyOptional({ example: '2026-12-31T23:59:59.000Z' })
  ends_at?: string;

  @ApiPropertyOptional({ example: 'ACTIVE', enum: ['ACTIVE', 'INACTIVE'] })
  status?: 'ACTIVE' | 'INACTIVE';
}

export class UpdatePromotionSwaggerDto {
  @ApiPropertyOptional({ example: 'Updated campaign description' })
  description?: string;

  @ApiPropertyOptional({ example: 1500, description: 'Basis points (1500 = 15%)' })
  percent_bps?: number;

  @ApiPropertyOptional({ example: 300000 })
  fixed_amount_minor?: number;

  @ApiPropertyOptional({ example: 600000 })
  max_discount_minor?: number;

  @ApiPropertyOptional({ example: 1000000 })
  min_order_minor?: number;

  @ApiPropertyOptional({ example: 1000 })
  usage_limit?: number;

  @ApiPropertyOptional({ example: 'ACTIVE', enum: ['ACTIVE', 'INACTIVE'] })
  status?: 'ACTIVE' | 'INACTIVE';

  @ApiPropertyOptional({ example: 1 })
  expected_version?: number;
}
