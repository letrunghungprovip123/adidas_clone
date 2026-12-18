import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
  Optional,
  SetMetadata
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { RedisService } from './redis.service';

export const RATE_LIMIT_KEY = 'rate_limit';
export interface RateLimitOptions {
  limit: number;
  ttlSeconds: number;
}

export const RateLimit = (options: RateLimitOptions) => SetMetadata(RATE_LIMIT_KEY, options);

interface ClientBucket {
  timestamps: number[];
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly clients = new Map<string, ClientBucket>();
  private lastCleanup = Date.now();

  constructor(
    private readonly reflector: Reflector,
    @Optional() private readonly redis?: RedisService
  ) {}

  canActivate(context: ExecutionContext): boolean | Promise<boolean> {
    const options = this.reflector.getAllAndOverride<RateLimitOptions | undefined>(
      RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()]
    );

    if (!options) return true;

    const httpContext = context.switchToHttp();
    const request = httpContext.getRequest<Request>();
    const response: Response | null =
      typeof httpContext.getResponse === 'function' ? httpContext.getResponse() : null;

    const clientIp = this.getClientIp(request);
    const routeKey = `${clientIp}:${request.method}:${request.path}`;

    if (this.redis?.isReady()) {
      return this.handleRedisLimit(routeKey, options, response);
    }

    return this.handleMemoryLimit(routeKey, options, response);
  }

  private async handleRedisLimit(
    routeKey: string,
    options: RateLimitOptions,
    response: Response | null
  ): Promise<boolean> {
    if (!this.redis) return true;
    const res = await this.redis.slidingRateLimit(routeKey, options.limit, options.ttlSeconds);

    if (response && typeof response.setHeader === 'function') {
      response.setHeader('X-RateLimit-Limit', options.limit);
      response.setHeader('X-RateLimit-Remaining', res.remaining);
      response.setHeader('X-RateLimit-Reset', Math.ceil(res.resetTimeMs / 1000));
    }

    if (!res.allowed) {
      if (response && typeof response.setHeader === 'function') {
        response.setHeader('Retry-After', options.ttlSeconds);
      }
      throw new HttpException(
        {
          code: 'TOO_MANY_REQUESTS',
          message: 'Quá nhiều yêu cầu, vui lòng thử lại sau giây lát',
          retry_after_seconds: options.ttlSeconds
        },
        HttpStatus.TOO_MANY_REQUESTS
      );
    }

    return true;
  }

  private handleMemoryLimit(
    routeKey: string,
    options: RateLimitOptions,
    response: Response | null
  ): boolean {
    const now = Date.now();
    const windowMs = options.ttlSeconds * 1000;

    if (now - this.lastCleanup > 60_000) {
      this.cleanup(now);
    }

    let bucket = this.clients.get(routeKey);
    if (!bucket) {
      bucket = { timestamps: [] };
      this.clients.set(routeKey, bucket);
    }

    bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < windowMs);

    const remaining = Math.max(0, options.limit - bucket.timestamps.length - 1);
    const resetTimeSec = Math.ceil((now + windowMs) / 1000);

    if (response && typeof response.setHeader === 'function') {
      response.setHeader('X-RateLimit-Limit', options.limit);
      response.setHeader('X-RateLimit-Remaining', remaining);
      response.setHeader('X-RateLimit-Reset', resetTimeSec);
    }

    if (bucket.timestamps.length >= options.limit) {
      const oldest = bucket.timestamps[0];
      const retryAfter = Math.ceil((oldest + windowMs - now) / 1000);
      if (response && typeof response.setHeader === 'function') {
        response.setHeader('Retry-After', Math.max(retryAfter, 1));
      }
      throw new HttpException(
        {
          code: 'TOO_MANY_REQUESTS',
          message: 'Quá nhiều yêu cầu, vui lòng thử lại sau giây lát',
          retry_after_seconds: Math.max(retryAfter, 1)
        },
        HttpStatus.TOO_MANY_REQUESTS
      );
    }

    bucket.timestamps.push(now);
    return true;
  }

  private getClientIp(req: Request): string {
    const forwarded = req?.headers?.['x-forwarded-for'];
    if (typeof forwarded === 'string') {
      return forwarded.split(',')[0].trim();
    }
    return req?.ip || req?.socket?.remoteAddress || '127.0.0.1';
  }

  private cleanup(now: number): void {
    this.lastCleanup = now;
    for (const [key, bucket] of this.clients.entries()) {
      bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < 120_000);
      if (bucket.timestamps.length === 0) {
        this.clients.delete(key);
      }
    }
  }
}
