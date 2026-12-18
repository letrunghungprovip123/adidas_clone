import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AiHistoryItemSwaggerDto {
  @ApiProperty({ enum: ['user', 'assistant'], example: 'user' })
  role!: 'user' | 'assistant';

  @ApiProperty({ example: 'What are the best shoes for Tempo Runs?' })
  text!: string;
}

export class AiCartItemSummarySwaggerDto {
  @ApiProperty({ example: 15 })
  product_id!: number;

  @ApiProperty({ example: 'Nike Air Force 1' })
  name!: string;

  @ApiPropertyOptional({ example: '42' })
  size?: string;

  @ApiProperty({ example: 1 })
  quantity!: number;

  @ApiPropertyOptional({ example: 2990000 })
  price_vnd?: number;
}

export class AiShopperContextSwaggerDto {
  @ApiPropertyOptional({ example: '/detail-product/15', description: 'Current storefront route path' })
  pathname?: string;

  @ApiPropertyOptional({ example: 15, description: 'Product ID if currently viewing a PDP' })
  viewing_product_id?: number;

  @ApiPropertyOptional({ example: 1, description: 'Number of items currently in shopping bag' })
  cart_item_count?: number;

  @ApiPropertyOptional({ example: 2990000, description: 'Current cart subtotal in VND' })
  cart_subtotal_vnd?: number;

  @ApiPropertyOptional({ type: [AiCartItemSummarySwaggerDto] })
  cart_items?: AiCartItemSummarySwaggerDto[];
}

export class AiChatImageSwaggerDto {
  @ApiProperty({
    enum: ['image/jpeg', 'image/png', 'image/webp'],
    example: 'image/jpeg',
    description: 'Strict image MIME type (JPEG, PNG, or WebP)'
  })
  mime_type!: 'image/jpeg' | 'image/png' | 'image/webp';

  @ApiProperty({
    example: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD...',
    description: 'Base64-encoded image bytes (max 1.5 MB decoded; optional data URI prefix accepted)'
  })
  data_base64!: string;
}

export class AiChatSwaggerDto {
  @ApiPropertyOptional({
    example: 'Tìm giúp mình giày chạy bộ nam dưới 3 triệu còn size 42',
    description:
      'User message to NikeAI Shopping Concierge (<= 500 chars; optional/empty only when image is attached)'
  })
  message?: string;

  @ApiPropertyOptional({
    type: AiChatImageSwaggerDto,
    description: 'Optional product image for visual shoe search (JPEG/PNG/WebP, max 1.5 MB decoded)'
  })
  image?: AiChatImageSwaggerDto;

  @ApiPropertyOptional({
    type: [AiHistoryItemSwaggerDto],
    description: 'Optional recent conversation history (up to 10 turns)'
  })
  history?: AiHistoryItemSwaggerDto[];

  @ApiPropertyOptional({
    type: AiShopperContextSwaggerDto,
    description: 'Optional storefront navigation & shopping bag context'
  })
  context?: AiShopperContextSwaggerDto;
}
