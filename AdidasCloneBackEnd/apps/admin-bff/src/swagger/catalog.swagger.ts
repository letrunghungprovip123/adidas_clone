import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateProductSwaggerDto {
  @ApiProperty({ example: 'Nike Air Zoom Pegasus 41', description: 'Product display name' })
  name!: string;

  @ApiProperty({ example: 'nike-air-zoom-pegasus-41', description: 'Unique SEO slug' })
  slug!: string;

  @ApiPropertyOptional({ example: 'Responsive ReactX foam running shoe for everyday miles.' })
  description?: string;

  @ApiProperty({ example: 1, description: 'Category ID' })
  category_id!: number;

  @ApiProperty({ example: 'Nike', description: 'Brand name' })
  brand!: string;

  @ApiPropertyOptional({ example: 'MEN', enum: ['MEN', 'WOMEN', 'UNISEX', 'KIDS'] })
  gender?: string;

  @ApiProperty({ example: '3500000', description: 'Base price in VND minor units' })
  base_price_vnd!: string;

  @ApiPropertyOptional({ example: { color: 'Black/White', material: 'Engineered Mesh' } })
  attributes?: Record<string, unknown>;
}

export class UpdateProductSwaggerDto {
  @ApiPropertyOptional({ example: 'Nike Air Zoom Pegasus 41 SE' })
  name?: string;

  @ApiPropertyOptional({ example: 'Updated lightweight midsole description.' })
  description?: string;

  @ApiPropertyOptional({ example: 1 })
  category_id?: number;

  @ApiPropertyOptional({ example: 'Nike' })
  brand?: string;

  @ApiPropertyOptional({ example: 'MEN', enum: ['MEN', 'WOMEN', 'UNISEX', 'KIDS'] })
  gender?: string;

  @ApiPropertyOptional({ example: '3650000', description: 'If changed, executes audited catalogPriceChange' })
  base_price_vnd?: string;

  @ApiPropertyOptional({ example: 'Seasonal retail price update' })
  reason?: string;

  @ApiPropertyOptional({ example: 1 })
  expected_version?: number;
}

export class UpdateProductPriceSwaggerDto {
  @ApiProperty({ example: '3600000', description: 'New base price in VND minor units' })
  price_vnd!: string;

  @ApiPropertyOptional({ example: 'Flash sale price adjustment' })
  reason?: string;

  @ApiPropertyOptional({ example: 1 })
  expected_version?: number;
}

export class UploadProductImageSwaggerDto {
  @ApiProperty({ type: 'string', format: 'binary', required: false, description: 'Image file (JPEG, PNG, WebP, max 5MB)' })
  file?: unknown;

  @ApiProperty({ example: '1', description: 'Target product ID' })
  product_id!: string;

  @ApiPropertyOptional({ example: 'Side angle studio shot' })
  alt_text?: string;

  @ApiPropertyOptional({ example: 'https://static.nike.com/a/images/sample.png', description: 'Direct image URL if not uploading a file' })
  image_url?: string;
}

export class CreateVariantSwaggerDto {
  @ApiProperty({ example: 1, description: 'Parent product ID' })
  product_id!: number;

  @ApiProperty({ example: 'NK-PEG41-BLK-42', description: 'Unique SKU code' })
  sku!: string;

  @ApiProperty({ example: '42', description: 'EU shoe size' })
  size!: string;

  @ApiProperty({ example: 'Black', description: 'Colorway name' })
  color!: string;
}

export class UpdateVariantSwaggerDto {
  @ApiPropertyOptional({ example: '42.5' })
  size?: string;

  @ApiPropertyOptional({ example: 'Black/Volt' })
  color?: string;

  @ApiPropertyOptional({ example: 'NK-PEG41-BLKV-425' })
  sku?: string;
}

export class VariantStatusSwaggerDto {
  @ApiProperty({ example: 'ACTIVE', enum: ['ACTIVE', 'DISABLED'] })
  status!: 'ACTIVE' | 'DISABLED';
}

export class CreateCategorySwaggerDto {
  @ApiProperty({ example: 'Trail Running', description: 'Category display name' })
  name!: string;

  @ApiProperty({ example: 'trail-running', description: 'Unique URL slug' })
  slug!: string;

  @ApiPropertyOptional({ example: 'Rugged grip footwear for off-road running' })
  description?: string;
}

export class UpdateCategorySwaggerDto {
  @ApiPropertyOptional({ example: 'Trail & Outdoor Running' })
  name?: string;

  @ApiPropertyOptional({ example: 'trail-outdoor-running' })
  slug?: string;

  @ApiPropertyOptional({ example: 'Updated category description' })
  description?: string;
}

export class CategoryStatusSwaggerDto {
  @ApiProperty({ example: 'ACTIVE', enum: ['ACTIVE', 'INACTIVE'] })
  status!: 'ACTIVE' | 'INACTIVE';
}

export class ModerateReviewSwaggerDto {
  @ApiProperty({ example: true, description: 'true to publish/show review, false to hide' })
  show!: boolean;
}
