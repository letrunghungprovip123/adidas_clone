import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AdminUpdateOrderStatusSwaggerDto {
  @ApiProperty({ example: 'PACKED', enum: ['CONFIRMED', 'PACKED', 'SHIPPED', 'DELIVERED', 'CANCELLED'], description: 'Target order fulfillment status' })
  status!: string;

  @ApiPropertyOptional({ example: 'Packed at HCMC Warehouse #1', description: 'Fulfillment audit note' })
  notes?: string;

  @ApiPropertyOptional({ example: 'GHN000105', description: 'Optional carrier tracking number' })
  tracking_number?: string;

  @ApiPropertyOptional({ example: 'GHN', description: 'Carrier code' })
  carrier?: string;
}

export class AdminCreateUserSwaggerDto {
  @ApiProperty({ example: 'new.member@nike.local', description: 'Valid email address' })
  email!: string;

  @ApiProperty({ example: 'MemberStrongPass!2026', minLength: 12, description: 'Password (12–128 characters)' })
  password!: string;

  @ApiPropertyOptional({ example: 'Tran Minh Khoa', description: 'Customer display name' })
  name?: string;

  @ApiPropertyOptional({ example: '0909555666', description: 'Phone number' })
  phone?: string;
}

export class AdminAdjustInventorySwaggerDto {
  @ApiProperty({ example: 25, description: 'Non-zero integer stock delta (positive to restock, negative to deduct)' })
  delta!: number;

  @ApiPropertyOptional({ example: 'Restock shipment #PO-2026-11', description: 'Audit reason for stock movement ledger' })
  reason?: string;
}

export class AdminAdjustLoyaltySwaggerDto {
  @ApiProperty({ example: 500, description: 'Non-zero integer points delta (within ±100,000 points)' })
  delta_points!: number;

  @ApiProperty({ example: 'CSKH goodwill bonus for delayed delivery', minLength: 5, maxLength: 220, description: 'Mandatory audit reason (5–220 characters)' })
  reason!: string;
}

export class AdminReviewReturnSwaggerDto {
  @ApiProperty({ example: 'APPROVED', enum: ['APPROVED', 'REJECTED'], description: 'Decision on RMA return request' })
  action!: 'APPROVED' | 'REJECTED';

  @ApiPropertyOptional({ example: 'Approved for return. Please ship unworn pair within 7 days.', description: 'Mandatory CSKH note when rejecting' })
  admin_note?: string;
}

export class AdminReceiveReturnSwaggerDto {
  @ApiPropertyOptional({ example: 'Inspected at HCMC warehouse: original box intact, unworn.', description: 'Warehouse QC inspection note' })
  admin_note?: string;
}

export class AdminSettleReturnSwaggerDto {
  @ApiPropertyOptional({ example: 'Executed 4-service RMA refund, restock & loyalty settlement.', description: 'Settlement audit note' })
  admin_note?: string;
}
