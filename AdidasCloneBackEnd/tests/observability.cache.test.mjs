import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { of } from 'rxjs';

const require = createRequire(import.meta.url);
const { MetricsService } = require('../dist/libs/observability/src/metrics.service.js');
const { MetricsController } = require('../dist/libs/bff-core/src/metrics.controller.js');
const { TracingMiddleware } = require('../dist/libs/observability/src/tracing.middleware.js');
const { HttpCacheInterceptor } = require('../dist/libs/bff-core/src/http-cache.interceptor.js');
const { RateLimitGuard } = require('../dist/libs/bff-core/src/rate-limit.guard.js');

test('Group 2 & Group 3: Distributed Caching, Rate Limiting & Observability validation', async t => {
  await t.test('MetricsService accumulates counters, histograms and exports Prometheus format', () => {
    const metrics = new MetricsService();

    // 1. Record HTTP requests
    metrics.recordHttpRequest('GET', '/api/v1/products', 200, 0.015);
    metrics.recordHttpRequest('GET', '/api/v1/products', 200, 0.025);
    metrics.recordHttpRequest('POST', '/api/v1/orders', 201, 0.120);

    // 2. Record gRPC client calls
    metrics.recordGrpcCall('catalog', 'catalog.product.get.v1', 'OK', 0.003);
    metrics.recordGrpcCall('order', 'order.checkout.create.v1', 'OK', 0.012);

    // 3. Record cache operations
    metrics.recordCacheOperation('hit');
    metrics.recordCacheOperation('miss');

    const text = metrics.getMetricsText();

    assert.match(text, /# HELP http_requests_total/);
    assert.match(text, /# TYPE http_requests_total counter/);
    assert.match(text, /http_requests_total\{method="GET",path="\/api\/v1\/products",status="200"\} 2/);
    assert.match(text, /http_requests_total\{method="POST",path="\/api\/v1\/orders",status="201"\} 1/);

    assert.match(text, /# HELP grpc_client_requests_total/);
    assert.match(text, /grpc_client_requests_total\{service="catalog",method="catalog\.product\.get\.v1",status="OK"\} 1/);

    assert.match(text, /# HELP redis_cache_operations_total/);
    assert.match(text, /redis_cache_operations_total\{operation="hit",status="ok"\} 1/);
    assert.match(text, /redis_cache_operations_total\{operation="miss",status="ok"\} 1/);

    assert.match(text, /nodejs_process_uptime_seconds/);
    assert.match(text, /nodejs_process_resident_memory_bytes/);

    // Verify MetricsController delegates cleanly
    const ctrl = new MetricsController(metrics);
    const output = ctrl.getMetrics();
    assert.equal(typeof output, 'string');
    assert.ok(output.includes('http_requests_total'));
  });

  await t.test('TracingMiddleware enforces W3C TraceContext standards and generates trace headers', () => {
    const middleware = new TracingMiddleware();

    // Case 1: Fresh request without traceparent generates valid 32-hex trace_id and 16-hex span_id
    const headers1 = {};
    const req1 = { headers: {} };
    const res1 = {
      getHeader: (k) => headers1[k.toLowerCase()],
      setHeader: (k, v) => {
        headers1[k.toLowerCase()] = v;
      }
    };

    let nextCalled1 = false;
    middleware.use(req1, res1, () => {
      nextCalled1 = true;
    });

    assert.equal(nextCalled1, true);
    assert.ok(req1.traceId, 'req.traceId must be set');
    assert.equal(req1.traceId.length, 32);
    assert.match(req1.traceId, /^[0-9a-f]{32}$/);
    assert.equal(req1.spanId.length, 16);
    assert.match(req1.spanId, /^[0-9a-f]{16}$/);

    assert.equal(headers1['x-trace-id'], req1.traceId);
    assert.equal(headers1['x-span-id'], req1.spanId);
    assert.match(headers1['traceparent'], /^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);

    // Case 2: Ingests existing W3C traceparent header correctly
    const existingTraceId = '4bf92f3577b34da6a3ce929d0e0e4736';
    const existingSpanId = '00f067aa0ba902b7';
    const req2 = {
      headers: {
        traceparent: `00-${existingTraceId}-${existingSpanId}-01`
      }
    };
    const headers2 = {};
    const res2 = {
      getHeader: (k) => headers2[k.toLowerCase()],
      setHeader: (k, v) => {
        headers2[k.toLowerCase()] = v;
      }
    };

    middleware.use(req2, res2, () => {});
    assert.equal(req2.traceId, existingTraceId);
    assert.equal(headers2['x-trace-id'], existingTraceId);
  });

  await t.test('HttpCacheInterceptor provides Cache-aside with X-Cache headers', async () => {
    const mockReflector = {
      getAllAndOverride: (key) => {
        if (key === 'cache_ttl') return 120;
        return undefined;
      }
    };

    const inMemoryStore = new Map();
    const mockRedis = {
      isReady: () => true,
      get: async (k) => inMemoryStore.get(k) || null,
      set: async (k, v, ttl) => {
        inMemoryStore.set(k, v);
      }
    };

    const interceptor = new HttpCacheInterceptor(mockReflector, mockRedis);

    const makeHttpCtx = (method, path, query = {}) => {
      const headers = {};
      const req = { method, path, query, headers: {} };
      const res = {
        setHeader: (k, v) => {
          headers[k.toLowerCase()] = v;
        }
      };
      return {
        ctx: {
          switchToHttp: () => ({
            getRequest: () => req,
            getResponse: () => res
          }),
          getHandler: () => {},
          getClass: () => {}
        },
        headers
      };
    };

    // 1. First GET request is a MISS
    const { ctx: ctx1, headers: h1 } = makeHttpCtx('GET', '/api/v1/products', { category_id: '5' });
    const next1 = {
      handle: () => of({ items: [{ id: 1, name: 'Adidas Ultraboost' }] })
    };

    const obs1 = await interceptor.intercept(ctx1, next1);
    await new Promise((resolve) => {
      obs1.subscribe({
        next: (data) => {
          assert.equal(data.items[0].name, 'Adidas Ultraboost');
          resolve();
        }
      });
    });

    assert.equal(h1['x-cache'], 'MISS');
    assert.equal(h1['x-cache-ttl'], 120);

    // 2. Second identical GET request is a HIT from Redis cache
    const { ctx: ctx2, headers: h2 } = makeHttpCtx('GET', '/api/v1/products', { category_id: '5' });
    const next2 = {
      handle: () => {
        throw new Error('Handler must not be called on cache hit!');
      }
    };

    const obs2 = await interceptor.intercept(ctx2, next2);
    await new Promise((resolve) => {
      obs2.subscribe({
        next: (data) => {
          assert.equal(data.items[0].name, 'Adidas Ultraboost');
          resolve();
        }
      });
    });

    assert.equal(h2['x-cache'], 'HIT');

    // 3. POST request bypasses cache
    const { ctx: ctx3, headers: h3 } = makeHttpCtx('POST', '/api/v1/products');
    const next3 = {
      handle: () => of({ ok: true })
    };
    const obs3 = await interceptor.intercept(ctx3, next3);
    assert.ok(obs3);
    assert.equal(h3['x-cache'], undefined);
  });

  await t.test('RateLimitGuard sets standard X-RateLimit headers and handles Redis integration', async () => {
    const mockReflector = {
      getAllAndOverride: (key) => {
        if (key === 'rate_limit') return { limit: 5, ttlSeconds: 60 };
        return undefined;
      }
    };

    let rateLimitCalls = 0;
    const mockRedis = {
      isReady: () => true,
      slidingRateLimit: async (key, limit, windowSeconds) => {
        rateLimitCalls++;
        return {
          allowed: rateLimitCalls <= 2,
          current: rateLimitCalls,
          remaining: Math.max(0, limit - rateLimitCalls),
          resetTimeMs: Date.now() + windowSeconds * 1000
        };
      }
    };

    const guard = new RateLimitGuard(mockReflector, mockRedis);
    const headers = {};
    const makeCtx = () => ({
      switchToHttp: () => ({
        getRequest: () => ({
          headers: {},
          ip: '192.168.1.100',
          method: 'POST',
          path: '/api/v1/orders'
        }),
        getResponse: () => ({
          setHeader: (k, v) => {
            headers[k] = v;
          }
        })
      }),
      getHandler: () => {},
      getClass: () => {}
    });

    // Request 1: allowed
    const r1 = await guard.canActivate(makeCtx());
    assert.equal(r1, true);
    assert.equal(headers['X-RateLimit-Limit'], 5);
    assert.equal(headers['X-RateLimit-Remaining'], 4);

    // Request 2: allowed
    const r2 = await guard.canActivate(makeCtx());
    assert.equal(r2, true);
    assert.equal(headers['X-RateLimit-Remaining'], 3);

    // Request 3: blocked with 429
    await assert.rejects(
      async () => {
        await guard.canActivate(makeCtx());
      },
      {
        status: 429
      }
    );
  });
});
