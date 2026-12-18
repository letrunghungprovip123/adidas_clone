import { Controller, Logger } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';
import { CatalogService } from './catalog.service';
import { CatalogSearch } from './search';
import { CatalogMediaReviewsAI } from './media-reviews-ai';
import { CatalogError } from './catalog.types';

@Controller()
export class CatalogGrpcController {
  private readonly logger = new Logger(CatalogGrpcController.name);

  constructor(
    private readonly catalog: CatalogService,
    private readonly search: CatalogSearch,
    private readonly media: CatalogMediaReviewsAI
  ) {}

  private handleSuccess(data: unknown) {
    return {
      ok: true,
      data_json: JSON.stringify(data ?? null)
    };
  }

  private handleError(error: unknown) {
    if (error instanceof CatalogError) {
      return {
        ok: false,
        data_json: '',
        error_code: error.code,
        error_message: error.message
      };
    }
    const msg = error instanceof Error ? error.message : String(error);
    this.logger.error(`Catalog gRPC execution error: ${msg}`);
    return {
      ok: false,
      data_json: '',
      error_code: 'INTERNAL_ERROR',
      error_message: msg
    };
  }

  @GrpcMethod('CatalogGrpcService', 'GetProduct')
  async getProduct(data: { id: number }) {
    try {
      const res = await this.catalog.detail(Number(data.id));
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CatalogGrpcService', 'ListProducts')
  async listProducts(data: {
    category_id?: number;
    page?: number;
    limit?: number;
    sort?: string;
    gender?: string;
    brand?: string;
  }) {
    try {
      const res = await this.catalog.list(data);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CatalogGrpcService', 'SearchProducts')
  async searchProducts(data: {
    q: string;
    page?: number;
    limit?: number;
    category_id?: number;
    brand?: string;
    gender?: string;
    price_min?: string;
    price_max?: string;
    size?: string;
    color?: string;
    in_stock?: string;
  }) {
    try {
      const res = await this.search.search(data);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CatalogGrpcService', 'GetCategories')
  async getCategories() {
    try {
      const res = await this.catalog.categories();
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CatalogGrpcService', 'GetReviews')
  async getReviews(data: {
    product_id?: number;
    page?: number;
    limit?: number;
    include_hidden?: boolean;
    status?: string;
  }) {
    try {
      const res = await this.catalog.reviews(
        data.product_id ? Number(data.product_id) : null,
        data.page,
        data.limit,
        Boolean(data.include_hidden),
        data.status ? String(data.status) : null
      );
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CatalogGrpcService', 'GetCheckoutItems')
  async getCheckoutItems(data: { items: Array<{ variant_id: number; quantity: number }> }) {
    try {
      const res = await this.catalog.quote(data.items || []);
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }

  @GrpcMethod('CatalogGrpcService', 'CreateReview')
  async createReview(data: {
    product_id: number;
    user_id: number;
    rating: number;
    comment?: string;
    verified_purchase?: boolean;
  }) {
    try {
      const res = await this.media.createReview(
        Number(data.product_id),
        Number(data.user_id),
        Number(data.rating),
        String(data.comment || ''),
        data.verified_purchase !== undefined ? Boolean(data.verified_purchase) : true
      );
      return this.handleSuccess(res);
    } catch (e) {
      return this.handleError(e);
    }
  }
}
