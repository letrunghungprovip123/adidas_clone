import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseInterceptors
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiHeader,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags
} from '@nestjs/swagger';
import { createHash, randomUUID } from 'node:crypto';
import { COMMANDS } from '../../../../libs/contracts/src';
import { CurrentUser, RedisService, Roles, type GatewayUser } from '../../../../libs/bff-core/src';
import { RmqClientService } from '../../../../libs/service-clients/src';
import {
  CategoryStatusSwaggerDto,
  CreateCategorySwaggerDto,
  CreateProductSwaggerDto,
  CreateVariantSwaggerDto,
  ModerateReviewSwaggerDto,
  UpdateCategorySwaggerDto,
  UpdateProductPriceSwaggerDto,
  UpdateProductSwaggerDto,
  UpdateVariantSwaggerDto,
  UploadProductImageSwaggerDto,
  VariantStatusSwaggerDto
} from '../swagger/catalog.swagger';

@ApiTags('admin-catalog')
@Roles('ADMIN')
@ApiBearerAuth()
@Controller()
export class AdminCatalogController {
  constructor(
    private readonly rmq: RmqClientService,
    @Optional() private readonly redis?: RedisService
  ) {}

  private async invalidateCategoryCache() {
    if (this.redis?.isReady()) {
      await this.redis.delPattern('cache:http:*categories*').catch(() => undefined);
    }
  }

  @Get(['api/v1/admin/catalog/products', 'admin/products'])
  @ApiOperation({ summary: 'Admin list all products including DRAFT and ARCHIVED' })
  @ApiQuery({ name: 'page', required: false, example: '1' })
  @ApiQuery({ name: 'limit', required: false, example: '100' })
  @ApiQuery({ name: 'category_id', required: false })
  @ApiResponse({ status: 200, description: 'Paginated catalog products including DRAFT and ARCHIVED' })
  listProducts(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('category_id') categoryId?: string,
    @CurrentUser() user?: GatewayUser
  ) {
    return this.rmq.catalog(
      COMMANDS.catalogProductList,
      {
        page: page ? Number(page) : 1,
        limit: limit ? Number(limit) : 100,
        category_id: categoryId ? Number(categoryId) : undefined,
        include_drafts: true
      },
      { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
    );
  }

  @Post(['api/v1/admin/catalog/products', 'admin/products', 'products'])
  @ApiOperation({ summary: 'Admin create product' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: CreateProductSwaggerDto })
  @ApiResponse({ status: 201, description: 'Product created' })
  createProduct(
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || randomUUID();
    const { price, ...rest } = body || {};
    const cleanData: Record<string, unknown> = {
      ...rest,
      base_price_vnd: rest.base_price_vnd ?? (price !== undefined ? String(price) : undefined)
    };
    return this.rmq.catalog(
      COMMANDS.catalogProductCreate,
      { data: cleanData, idempotency_key: key },
      { kind: 'admin', subject_id: String(user.user_id) }
    );
  }

  @Patch(['api/v1/admin/catalog/products/:id', 'admin/products/:id', 'products/:id'])
  @ApiOperation({ summary: 'Admin update product metadata (and price via audited priceChange)' })
  @ApiParam({ name: 'id', example: '1', description: 'Product ID' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: UpdateProductSwaggerDto })
  @ApiResponse({ status: 200, description: 'Product metadata and/or price updated' })
  async updateProduct(
    @Param('id') id: string,
    @Body() body: { data?: Record<string, unknown>; expected_version?: number } & Record<string, unknown>,
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const productId = Number(id);
    const key = idempotencyKey || randomUUID();
    const rawData = (body.data ?? body) as Record<string, unknown>;
    const {
      price,
      base_price_vnd,
      expected_version: rawExpectedVersion,
      reason,
      ...metadata
    } = rawData;

    const current = await this.rmq.catalog<{ version?: number | string; base_price_vnd?: string }>(
      COMMANDS.catalogProductGet,
      { id: productId },
      { kind: 'admin', subject_id: String(user.user_id) }
    );
    let currentVersion = Number(body.expected_version ?? rawExpectedVersion ?? current?.version ?? 1);
    let result: unknown = current;

    const allowedMetaKeys = ['name', 'slug', 'description', 'category_id', 'brand', 'gender', 'attributes', 'sale_price_vnd'];
    const metaPatch: Record<string, unknown> = {};
    for (const k of allowedMetaKeys) {
      if (metadata[k] !== undefined) {
        metaPatch[k] = k === 'sale_price_vnd' && metadata[k] !== null ? String(metadata[k]) : metadata[k];
      }
    }

    if (Object.keys(metaPatch).length > 0) {
      const updated = await this.rmq.catalog<{ version?: number | string }>(
        COMMANDS.catalogProductUpdate,
        {
          id: productId,
          data: metaPatch,
          expected_version: currentVersion,
          idempotency_key: `${key}:meta`
        },
        { kind: 'admin', subject_id: String(user.user_id) }
      );
      result = updated;
      currentVersion = Number(updated?.version ?? currentVersion + 1);
    }

    const nextPrice = base_price_vnd ?? (price !== undefined ? String(price) : undefined);
    if (nextPrice !== undefined && Number(nextPrice) !== Number(current?.base_price_vnd)) {
      result = await this.rmq.catalog(
        COMMANDS.catalogPriceChange,
        {
          id: productId,
          price_vnd: String(nextPrice),
          expected_version: currentVersion,
          idempotency_key: `${key}:price`,
          actor_id: `admin:${user.user_id}`,
          reason: typeof reason === 'string' && reason.trim() ? reason.trim() : 'Admin catalog price update'
        },
        { kind: 'admin', subject_id: String(user.user_id) }
      );
    }

    if (this.redis?.isReady()) {
      await this.redis.delPattern('cache:http:*products*').catch(() => undefined);
    }

    return result;
  }

  @Patch(['api/v1/admin/catalog/products/:id/price', 'admin/products/:id/price'])
  @ApiOperation({ summary: 'Admin audited product price update' })
  @ApiParam({ name: 'id', example: '1', description: 'Product ID' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: UpdateProductPriceSwaggerDto })
  @ApiResponse({ status: 200, description: 'Product price updated and recorded in catalog_price_history' })
  async changeProductPrice(
    @Param('id') id: string,
    @Body() body: { price_vnd: string | number; reason?: string; expected_version?: number },
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const productId = Number(id);
    const current = await this.rmq.catalog<{ version?: number | string }>(
      COMMANDS.catalogProductGet,
      { id: productId },
      { kind: 'admin', subject_id: String(user.user_id) }
    );
    return this.rmq.catalog(
      COMMANDS.catalogPriceChange,
      {
        id: productId,
        price_vnd: String(body.price_vnd),
        expected_version: Number(body.expected_version ?? current?.version ?? 1),
        idempotency_key: idempotencyKey || randomUUID(),
        actor_id: `admin:${user.user_id}`,
        reason: body.reason || 'Admin price adjustment'
      },
      { kind: 'admin', subject_id: String(user.user_id) }
    );
  }

  @Delete(['api/v1/admin/catalog/products/:id', 'admin/products/:id', 'products/:id'])
  @ApiOperation({ summary: 'Admin archive/delete product' })
  @ApiParam({ name: 'id', example: '1', description: 'Product ID to archive' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiResponse({ status: 200, description: 'Product transitioned to ARCHIVED' })
  deleteProduct(
    @Param('id') id: string,
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || randomUUID();
    return this.rmq.catalog(
      COMMANDS.catalogProductTransition,
      {
        id: Number(id),
        action: 'ARCHIVED',
        status: 'ARCHIVED',
        expected_version: 0,
        idempotency_key: key
      },
      { kind: 'admin', subject_id: String(user.user_id) }
    );
  }

  @Post(['api/v1/admin/catalog/images', 'products/product-image'])
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024 }
    })
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Admin upload product image (multipart file or image_url)' })
  @ApiBody({ type: UploadProductImageSwaggerDto })
  @ApiResponse({ status: 201, description: 'Product image uploaded to Cloudinary and attached' })
  async uploadImage(
    @UploadedFile() file: { buffer?: Buffer; originalname?: string; mimetype?: string } | undefined,
    @Body() body: { product_id: string | number; alt_text?: string; image_url?: string },
    @CurrentUser() user: GatewayUser
  ) {
    const productId = Number(body.product_id);
    let finalUrl = body.image_url || '';
    const altText = body.alt_text || 'Product image';

    if (file && file.buffer) {
      const allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
      if (file.mimetype && !allowedMimes.includes(file.mimetype.toLowerCase())) {
        throw new BadRequestException('Only JPEG, PNG, and WebP images are permitted');
      }

      const cloud = (process.env.V2_CLOUDINARY_CLOUD_NAME || '').trim();
      const apiKey = (process.env.V2_CLOUDINARY_API_KEY || '').trim();
      const secret = (process.env.V2_CLOUDINARY_API_SECRET || '').trim();

      if (cloud && apiKey && secret) {
        try {
          const timestamp = Math.floor(Date.now() / 1000);
          const folder = `catalog-v2/products/${productId}`;
          const publicId = `${folder}/${randomUUID()}`;
          const params = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}`;
          const signature = createHash('sha1').update(params + secret).digest('hex');

          const formData = new FormData();
          const blob = new Blob([file.buffer], { type: file.mimetype || 'image/jpeg' });
          formData.append('file', blob, file.originalname || 'upload.jpg');
          formData.append('api_key', apiKey);
          formData.append('timestamp', String(timestamp));
          formData.append('folder', folder);
          formData.append('public_id', publicId);
          formData.append('signature', signature);

          const resp = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/image/upload`, {
            method: 'POST',
            body: formData,
            signal: AbortSignal.timeout(10000)
          });

          if (resp.ok) {
            const json = (await resp.json()) as { secure_url?: string };
            if (json.secure_url) {
              finalUrl = json.secure_url;
            }
          }
        } catch {
          if (!finalUrl) {
            throw new BadRequestException('Image upload provider unavailable');
          }
        }
      } else if (!finalUrl) {
        throw new BadRequestException('Cloudinary credentials are not configured in environment');
      }
    }

    if (!finalUrl) {
      throw new BadRequestException('Either an image file or image_url is required');
    }

    const saved = await this.rmq.catalog(
      COMMANDS.catalogMediaAdd,
      {
        product_id: productId,
        image_url: finalUrl,
        alt_text: altText
      },
      { kind: 'admin', subject_id: String(user.user_id) }
    );

    return {
      data: saved,
      message: 'Upload ảnh thành công'
    };
  }

  @Post(['api/v1/admin/catalog/variants', 'products/product-variant'])
  @ApiOperation({ summary: 'Admin create product variant' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: CreateVariantSwaggerDto })
  @ApiResponse({ status: 201, description: 'Product variant created' })
  createVariant(
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || randomUUID();
    const variantData: Record<string, unknown> = { ...(body || {}) };
    delete variantData.stock;
    return this.rmq.catalog(
      COMMANDS.catalogVariantCreate,
      { data: variantData, idempotency_key: key },
      { kind: 'admin', subject_id: String(user.user_id) }
    );
  }

  @Patch(['api/v1/admin/catalog/variants/:id', 'products/product-variant/:id'])
  @ApiOperation({ summary: 'Admin update product variant' })
  @ApiParam({ name: 'id', example: '1', description: 'Variant ID' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: UpdateVariantSwaggerDto })
  @ApiResponse({ status: 200, description: 'Variant metadata updated' })
  updateVariant(
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || randomUUID();
    const cleanPatch: Record<string, unknown> = {};
    for (const field of ['size', 'color', 'sku']) {
      if (body?.[field] !== undefined) cleanPatch[field] = body[field];
    }
    return this.rmq.catalog(
      COMMANDS.catalogVariantUpdate,
      { id: Number(id), data: cleanPatch, idempotency_key: key },
      { kind: 'admin', subject_id: String(user.user_id) }
    );
  }

  @Patch(['api/v1/admin/catalog/variants/:id/status', 'products/product-variant/:id/status'])
  @ApiOperation({ summary: 'Admin enable or disable a product variant' })
  @ApiParam({ name: 'id', example: '1', description: 'Variant ID' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: VariantStatusSwaggerDto })
  @ApiResponse({ status: 200, description: 'Variant status updated' })
  setVariantStatus(
    @Param('id') id: string,
    @Body() body: { status: 'ACTIVE' | 'DISABLED' },
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    return this.rmq.catalog(
      COMMANDS.catalogVariantStatus,
      {
        id: Number(id),
        status: body?.status === 'ACTIVE' ? 'ACTIVE' : 'DISABLED',
        idempotency_key: idempotencyKey || randomUUID()
      },
      { kind: 'admin', subject_id: String(user.user_id) }
    );
  }

  @Get(['api/v1/admin/catalog/categories', 'admin/categories'])
  @ApiOperation({ summary: 'Admin list all categories including inactive with product counts' })
  @ApiResponse({ status: 200, description: 'All categories with active/inactive statuses and product counts' })
  adminCategories(@CurrentUser() user?: GatewayUser) {
    return this.rmq.catalog(
      COMMANDS.catalogCategoriesGet,
      { include_inactive: true },
      { kind: 'admin', subject_id: String(user?.user_id ?? 0) }
    );
  }

  @Post(['api/v1/admin/catalog/categories', 'admin/categories'])
  @ApiOperation({ summary: 'Admin create category' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: CreateCategorySwaggerDto })
  @ApiResponse({ status: 201, description: 'Category created and cache invalidated' })
  async createCategory(
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || randomUUID();
    const cleanData: Record<string, unknown> = {};
    for (const f of ['name', 'slug', 'description']) {
      if (body?.[f] !== undefined) cleanData[f] = body[f];
    }
    const created = await this.rmq.catalog(
      COMMANDS.catalogCategoryCreate,
      { data: cleanData, idempotency_key: key },
      { kind: 'admin', subject_id: String(user.user_id) }
    );
    await this.invalidateCategoryCache();
    return created;
  }

  @Patch(['api/v1/admin/catalog/categories/:id', 'admin/categories/:id'])
  @ApiOperation({ summary: 'Admin update category details' })
  @ApiParam({ name: 'id', example: '1', description: 'Category ID' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: UpdateCategorySwaggerDto })
  @ApiResponse({ status: 200, description: 'Category updated' })
  async updateCategory(
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const key = idempotencyKey || randomUUID();
    const cleanPatch: Record<string, unknown> = {};
    for (const f of ['name', 'slug', 'description']) {
      if (body?.[f] !== undefined) cleanPatch[f] = body[f];
    }
    const updated = await this.rmq.catalog(
      COMMANDS.catalogCategoryUpdate,
      { id: Number(id), data: cleanPatch, idempotency_key: key },
      { kind: 'admin', subject_id: String(user.user_id) }
    );
    await this.invalidateCategoryCache();
    return updated;
  }

  @Patch(['api/v1/admin/catalog/categories/:id/status', 'admin/categories/:id/status'])
  @ApiOperation({ summary: 'Admin activate or deactivate category' })
  @ApiParam({ name: 'id', example: '1', description: 'Category ID' })
  @ApiHeader({ name: 'idempotency-key', required: false, description: 'Optional idempotency key' })
  @ApiBody({ type: CategoryStatusSwaggerDto })
  @ApiResponse({ status: 200, description: 'Category status toggled' })
  async setCategoryStatus(
    @Param('id') id: string,
    @Body() body: { status: 'ACTIVE' | 'INACTIVE' },
    @CurrentUser() user: GatewayUser,
    @Headers('idempotency-key') idempotencyKey?: string
  ) {
    const status = String(body?.status || '').toUpperCase();
    if (status !== 'ACTIVE' && status !== 'INACTIVE') {
      throw new BadRequestException('status must be ACTIVE or INACTIVE');
    }
    const updated = await this.rmq.catalog(
      COMMANDS.catalogCategoryStatus,
      {
        id: Number(id),
        status,
        idempotency_key: idempotencyKey || randomUUID()
      },
      { kind: 'admin', subject_id: String(user.user_id) }
    );
    await this.invalidateCategoryCache();
    return updated;
  }

  @Get(['api/v1/admin/catalog/reviews', 'admin/reviews'])
  @ApiOperation({ summary: 'Admin list all reviews across products for moderation' })
  @ApiQuery({ name: 'page', required: false, example: '1' })
  @ApiQuery({ name: 'limit', required: false, example: '50' })
  @ApiQuery({ name: 'status', required: false, enum: ['PUBLISHED', 'HIDDEN'] })
  @ApiResponse({ status: 200, description: 'All reviews including hidden entries' })
  listAllReviews(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: string
  ) {
    return this.rmq.catalog(COMMANDS.catalogReviewsGet, {
      product_id: null,
      page: page ? Number(page) : 1,
      limit: limit ? Number(limit) : 50,
      status: status || null,
      include_hidden: true
    });
  }

  @Patch(['api/v1/admin/catalog/reviews/:id/moderate', 'admin/reviews/:id/moderate'])
  @ApiOperation({ summary: 'Admin moderate review visibility' })
  @ApiParam({ name: 'id', example: '1', description: 'Review ID' })
  @ApiBody({ type: ModerateReviewSwaggerDto })
  @ApiResponse({ status: 200, description: 'Review visibility updated' })
  moderateReview(
    @Param('id') id: string,
    @Body() body: { show: boolean },
    @CurrentUser() user: GatewayUser
  ) {
    return this.rmq.catalog(
      COMMANDS.catalogReviewModerate,
      { review_id: Number(id), show: Boolean(body.show) },
      { kind: 'admin', subject_id: String(user.user_id) }
    );
  }
}
