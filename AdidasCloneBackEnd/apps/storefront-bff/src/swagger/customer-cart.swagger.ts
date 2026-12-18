import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class UpdateCustomerProfileSwaggerDto {
  @ApiPropertyOptional({ example: 'Nguyen Van Hung', description: 'Customer display name' })
  display_name?: string;

  @ApiPropertyOptional({ example: '0909123456', description: 'Vietnamese phone number' })
  phone?: string;

  @ApiPropertyOptional({ example: 'https://res.cloudinary.com/demo/image/upload/avatar.jpg', description: 'Avatar image URL' })
  avatar_url?: string;

  @ApiPropertyOptional({ example: 1, description: 'Optimistic lock version (auto-fetched if omitted)' })
  expected_version?: number;
}

export class CreateAddressSwaggerDto {
  @ApiProperty({ example: 'Nguyen Van Hung', description: 'Recipient full name' })
  receiver_name!: string;

  @ApiProperty({ example: '0909123456', description: 'Recipient phone number' })
  phone!: string;

  @ApiProperty({ example: '19 Nguyen Huu Tho, Tan Phong', description: 'Street address line' })
  address_line!: string;

  @ApiProperty({ example: 'District 7', description: 'District name' })
  district!: string;

  @ApiProperty({ example: 'Ho Chi Minh City', description: 'City / Province name' })
  city!: string;

  @ApiPropertyOptional({ example: true, description: 'Set as default shipping address' })
  is_default?: boolean;
}

export class UpdateAddressSwaggerDto {
  @ApiPropertyOptional({ example: 'Nguyen Van Hung', description: 'Recipient full name' })
  receiver_name?: string;

  @ApiPropertyOptional({ example: '0909888777', description: 'Recipient phone number' })
  phone?: string;

  @ApiPropertyOptional({ example: '123 Le Loi, Ben Nghe', description: 'Street address line' })
  address_line?: string;

  @ApiPropertyOptional({ example: 'District 1', description: 'District name' })
  district?: string;

  @ApiPropertyOptional({ example: 'Ho Chi Minh City', description: 'City / Province name' })
  city?: string;

  @ApiPropertyOptional({ example: 1, description: 'Optimistic lock version' })
  expected_version?: number;
}

export class AddWishlistSwaggerDto {
  @ApiProperty({ example: 1, description: 'Catalog product ID to add to favorites' })
  product_id!: number;
}

export class AddCartItemSwaggerDto {
  @ApiProperty({ example: 1, description: 'Catalog variant ID (size/color SKU)' })
  variant_id!: number;

  @ApiPropertyOptional({ example: 1, default: 1, minimum: 1, description: 'Quantity to add' })
  quantity?: number;
}

export class UpdateCartItemSwaggerDto {
  @ApiProperty({ example: 2, minimum: 1, description: 'New item quantity' })
  quantity!: number;

  @ApiPropertyOptional({ example: 1, description: 'Optional variant ID override' })
  variant_id?: number;
}

export class MergeCartItemSwaggerDto {
  @ApiProperty({ example: 1 })
  variant_id!: number;

  @ApiProperty({ example: 1 })
  quantity!: number;
}

export class MergeCartSwaggerDto {
  @ApiPropertyOptional({ example: 'guest-session-uuid-1234', description: 'Guest browser session ID' })
  guest_session_id?: string;

  @ApiPropertyOptional({
    type: [MergeCartItemSwaggerDto],
    example: [{ variant_id: 1, quantity: 1 }],
    description: 'Local guest cart items to merge into customer cart'
  })
  items?: MergeCartItemSwaggerDto[];
}
