import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags
} from '@nestjs/swagger';
import { CurrentUser, Public, type GatewayUser } from '../../../../libs/bff-core/src';
import { COMMANDS } from '../../../../libs/contracts/src';
import { RmqClientService } from '../../../../libs/service-clients/src';
import {
  AiSuggestSwaggerDto,
  CreateReviewSwaggerDto
} from '../swagger/catalog.swagger';

@ApiTags('catalog')
@Controller()
export class CatalogPublicController {
  constructor(private readonly rmq: RmqClientService) {}

  @Public()
  @Get(['api/v1/catalog/categories', 'categories'])
  @ApiOperation({ summary: 'List published categories' })
  @ApiResponse({ status: 200, description: 'List of active storefront categories' })
  categories() {
    return this.rmq.catalog(COMMANDS.catalogCategoriesGet, {});
  }

  @Public()
  @Get(['api/v1/catalog/search', 'products/search'])
  @ApiOperation({ summary: 'Full-text Elasticsearch search for products' })
  @ApiQuery({ name: 'q', required: false, example: 'Nike', description: 'Search keyword' })
  @ApiQuery({ name: 'query', required: false, description: 'Alias for q' })
  @ApiQuery({ name: 'page', required: false, example: '1' })
  @ApiQuery({ name: 'limit', required: false, example: '20' })
  @ApiQuery({ name: 'category_id', required: false, example: '1' })
  @ApiQuery({ name: 'brand', required: false, example: 'Nike' })
  @ApiQuery({ name: 'gender', required: false, enum: ['MEN', 'WOMEN', 'UNISEX', 'KIDS'] })
  @ApiQuery({ name: 'price_min', required: false, example: '500000' })
  @ApiQuery({ name: 'price_max', required: false, example: '5000000' })
  @ApiQuery({ name: 'size', required: false, example: '42' })
  @ApiQuery({ name: 'color', required: false, example: 'Black' })
  @ApiQuery({ name: 'in_stock', required: false, example: 'true' })
  @ApiResponse({ status: 200, description: 'Matching catalog products from Elasticsearch' })
  search(
    @Query('q') q?: string,
    @Query('query') query?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('category_id') categoryId?: string,
    @Query('brand') brand?: string,
    @Query('gender') gender?: string,
    @Query('price_min') priceMin?: string,
    @Query('price_max') priceMax?: string,
    @Query('size') size?: string,
    @Query('color') color?: string,
    @Query('in_stock') inStock?: string
  ) {
    const payload: Record<string, unknown> = {
      q: q || query || '',
      limit: limit ? Number(limit) : 20
    };
    if (page) payload.page = Number(page);
    if (categoryId) payload.category_id = Number(categoryId);
    if (brand) payload.brand = brand;
    if (gender) payload.gender = gender;
    if (priceMin) payload.price_min = priceMin;
    if (priceMax) payload.price_max = priceMax;
    if (size) payload.size = size;
    if (color) payload.color = color;
    if (inStock !== undefined) payload.in_stock = inStock;

    return this.rmq.catalog(COMMANDS.catalogProductSearch, payload);
  }

  @Public()
  @Get(['api/v1/catalog/products/category/:id', 'products/category/:id'])
  @ApiOperation({ summary: 'List products by category id' })
  @ApiParam({ name: 'id', example: '1', description: 'Category ID' })
  @ApiQuery({ name: 'page', required: false, example: '1' })
  @ApiQuery({ name: 'limit', required: false, example: '20' })
  @ApiResponse({ status: 200, description: 'Paginated products in category' })
  productsByCategory(
    @Param('id') categoryId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string
  ) {
    return this.rmq.catalog(COMMANDS.catalogProductList, {
      category_id: Number(categoryId),
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 20
    });
  }

  @Public()
  @Get(['api/v1/catalog/products/:id', 'products/:id'])
  @ApiOperation({ summary: 'Get product detail by id' })
  @ApiParam({ name: 'id', example: '1', description: 'Product ID' })
  @ApiResponse({ status: 200, description: 'Full product detail with variants, stock projection & images' })
  productDetail(@Param('id') id: string) {
    return this.rmq.catalog(COMMANDS.catalogProductGet, { id: Number(id) });
  }

  @Public()
  @Get(['api/v1/catalog/products', 'products'])
  @ApiOperation({ summary: 'List catalog products with pagination' })
  @ApiQuery({ name: 'page', required: false, example: '1' })
  @ApiQuery({ name: 'limit', required: false, example: '20' })
  @ApiQuery({ name: 'category_id', required: false })
  @ApiResponse({ status: 200, description: 'Paginated catalog products list' })
  products(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('category_id') categoryId?: string
  ) {
    return this.rmq.catalog(COMMANDS.catalogProductList, {
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 20,
      category_id: categoryId ? Number(categoryId) : undefined
    });
  }

  @Public()
  @Get(['api/v1/catalog/reviews/:productId', 'reviews/:productId'])
  @ApiOperation({ summary: 'List approved customer reviews for product' })
  @ApiParam({ name: 'productId', example: '1', description: 'Product ID' })
  @ApiQuery({ name: 'page', required: false, example: '1' })
  @ApiQuery({ name: 'limit', required: false, example: '20' })
  @ApiResponse({ status: 200, description: 'Published customer reviews' })
  reviews(
    @Param('productId') productId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string
  ) {
    return this.rmq.catalog(COMMANDS.catalogReviewsGet, {
      product_id: Number(productId),
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 20
    });
  }

  @ApiBearerAuth()
  @Post(['api/v1/catalog/reviews', 'reviews'])
  @ApiOperation({ summary: 'Submit a product review' })
  @ApiBody({ type: CreateReviewSwaggerDto })
  @ApiResponse({ status: 201, description: 'Review submitted' })
  createReview(
    @Body() body: { product_id?: number; productId?: number; rating: number; comment?: string; verified_purchase?: boolean },
    @CurrentUser() user: GatewayUser
  ) {
    const prodId = Number(body.product_id ?? body.productId);
    return this.rmq.catalog(
      COMMANDS.catalogReviewCreate,
      {
        product_id: prodId,
        user_id: user.user_id,
        rating: Number(body.rating),
        comment: body.comment ?? '',
        verified_purchase: body.verified_purchase !== undefined ? Boolean(body.verified_purchase) : true
      },
      { kind: 'customer', subject_id: String(user.user_id) }
    );
  }

  @Public()
  @Post(['api/v1/catalog/ai-suggest', 'products/ai-suggest'])
  @ApiOperation({ summary: 'Get AI product suggestions' })
  @ApiBody({ type: AiSuggestSwaggerDto })
  @ApiResponse({ status: 201, description: 'Gemini AI advice and related product recommendations (auto-fallback to catalog)' })
  aiSuggest(@Body() body: { product_id?: number; id?: number }) {
    const prodId = Number(body.product_id ?? body.id);
    return this.rmq.catalog(COMMANDS.catalogAiSuggest, { product_id: prodId });
  }
}
