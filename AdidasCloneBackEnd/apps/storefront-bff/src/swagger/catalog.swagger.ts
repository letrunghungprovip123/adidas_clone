import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateReviewSwaggerDto {
  @ApiProperty({ example: 1, description: 'Product ID being reviewed' })
  product_id!: number;

  @ApiProperty({ example: 5, minimum: 1, maximum: 5, description: 'Star rating (1–5)' })
  rating!: number;

  @ApiPropertyOptional({ example: 'Very lightweight running shoe, true to size!', description: 'Review comment text' })
  comment?: string;

  @ApiPropertyOptional({ example: true, description: 'Verified purchase indicator' })
  verified_purchase?: boolean;
}

export class AiSuggestSwaggerDto {
  @ApiProperty({ example: 1, description: 'Target product ID for Gemini AI product advisory' })
  product_id!: number;
}
