import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class OrderLineItemSwaggerDto {
  @ApiProperty({ example: 1, description: 'Catalog variant ID' })
  variant_id!: number;

  @ApiProperty({ example: 1, minimum: 1, description: 'Quantity to purchase' })
  quantity!: number;
}

export class ShippingAddressSwaggerDto {
  @ApiProperty({ example: 'Nguyen Van Hung' })
  receiver_name!: string;

  @ApiProperty({ example: '0909123456' })
  phone!: string;

  @ApiProperty({ example: '19 Nguyen Huu Tho, Tan Phong' })
  address_line!: string;

  @ApiProperty({ example: 'Ho Chi Minh City' })
  city!: string;

  @ApiProperty({ example: 'District 7' })
  district!: string;

  @ApiPropertyOptional({ example: 1449, description: 'GHN District ID (1449 = District 7, HCMC)' })
  to_district_id?: number;

  @ApiPropertyOptional({ example: '20709', description: 'GHN Ward Code' })
  to_ward_code?: string;
}

export class OrderQuoteSwaggerDto {
  @ApiProperty({ type: [OrderLineItemSwaggerDto], example: [{ variant_id: 1, quantity: 1 }] })
  items!: OrderLineItemSwaggerDto[];

  @ApiProperty({ type: ShippingAddressSwaggerDto })
  shipping_address!: ShippingAddressSwaggerDto;

  @ApiPropertyOptional({ example: '', description: 'Optional promotion coupon code' })
  coupon_code?: string;

  @ApiPropertyOptional({ example: 0, description: 'Optional loyalty points to redeem (authenticated members only)' })
  points_to_use?: number;
}

export class CreateOrderSwaggerDto {
  @ApiProperty({ type: [OrderLineItemSwaggerDto], example: [{ variant_id: 1, quantity: 1 }] })
  items!: OrderLineItemSwaggerDto[];

  @ApiProperty({ example: 'COD', enum: ['COD', 'CARD'], description: 'Payment method (COD or Stripe CARD)' })
  payment_method!: 'COD' | 'CARD';

  @ApiProperty({ example: 'buyer@nike.local', description: 'Order confirmation contact email' })
  contact_email!: string;

  @ApiProperty({ type: ShippingAddressSwaggerDto })
  shipping_address!: ShippingAddressSwaggerDto;

  @ApiPropertyOptional({ example: '', description: 'Optional coupon code' })
  coupon_code?: string;

  @ApiPropertyOptional({ example: 0, description: 'Optional loyalty points to redeem (authenticated members only)' })
  points_to_use?: number;

  @ApiPropertyOptional({ example: 'Leave package at reception desk' })
  notes?: string;
}

export class GuestOrderLookupSwaggerDto {
  @ApiProperty({ example: 'NK-8F3A-9C2D-4B1E', description: 'Order code (e.g. AD-101) or unguessable Guest Security Code (NK-XXXX-XXXX-XXXX)' })
  order_code!: string;

  @ApiPropertyOptional({ example: 'NK-8F3A-9C2D-4B1E', description: 'Optional Guest Security Code (checkout_ref) to unlock full PII & guest actions' })
  checkout_ref?: string;

  @ApiProperty({ example: 'buyer@nike.local', description: 'Contact email or phone used at checkout' })
  email_or_phone!: string;
}

export class CancelOrderSwaggerDto {
  @ApiPropertyOptional({ example: 'Changed mind on shoe size', description: 'Cancellation reason' })
  reason?: string;
}

export class GuestCancelOrderSwaggerDto {
  @ApiProperty({ example: 'NK-8F3A-9C2D-4B1E', description: 'Unguessable Guest Security Code (checkout_ref) issued at checkout' })
  checkout_ref!: string;

  @ApiProperty({ example: 'buyer@nike.local', description: 'Contact email or phone used at checkout' })
  email_or_phone!: string;

  @ApiPropertyOptional({ example: 'Ordered wrong size', description: 'Cancellation reason' })
  reason?: string;
}

export class CreatePaymentIntentSwaggerDto {
  @ApiProperty({ example: 101, description: 'Existing order ID (amount is always fetched authoritatively from order-service)' })
  order_id!: number;

  @ApiPropertyOptional({ example: 'NK-8F3A-9C2D-4B1E', description: 'Required for Guest orders to prove ownership of the pending checkout' })
  checkout_ref?: string;
}

export class ReturnItemSwaggerDto {
  @ApiProperty({ example: 1, description: 'Order item ID to return' })
  order_item_id!: number;

  @ApiProperty({ example: 1, minimum: 1, description: 'Quantity to return' })
  quantity!: number;
}

export class CreateReturnRmaSwaggerDto {
  @ApiProperty({ type: [ReturnItemSwaggerDto], example: [{ order_item_id: 1, quantity: 1 }] })
  items!: ReturnItemSwaggerDto[];

  @ApiProperty({ example: 'SIZE_MISMATCH', enum: ['SIZE_MISMATCH', 'DEFECTIVE', 'WRONG_ITEM', 'CHANGED_MIND', 'OTHER'] })
  reason_code!: string;

  @ApiPropertyOptional({ example: 'Shoe runs half a size small, unworn with original box.' })
  reason_detail?: string;

  @ApiProperty({ example: 'LOYALTY_CREDIT', enum: ['LOYALTY_CREDIT', 'BANK_TRANSFER', 'ORIGINAL_PAYMENT'], description: 'Members can select instant LOYALTY_CREDIT; Guests are enforced to BANK_TRANSFER' })
  refund_method!: string;

  @ApiPropertyOptional({
    example: { bank_name: 'Vietcombank', account_number: '0123456789', account_holder: 'NGUYEN VAN HUNG' },
    description: 'Required when refund_method is BANK_TRANSFER'
  })
  bank_info?: Record<string, unknown>;
}

export class GuestCreateReturnRmaSwaggerDto extends CreateReturnRmaSwaggerDto {
  @ApiProperty({ example: 'NK-8F3A-9C2D-4B1E', description: 'Unguessable Guest Security Code (checkout_ref) issued at checkout' })
  checkout_ref!: string;

  @ApiProperty({ example: 'guest@nike.local', description: 'Contact email or phone matching the guest order' })
  email_or_phone!: string;
}

export class ApplyPromotionSwaggerDto {
  @ApiProperty({ example: 'NIKE10', description: 'Coupon code to evaluate' })
  code!: string;

  @ApiProperty({ example: 3500000, description: 'Order subtotal in VND minor units' })
  subtotal_minor!: number;
}

export class ShippingDestinationSwaggerDto {
  @ApiProperty({ example: 1442, description: 'GHN Destination District ID (1442 = District 1, HCMC)' })
  district_id!: number;

  @ApiProperty({ example: '20101', description: 'GHN Destination Ward Code' })
  ward_code!: string;
}

export class ShippingItemQuantitySwaggerDto {
  @ApiProperty({ example: 1, minimum: 1 })
  quantity!: number;
}

export class ShippingFeeQuoteSwaggerDto {
  @ApiProperty({ type: [ShippingItemQuantitySwaggerDto], example: [{ quantity: 1 }] })
  items!: ShippingItemQuantitySwaggerDto[];

  @ApiProperty({ type: ShippingDestinationSwaggerDto })
  destination!: ShippingDestinationSwaggerDto;

  @ApiProperty({ example: 500000, description: 'Order subtotal in VND minor units (orders >= 1,000,000 VND get free shipping)' })
  subtotal_vnd!: number;

  @ApiPropertyOptional({ example: 500000, description: 'Optional COD amount in VND' })
  cod_amount_vnd?: number;
}

export class StripeWebhookSwaggerDto {
  @ApiProperty({ example: 'evt_3Qdemo1234567890' })
  id!: string;

  @ApiProperty({ example: 'payment_intent.succeeded' })
  type!: string;

  @ApiProperty({ example: { object: { id: 'pi_3Qdemo123', amount: 3500000, currency: 'vnd', status: 'succeeded' } } })
  data!: Record<string, unknown>;
}

export class GhnWebhookSwaggerDto {
  @ApiProperty({ example: 'GHN000101', description: 'GHN tracking code' })
  OrderCode!: string;

  @ApiProperty({ example: 'delivered', enum: ['picking', 'picked', 'delivering', 'delivered', 'cancel', 'return'] })
  Status!: string;

  @ApiPropertyOptional({ example: 'Package delivered to recipient' })
  Description?: string;
}
