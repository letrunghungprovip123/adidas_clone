import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
  Optional,
  SetMetadata
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { Observable, of } from 'rxjs';
import { tap } from 'rxjs/operators';
import { MetricsService } from '../../observability/src/metrics.service';
import { RedisService } from './redis.service';

export const CACHE_TTL_KEY = 'cache_ttl';
export const NO_CACHE_KEY = 'no_cache';

export const CacheTTL = (seconds: number) => SetMetadata(CACHE_TTL_KEY, seconds);
export const NoCache = () => SetMetadata(NO_CACHE_KEY, true);

const PUBLIC_CACHEABLE_PREFIXES = [
  '/api/v1/products',
  '/api/v1/catalog/products',
  '/api/v1/catalog/categories',
  '/api/v1/catalog/search',
  '/api/v1/catalog/reviews',
  '/products',
  '/categories',
  '/reviews',
  '/api/v1/shipping/provinces',
  '/api/v1/shipping/districts',
  '/api/v1/shipping/wards',
  '/shipping/provinces',
  '/shipping/districts',
  '/shipping/wards'
];

function isPublicCacheablePath(path: string): boolean {
  if (!path || path.includes('/admin') || path.includes('/webhooks/')) {
    return false;
  }
  return PUBLIC_CACHEABLE_PREFIXES.some(
    (prefix) => path === prefix || path.startsWith(`${prefix}/`)
  );
}

@Injectable()
export class HttpCacheInterceptor implements NestInterceptor {
  private readonly logger = new Logger(HttpCacheInterceptor.name);

  constructor(
    private readonly reflector: Reflector,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly metrics?: MetricsService
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    if (req.method !== 'GET') {
      return next.handle();
    }

    const isNoCache = this.reflector.getAllAndOverride<boolean>(NO_CACHE_KEY, [
      context.getHandler(),
      context.getClass()
    ]);
    if (isNoCache) {
      if (res && typeof res.setHeader === 'function') {
        res.setHeader('X-Cache', 'BYPASS');
      }
      return next.handle();
    }

    const path = req.path || '';

    const hasAuthHeader = Boolean(req.headers?.['authorization']);
    if (hasAuthHeader || !isPublicCacheablePath(path)) {
      if (res && typeof res.setHeader === 'function') {
        res.setHeader('X-Cache', 'BYPASS');
        if (hasAuthHeader) {
          res.setHeader('Cache-Control', 'private, no-store');
        }
      }
      return next.handle();
    }

    if (req.headers['cache-control'] === 'no-cache') {
      if (res && typeof res.setHeader === 'function') {
        res.setHeader('X-Cache', 'BYPASS');
      }
      return next.handle();
    }

    const ttlSeconds =
      this.reflector.getAllAndOverride<number | undefined>(CACHE_TTL_KEY, [
        context.getHandler(),
        context.getClass()
      ]) ?? 60;

    const queryKeys = Object.keys(req.query || {}).sort();
    const sortedQuery = queryKeys.map((k) => `${k}=${String(req.query[k])}`).join('&');
    const cacheKey = `cache:http:${path}${sortedQuery ? `?${sortedQuery}` : ''}`;

    if (this.redis?.isReady()) {
      try {
        const cached = await this.redis.get(cacheKey);
        if (cached !== null) {
          this.metrics?.recordCacheOperation('hit', 'ok');
          if (res && typeof res.setHeader === 'function') {
            res.setHeader('X-Cache', 'HIT');
            res.setHeader('X-Cache-Key', cacheKey);
            res.setHeader('X-Cache-TTL', ttlSeconds);
          }
          const parsed = JSON.parse(cached);
          return of(parsed);
        }
      } catch (err) {
        this.logger.warn(`Cache read error: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    this.metrics?.recordCacheOperation('miss', 'ok');
    if (res && typeof res.setHeader === 'function') {
      res.setHeader('X-Cache', 'MISS');
      res.setHeader('X-Cache-Key', cacheKey);
      res.setHeader('X-Cache-TTL', ttlSeconds);
    }

    return next.handle().pipe(
      tap((data) => {
        if (data && this.redis?.isReady()) {
          this.metrics?.recordCacheOperation('set', 'ok');
          void this.redis.set(cacheKey, JSON.stringify(data), ttlSeconds).catch(() => undefined);
        }
      })
    );
  }
}
