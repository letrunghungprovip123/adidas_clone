import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis | null = null;
  private isConnected = false;

  onModuleInit() {
    this.initClient();
  }

  onModuleDestroy() {
    this.close();
  }

  private initClient(): void {
    if (process.env.V2_REDIS_ENABLED === 'false') {
      this.logger.log('Redis disabled via V2_REDIS_ENABLED=false');
      return;
    }

    const host = process.env.V2_REDIS_HOST || process.env.REDIS_HOST || '127.0.0.1';
    const port = Number(process.env.V2_REDIS_PORT || process.env.REDIS_PORT) || 6379;
    const password = process.env.V2_REDIS_PASSWORD || undefined;

    try {
      this.client = new Redis({
        host,
        port,
        password,
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        connectTimeout: 2000,
        retryStrategy: (times) => {
          if (times > 3) return null;
          return Math.min(times * 500, 2000);
        }
      });

      this.client.on('connect', () => {
        this.isConnected = true;
        this.logger.log(`Redis connected successfully to ${host}:${port}`);
      });

      this.client.on('ready', () => {
        this.isConnected = true;
      });

      this.client.on('error', (err) => {
        this.isConnected = false;
        this.logger.warn(`Redis connection unavailable: ${err instanceof Error ? err.message : String(err)}`);
      });

      this.client.on('close', () => {
        this.isConnected = false;
      });

      this.client.connect().catch((err) => {
        this.isConnected = false;
        this.logger.warn(`Redis initial connect failed (fallback mode active): ${err instanceof Error ? err.message : String(err)}`);
      });
    } catch (e) {
      this.isConnected = false;
      this.logger.warn(`Redis setup exception: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  isReady(): boolean {
    return this.isConnected && this.client !== null && this.client.status === 'ready';
  }

  async get(key: string): Promise<string | null> {
    if (!this.isReady() || !this.client) return null;
    try {
      return await this.client.get(key);
    } catch {
      return null;
    }
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<boolean> {
    if (!this.isReady() || !this.client) return false;
    try {
      if (ttlSeconds && ttlSeconds > 0) {
        await this.client.set(key, value, 'EX', ttlSeconds);
      } else {
        await this.client.set(key, value);
      }
      return true;
    } catch {
      return false;
    }
  }

  async del(key: string): Promise<boolean> {
    if (!this.isReady() || !this.client) return false;
    try {
      await this.client.del(key);
      return true;
    } catch {
      return false;
    }
  }

  async delPattern(pattern: string): Promise<number> {
    if (!this.isReady() || !this.client) return 0;
    try {
      let cursor = '0';
      let deleted = 0;
      do {
        const [nextCursor, keys] = await this.client.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
        cursor = nextCursor;
        if (keys.length > 0) {
          deleted += await this.client.unlink(...keys);
        }
      } while (cursor !== '0');
      return deleted;
    } catch {
      return 0;
    }
  }

  async slidingRateLimit(
    key: string,
    limit: number,
    windowSeconds: number
  ): Promise<{ allowed: boolean; current: number; remaining: number; resetTimeMs: number }> {
    const now = Date.now();
    const windowMs = windowSeconds * 1000;
    const clearBefore = now - windowMs;

    if (!this.isReady() || !this.client) {
      return { allowed: true, current: 0, remaining: limit, resetTimeMs: now + windowMs };
    }

    try {
      const redisKey = `ratelimit:${key}`;
      const multi = this.client.multi();
      multi.zremrangebyscore(redisKey, 0, clearBefore);
      multi.zadd(redisKey, now, `${now}-${Math.random()}`);
      multi.zcard(redisKey);
      multi.expire(redisKey, windowSeconds * 2);

      const results = await multi.exec();
      if (!results) {
        return { allowed: true, current: 0, remaining: limit, resetTimeMs: now + windowMs };
      }

      const count = Number(results[2]?.[1] ?? 1);
      const allowed = count <= limit;
      const remaining = Math.max(0, limit - count);

      return {
        allowed,
        current: count,
        remaining,
        resetTimeMs: now + windowMs
      };
    } catch {
      return { allowed: true, current: 0, remaining: limit, resetTimeMs: now + windowMs };
    }
  }

  close(): void {
    if (this.client) {
      try {
        this.client.disconnect(false);
      } catch {
        // ignore disconnect errors
      }
      this.client = null;
      this.isConnected = false;
    }
  }
}
