import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ClientGrpc, ClientProxyFactory, Transport } from '@nestjs/microservices';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { lastValueFrom, Observable, timeout } from 'rxjs';
import { COMMANDS } from '../../contracts/src';
import { DomainRpcException, mapDomainErrorCodeToStatus } from '../../bff-core/src/rfc7807.filter';

interface GrpcCatalogResponse {
  ok: boolean;
  data_json: string;
  error_code?: string;
  error_message?: string;
}

interface CatalogGrpcServiceClient {
  getProduct(data: { id: number }): Observable<GrpcCatalogResponse>;
  listProducts(data: Record<string, unknown>): Observable<GrpcCatalogResponse>;
  searchProducts(data: Record<string, unknown>): Observable<GrpcCatalogResponse>;
  getCategories(data: Record<string, unknown>): Observable<GrpcCatalogResponse>;
  getReviews(data: Record<string, unknown>): Observable<GrpcCatalogResponse>;
  getCheckoutItems(data: { items: Array<{ variant_id: number; quantity: number }> }): Observable<GrpcCatalogResponse>;
  createReview(data: Record<string, unknown>): Observable<GrpcCatalogResponse>;
}

function resolveProtoPath(filename: string): string {
  const candidates = [
    join(__dirname, '../../contracts/proto', filename),
    join(__dirname, '../../../../libs/contracts/proto', filename),
    join(__dirname, '../../../libs/contracts/proto', filename),
    join(process.cwd(), 'libs/contracts/proto', filename),
    join(process.cwd(), 'AdidasCloneBackEnd/libs/contracts/proto', filename)
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return candidates[0];
}

@Injectable()
export class CatalogGrpcClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CatalogGrpcClient.name);
  private client: ClientGrpc | null = null;
  private service: CatalogGrpcServiceClient | null = null;

  onModuleInit() {
    this.initClient();
  }

  onModuleDestroy() {
    this.client = null;
    this.service = null;
  }

  private initClient(): void {
    if (process.env.V2_CATALOG_GRPC_ENABLED === 'false') {
      return;
    }
    const host = process.env.V2_CATALOG_GRPC_HOST || '127.0.0.1';
    const port = process.env.V2_CATALOG_GRPC_PORT || '50053';
    try {
      this.client = ClientProxyFactory.create({
        transport: Transport.GRPC,
        options: {
          package: 'adidas.catalog.v1',
          protoPath: resolveProtoPath('catalog.proto'),
          url: `${host}:${port}`,
          loader: { keepCase: true, longs: Number }
        }
      }) as ClientGrpc;
      this.service = this.client.getService<CatalogGrpcServiceClient>('CatalogGrpcService');
      this.logger.log(`Catalog gRPC client initialized on ${host}:${port}`);
    } catch (e) {
      this.logger.warn(`Failed to initialize Catalog gRPC client: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  canHandle(cmd: string): boolean {
    if (!this.service || process.env.V2_CATALOG_GRPC_ENABLED === 'false') return false;
    const handled: string[] = [
      COMMANDS.catalogProductGet,
      COMMANDS.catalogProductList,
      COMMANDS.catalogProductSearch,
      COMMANDS.catalogCategoriesGet,
      COMMANDS.catalogReviewsGet,
      COMMANDS.catalogCheckoutItemsGet,
      COMMANDS.catalogReviewCreate
    ];
    return handled.includes(cmd);
  }

  async execute<T>(cmd: string, payload: Record<string, unknown>): Promise<T | null> {
    if (!this.service) return null;
    let call$: Observable<GrpcCatalogResponse> | null = null;

    if (cmd === COMMANDS.catalogProductGet) {
      call$ = this.service.getProduct({ id: Number(payload.id) });
    } else if (cmd === COMMANDS.catalogProductList) {
      if (payload.status || payload.include_drafts) return null;
      call$ = this.service.listProducts(payload);
    } else if (cmd === COMMANDS.catalogProductSearch) {
      call$ = this.service.searchProducts(payload);
    } else if (cmd === COMMANDS.catalogCategoriesGet) {
      if (payload.include_inactive) return null;
      call$ = this.service.getCategories({});
    } else if (cmd === COMMANDS.catalogReviewsGet) {
      if (payload.include_hidden) return null;
      call$ = this.service.getReviews(payload);
    } else if (cmd === COMMANDS.catalogCheckoutItemsGet) {
      call$ = this.service.getCheckoutItems(payload as { items: Array<{ variant_id: number; quantity: number }> });
    } else if (cmd === COMMANDS.catalogReviewCreate) {
      call$ = this.service.createReview(payload);
    }

    if (!call$) return null;

    const timeoutMs = Number(process.env.V2_GRPC_TIMEOUT_MS) || 3000;
    const res = await lastValueFrom(call$.pipe(timeout(timeoutMs)));
    if (!res || !res.ok) {
      const code = res?.error_code || 'INTERNAL_ERROR';
      throw new DomainRpcException(
        code,
        res?.error_message || 'Catalog gRPC call failed',
        mapDomainErrorCodeToStatus(code)
      );
    }
    return JSON.parse(res.data_json) as T;
  }
}
