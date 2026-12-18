import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { of } from 'rxjs';

const require = createRequire(import.meta.url);
const yaml = require('js-yaml');
const { RequestMethod } = require('@nestjs/common');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const { JwtVerifier } = require('../dist/libs/bff-core/src/jwt.verifier.js');
const { HttpCacheInterceptor } = require('../dist/libs/bff-core/src/http-cache.interceptor.js');
const { DomainRpcException } = require('../dist/libs/bff-core/src/rfc7807.filter.js');
const { MetricsService } = require('../dist/libs/observability/src/metrics.service.js');
const { CatalogGrpcClient } = require('../dist/libs/service-clients/src/catalog-grpc.client.js');
const { RmqClientService } = require('../dist/libs/service-clients/src/rmq-client.service.js');
const { COMMANDS } = require('../dist/libs/contracts/src/index.js');

const { AppModule: StorefrontAppModule } = require('../dist/apps/storefront-bff/src/app.module.js');
const { CatalogPublicController } = require('../dist/apps/storefront-bff/src/controllers/catalog-public.controller.js');
const { CustomerController } = require('../dist/apps/storefront-bff/src/controllers/customer.controller.js');
const { AppModule: AdminAppModule } = require('../dist/apps/admin-bff/src/app.module.js');
const { AdminOrdersController } = require('../dist/apps/admin-bff/src/controllers/admin-orders.controller.js');
const { AdminCatalogController } = require('../dist/apps/admin-bff/src/controllers/admin-catalog.controller.js');
const { AdminPromotionsController } = require('../dist/apps/admin-bff/src/controllers/admin-promotions.controller.js');
const { AdminUsersLoyaltyController } = require('../dist/apps/admin-bff/src/controllers/admin-users-loyalty.controller.js');
const { AppModule: AiAppModule } = require('../dist/apps/ai-assistant-service/src/app.module.js');
const { AiController } = require('../dist/apps/ai-assistant-service/src/controllers/ai.controller.js');

function collectControllerRoutes(ControllerClass) {
  const prefix = Reflect.getMetadata('path', ControllerClass) || '';
  const proto = ControllerClass.prototype;
  const routes = [];
  for (const key of Object.getOwnPropertyNames(proto)) {
    if (key === 'constructor') continue;
    const handler = proto[key];
    if (typeof handler !== 'function') continue;
    const rawPath = Reflect.getMetadata('path', handler);
    const method = Reflect.getMetadata('method', handler);
    if (rawPath === undefined || method === undefined) continue;
    const paths = Array.isArray(rawPath) ? rawPath : [rawPath];
    for (const p of paths) {
      const joined = `/${[prefix, p].filter(Boolean).join('/')}`.replace(/\/+/g, '/');
      routes.push({ handler: key, method, path: joined });
    }
  }
  return routes;
}

test('Kong declarative config: services, routes, strip_path, global plugins, rate limits & upload cap', () => {
  const kongPath = resolve(root, 'infra/edge/kong.yml');
  assert.ok(existsSync(kongPath), 'infra/edge/kong.yml must exist');
  const config = yaml.load(readFileSync(kongPath, 'utf8'));

  assert.equal(config._format_version, '3.0');

  // 3 upstream services
  assert.ok(Array.isArray(config.services));
  assert.equal(config.services.length, 3);
  const serviceMap = new Map(config.services.map((s) => [s.name, s]));
  assert.equal(serviceMap.get('storefront-bff')?.url, 'http://storefront-bff:4301');
  assert.equal(serviceMap.get('admin-bff')?.url, 'http://admin-bff:4302');
  assert.equal(serviceMap.get('ai-assistant-service')?.url, 'http://ai-assistant-service:4109');

  // Global plugins
  const globalPlugins = new Set((config.plugins || []).map((p) => p.name));
  for (const required of ['cors', 'correlation-id', 'prometheus', 'request-transformer']) {
    assert.ok(globalPlugins.has(required), `Missing global Kong plugin: ${required}`);
  }

  // Every route must have strip_path: false
  const allRoutes = new Map();
  for (const svc of config.services) {
    assert.ok(Array.isArray(svc.routes) && svc.routes.length > 0, `${svc.name} must define routes`);
    for (const route of svc.routes) {
      assert.equal(route.strip_path, false, `Route ${route.name} must set strip_path: false`);
      allRoutes.set(route.name, { service: svc.name, route });
    }
  }

  // Rate limiting on AI, Auth (sensitive + session), Checkout, Guest-Returns
  for (const routeName of [
    'ai-chat',
    'storefront-auth-sensitive',
    'storefront-auth-session',
    'storefront-checkout',
    'storefront-guest-returns'
  ]) {
    const entry = allRoutes.get(routeName);
    assert.ok(entry, `Expected route ${routeName} in kong.yml`);
    const rl = (entry.route.plugins || []).find((p) => p.name === 'rate-limiting');
    assert.ok(rl, `Route ${routeName} must have rate-limiting plugin`);
    assert.ok(Number(rl.config?.minute) > 0, `Route ${routeName} rate-limiting must set positive minute cap`);
  }

  // Verify split auth rate-limit caps and webhook CORS preflight support
  const authSensitive = allRoutes.get('storefront-auth-sensitive');
  const authSensitiveRl = (authSensitive.route.plugins || []).find((p) => p.name === 'rate-limiting');
  assert.equal(authSensitiveRl.config?.minute, 20, 'storefront-auth-sensitive must cap at 20/min');

  const authSession = allRoutes.get('storefront-auth-session');
  const authSessionRl = (authSession.route.plugins || []).find((p) => p.name === 'rate-limiting');
  assert.equal(authSessionRl.config?.minute, 120, 'storefront-auth-session must cap at 120/min');

  const webhooksEntry = allRoutes.get('storefront-webhooks');
  assert.ok(webhooksEntry, 'Expected storefront-webhooks route in kong.yml');
  assert.ok(
    Array.isArray(webhooksEntry.route.methods) && webhooksEntry.route.methods.includes('OPTIONS'),
    'storefront-webhooks methods must include OPTIONS'
  );

  // 3MB payload limit on AI visual-search chat route
  const aiChatEntry = allRoutes.get('ai-chat');
  assert.ok(aiChatEntry, 'Expected ai-chat route in kong.yml');
  const aiSizeLimit = (aiChatEntry.route.plugins || []).find((p) => p.name === 'request-size-limiting');
  assert.ok(aiSizeLimit, 'ai-chat must have request-size-limiting plugin');
  assert.equal(aiSizeLimit.config?.allowed_payload_size, 3);

  // 10MB upload limit on image upload route
  const uploadEntry = allRoutes.get('admin-image-upload');
  assert.ok(uploadEntry, 'Expected admin-image-upload route in kong.yml');
  assert.equal(uploadEntry.service, 'admin-bff');
  const sizeLimit = (uploadEntry.route.plugins || []).find((p) => p.name === 'request-size-limiting');
  assert.ok(sizeLimit, 'admin-image-upload must have request-size-limiting plugin');
  assert.equal(sizeLimit.config?.allowed_payload_size, 10);
});

test('Security fix: Storefront CustomerController has NO adjustLoyalty mutation route', () => {
  assert.equal(
    typeof CustomerController.prototype.adjustLoyalty,
    'undefined',
    'CustomerController must not expose adjustLoyalty'
  );

  const routes = collectControllerRoutes(CustomerController);
  const loyaltyPostRoutes = routes.filter(
    (r) =>
      r.method === RequestMethod.POST &&
      (r.path.includes('loyalty-point') || r.path.includes('/api/v1/customer/loyalty'))
  );
  assert.deepEqual(
    loyaltyPostRoutes,
    [],
    'CustomerController must have NO POST route for /loyalty-point or /api/v1/customer/loyalty'
  );

  // Confirm read-only GET loyalty routes remain available
  const loyaltyGetRoutes = routes.filter(
    (r) => r.method === RequestMethod.GET && r.path.includes('loyalty')
  );
  assert.ok(loyaltyGetRoutes.length >= 2, 'Read-only loyalty GET endpoints should remain in Storefront BFF');

  // Confirm AdminUsersLoyaltyController owns the ADMIN-only loyalty adjustment route
  const adminRoutes = collectControllerRoutes(AdminUsersLoyaltyController);
  const adminAdjust = adminRoutes.filter(
    (r) => r.method === RequestMethod.POST && r.path.includes('/loyalty/adjust')
  );
  assert.ok(adminAdjust.length >= 1, 'AdminUsersLoyaltyController must own POST .../loyalty/adjust');
});

test('BFF & AI isolation: route boundaries, Admin zero-cache & @Roles(ADMIN), AI standalone module', () => {
  // 1. storefront-bff has NO /api/v1/admin or /api/v1/ai routes
  const storefrontControllers = Reflect.getMetadata('controllers', StorefrontAppModule) || [];
  assert.ok(storefrontControllers.length > 0);
  for (const ctrl of storefrontControllers) {
    const routes = collectControllerRoutes(ctrl);
    for (const r of routes) {
      assert.ok(
        !r.path.startsWith('/api/v1/admin') && !r.path.startsWith('/admin/'),
        `Storefront BFF controller ${ctrl.name} must not expose admin route ${r.path}`
      );
      assert.ok(
        !r.path.startsWith('/api/v1/ai') && !r.path.startsWith('/ai/'),
        `Storefront BFF controller ${ctrl.name} must not expose AI route ${r.path}`
      );
    }
  }

  // 2. admin-bff does NOT register HttpCacheInterceptor and all 4 business controllers enforce @Roles('ADMIN')
  const adminProviders = Reflect.getMetadata('providers', AdminAppModule) || [];
  const registersHttpCache = adminProviders.some(
    (p) => p === HttpCacheInterceptor || p?.useClass === HttpCacheInterceptor
  );
  assert.equal(registersHttpCache, false, 'admin-bff AppModule must NOT register HttpCacheInterceptor');

  const adminBusinessControllers = [
    AdminOrdersController,
    AdminCatalogController,
    AdminPromotionsController,
    AdminUsersLoyaltyController
  ];
  const adminControllers = Reflect.getMetadata('controllers', AdminAppModule) || [];
  for (const ctrl of adminBusinessControllers) {
    assert.ok(adminControllers.includes(ctrl), `admin-bff must register ${ctrl.name}`);
    const roles = Reflect.getMetadata('roles', ctrl);
    assert.deepEqual(roles, ['ADMIN'], `${ctrl.name} must enforce @Roles('ADMIN')`);
  }

  // 3. ai-assistant-service loads AiController without any Storefront/Admin BFF controller
  const aiControllers = Reflect.getMetadata('controllers', AiAppModule) || [];
  assert.ok(aiControllers.includes(AiController), 'ai-assistant-service must register AiController');
  const forbiddenInAi = [
    CustomerController,
    AdminOrdersController,
    AdminCatalogController,
    AdminPromotionsController,
    AdminUsersLoyaltyController
  ];
  for (const ctrl of forbiddenInAi) {
    assert.ok(
      !aiControllers.includes(ctrl),
      `ai-assistant-service must not register BFF controller ${ctrl.name}`
    );
  }
  const aiControllerNames = aiControllers.map((c) => c.name);
  assert.equal(aiControllerNames.length, 3, 'ai-assistant-service should only have Health, AI, and Metrics controllers');
});

test('gRPC 4xx Circuit Breaker fix: DomainRpcException 404 rethrows without tripping breaker or RMQ fallback', async () => {
  const prevEnabled = process.env.V2_CATALOG_GRPC_ENABLED;
  process.env.V2_CATALOG_GRPC_ENABLED = 'true';

  try {
    const catalogGrpc = new CatalogGrpcClient();
    catalogGrpc.service = {
      getProduct: () => of({ ok: false, error_code: 'NOT_FOUND', error_message: 'Missing' })
    };

    // 1. CatalogGrpcClient.execute throws DomainRpcException with HTTP 404
    await assert.rejects(
      () => catalogGrpc.execute(COMMANDS.catalogProductGet, { id: 999 }),
      (err) => {
        assert.ok(err instanceof DomainRpcException, 'Expected DomainRpcException');
        assert.equal(err.code, 'NOT_FOUND');
        assert.equal(err.getStatus(), 404);
        assert.equal(err.message, 'Missing');
        return true;
      }
    );

    // 2. RmqClientService.catalog rethrows 404 without incrementing circuit breaker or falling back to RMQ
    const metrics = new MetricsService();
    const rmq = new RmqClientService(catalogGrpc, undefined, undefined, undefined, metrics);
    let rmqFallbackCalled = false;
    rmq.send = async () => {
      rmqFallbackCalled = true;
      throw new Error('RMQ fallback must NOT be invoked for 4xx domain errors');
    };

    await assert.rejects(
      () => rmq.catalog(COMMANDS.catalogProductGet, { id: 999 }),
      (err) => {
        assert.ok(err instanceof DomainRpcException);
        assert.equal(err.getStatus(), 404);
        assert.equal(err.code, 'NOT_FOUND');
        return true;
      }
    );

    assert.equal(rmqFallbackCalled, false, 'Must not fall back to RMQ on 4xx domain error');
    const breakerState = rmq.getCircuitStates().catalog;
    assert.equal(breakerState.consecutive_failures, 0, '4xx must not increment consecutive_failures');
    assert.equal(breakerState.state, 'CLOSED', 'Circuit breaker must remain CLOSED on 4xx');
    assert.match(
      metrics.getMetricsText(),
      /grpc_client_requests_total\{service="catalog",method="catalog\.product\.get\.v1",status="DOMAIN_ERROR"\} 1/
    );
  } finally {
    if (prevEnabled === undefined) delete process.env.V2_CATALOG_GRPC_ENABLED;
    else process.env.V2_CATALOG_GRPC_ENABLED = prevEnabled;
  }
});

test('Observability & Grafana alignment: HttpCacheInterceptor metrics & adidas-overview.json PromQL', async () => {
  // 1. HttpCacheInterceptor increments redis_cache_operations_total on miss, set, and hit
  const mockReflector = {
    getAllAndOverride: (key) => (key === 'cache_ttl' ? 90 : undefined)
  };
  const store = new Map();
  const mockRedis = {
    isReady: () => true,
    get: async (k) => store.get(k) ?? null,
    set: async (k, v) => {
      store.set(k, v);
    }
  };
  const metrics = new MetricsService();
  const interceptor = new HttpCacheInterceptor(mockReflector, mockRedis, metrics);

  const makeCtx = () => {
    const headers = {};
    return {
      headers,
      ctx: {
        switchToHttp: () => ({
          getRequest: () => ({
            method: 'GET',
            path: '/api/v1/catalog/products',
            query: { page: '1' },
            headers: {}
          }),
          getResponse: () => ({
            setHeader: (k, v) => {
              headers[k.toLowerCase()] = v;
            }
          })
        }),
        getHandler: () => {},
        getClass: () => {}
      }
    };
  };

  // First call: MISS + SET
  const first = makeCtx();
  const obs1 = await interceptor.intercept(first.ctx, { handle: () => of([{ id: 1 }]) });
  await new Promise((done) => obs1.subscribe({ complete: done }));
  assert.equal(first.headers['x-cache'], 'MISS');

  // Second call: HIT
  const second = makeCtx();
  const obs2 = await interceptor.intercept(second.ctx, {
    handle: () => {
      throw new Error('Should not execute handler on cache hit');
    }
  });
  await new Promise((done) => obs2.subscribe({ complete: done }));
  assert.equal(second.headers['x-cache'], 'HIT');

  const promText = metrics.getMetricsText();
  assert.match(promText, /redis_cache_operations_total\{operation="miss",status="ok"\} 1/);
  assert.match(promText, /redis_cache_operations_total\{operation="set",status="ok"\} 1/);
  assert.match(promText, /redis_cache_operations_total\{operation="hit",status="ok"\} 1/);

  // 2. Grafana dashboard PromQL matches emitted metric names without stale identifiers
  const dashboardRaw = readFileSync(
    resolve(root, 'infra/monitoring/grafana/dashboards/adidas-overview.json'),
    'utf8'
  );
  assert.match(dashboardRaw, /grpc_client_requests_total/);
  assert.match(dashboardRaw, /redis_cache_operations_total/);
  assert.match(dashboardRaw, /ai_chat_requests_total/);
  assert.doesNotMatch(dashboardRaw, /\bgrpc_requests_total\b/);
  assert.doesNotMatch(dashboardRaw, /(?<!redis_)\bcache_operations_total\b/);
});

test('JWKS auto-discovery: refreshJwksFromIdentity loads rotated RSA key and verifies JWT', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = {
    ...publicKey.export({ format: 'jwk' }),
    kid: 'rotated-key-2026',
    alg: 'RS256',
    use: 'sig'
  };

  const server = http.createServer((req, res) => {
    if (req.url === '/.well-known/jwks.json') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ keys: [jwk] }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const { port } = server.address();

  const savedKeys = {
    V2_IDENTITY_JWT_PUBLIC_KEY_B64: process.env.V2_IDENTITY_JWT_PUBLIC_KEY_B64,
    V2_JWT_PUBLIC_KEY_B64: process.env.V2_JWT_PUBLIC_KEY_B64,
    V2_IDENTITY_JWT_PUBLIC_KEY: process.env.V2_IDENTITY_JWT_PUBLIC_KEY,
    V2_JWT_PUBLIC_KEY: process.env.V2_JWT_PUBLIC_KEY
  };

  try {
    delete process.env.V2_IDENTITY_JWT_PUBLIC_KEY_B64;
    delete process.env.V2_JWT_PUBLIC_KEY_B64;
    delete process.env.V2_IDENTITY_JWT_PUBLIC_KEY;
    delete process.env.V2_JWT_PUBLIC_KEY;

    const verifier = new JwtVerifier();
    const loaded = await verifier.refreshJwksFromIdentity(`http://127.0.0.1:${port}/.well-known/jwks.json`);
    assert.equal(loaded, 1);

    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(
      JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'rotated-key-2026' })
    ).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        iss: 'adidas-clone-v2-identity',
        aud: 'adidas-clone-v2-commerce',
        sub: '77',
        exp: now + 900,
        iat: now,
        roles: ['CUSTOMER'],
        email: 'rotated@nike.local',
        email_verified: true
      })
    ).toString('base64url');
    const sig = sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), privateKey).toString('base64url');
    const token = `${header}.${payload}.${sig}`;

    const verified = verifier.verifyToken(token);
    assert.equal(verified.sub, '77');
    assert.equal(verified.user_id, 77);
    assert.deepEqual(verified.roles, ['CUSTOMER']);
  } finally {
    for (const [k, v] of Object.entries(savedKeys)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await new Promise((resolveClose) => server.close(resolveClose));
  }
});

test('Local edge proxy: resolveUpstream routing matrix & verbatim Stripe webhook raw bytes', async (t) => {
  const proxyPath = resolve(root, 'scripts/local-edge-proxy.mjs');
  if (!existsSync(proxyPath)) {
    t.skip('scripts/local-edge-proxy.mjs not yet present');
    return;
  }

  const mod = await import(pathToFileURL(proxyPath).href);
  const { resolveUpstream, createEdgeProxyServer } = mod;
  assert.equal(typeof resolveUpstream, 'function', 'resolveUpstream must be exported');
  assert.equal(typeof createEdgeProxyServer, 'function', 'createEdgeProxyServer must be exported');

  const upstreams = {
    storefront: 'http://127.0.0.1:4301',
    admin: 'http://127.0.0.1:4302',
    ai: 'http://127.0.0.1:4109'
  };

  const expectService = (method, path, expectedKey) => {
    const resolved = resolveUpstream(method, path, upstreams);
    assert.equal(
      resolved.targetName,
      expectedKey,
      `${method} ${path} expected targetName=${expectedKey}, got ${JSON.stringify(resolved)}`
    );
    assert.equal(
      resolved.baseUrl,
      upstreams[expectedKey],
      `${method} ${path} expected baseUrl=${upstreams[expectedKey]}, got ${JSON.stringify(resolved)}`
    );
  };

  // AI routes
  expectService('POST', '/api/v1/ai/chat', 'ai');
  expectService('POST', '/ai/chat', 'ai');
  expectService('GET', '/ai/api/docs', 'ai');

  // Admin canonical & legacy routes
  expectService('GET', '/api/v1/admin/orders', 'admin');
  expectService('POST', '/api/v1/admin/users/5/loyalty/adjust', 'admin');
  expectService('GET', '/admin/returns', 'admin');
  expectService('POST', '/api/v1/admin/catalog/images', 'admin');
  expectService('POST', '/products/product-image', 'admin');
  expectService('GET', '/orders/all-orders', 'admin');
  expectService('PATCH', '/orders/42/status', 'admin');
  expectService('POST', '/products', 'admin');
  expectService('PATCH', '/products/42', 'admin');
  expectService('DELETE', '/products/42', 'admin');
  expectService('GET', '/discounts', 'admin');
  expectService('POST', '/discounts', 'admin');
  expectService('GET', '/users', 'admin');
  expectService('POST', '/users', 'admin');
  expectService('DELETE', '/users/42', 'admin');
  expectService('GET', '/observability/metrics', 'admin');

  // Storefront public, customer, auth, webhooks & disambiguation routes
  expectService('GET', '/products', 'storefront');
  expectService('GET', '/api/v1/catalog/products', 'storefront');
  expectService('POST', '/products/ai-suggest', 'storefront');
  expectService('POST', '/api/v1/catalog/ai-suggest', 'storefront');
  expectService('POST', '/discounts/apply', 'storefront');
  expectService('POST', '/api/v1/promotions/quote', 'storefront');
  expectService('GET', '/users/getById', 'storefront');
  expectService('GET', '/users/me', 'storefront');
  expectService('PATCH', '/users/42', 'storefront');
  expectService('POST', '/api/v1/auth/login', 'storefront');
  expectService('POST', '/auth/login', 'storefront');
  expectService('POST', '/api/v1/webhooks/stripe', 'storefront');
  expectService('POST', '/shipping/webhook', 'storefront');
  expectService('POST', '/api/v1/orders', 'storefront');
  expectService('GET', '/api/v1/customer/loyalty', 'storefront');

  // Verify raw body bytes are preserved verbatim for POST /api/v1/webhooks/stripe
  let receivedRaw = null;
  let receivedSignature = null;
  const echoServer = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      receivedRaw = Buffer.concat(chunks);
      receivedSignature = req.headers['stripe-signature'];
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ received: true, bytes: receivedRaw.length }));
    });
  });

  await new Promise((done) => echoServer.listen(0, '127.0.0.1', done));
  const echoPort = echoServer.address().port;

  const proxyServer = createEdgeProxyServer({
    storefront: `http://127.0.0.1:${echoPort}`,
    admin: `http://127.0.0.1:${echoPort}`,
    ai: `http://127.0.0.1:${echoPort}`,
    storefrontUrl: `http://127.0.0.1:${echoPort}`,
    adminUrl: `http://127.0.0.1:${echoPort}`,
    aiUrl: `http://127.0.0.1:${echoPort}`
  });

  await new Promise((done) => proxyServer.listen(0, '127.0.0.1', done));
  const proxyPort = proxyServer.address().port;

  try {
    // Non-canonical JSON whitespace & unicode bytes that re-serialization would alter
    const exactRawBody = Buffer.from(
      '{\n  "id": "evt_test_raw_bytes",\n  "type":   "payment_intent.succeeded",\n  "note": "Giày Nike — exact bytes"\n}\n',
      'utf8'
    );

    const resp = await fetch(`http://127.0.0.1:${proxyPort}/api/v1/webhooks/stripe`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'stripe-signature': 't=1700000000,v1=deadbeef'
      },
      body: exactRawBody
    });

    assert.equal(resp.status, 200);
    assert.ok(Buffer.isBuffer(receivedRaw), 'Echo server must receive raw body');
    assert.equal(
      Buffer.compare(receivedRaw, exactRawBody),
      0,
      'Edge proxy must preserve exact raw webhook JSON bytes verbatim'
    );
    assert.equal(receivedSignature, 't=1700000000,v1=deadbeef');
  } finally {
    await new Promise((done) => proxyServer.close(done));
    await new Promise((done) => echoServer.close(done));
  }
});

test('Backend & Kong patch fixes: system actor on createUser, admin listProducts include_drafts, public products omits status, admin updateProfile ensures profile', async () => {
  // 1. AdminUsersLoyaltyController.createUser calls customerProfileEnsure with actor.kind === 'system'
  const identityMock = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/api/v1/auth/register') {
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ account: { id: 42 } }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((done) => identityMock.listen(0, '127.0.0.1', done));
  const idPort = identityMock.address().port;
  const prevIdUrl = process.env.V2_IDENTITY_SERVICE_URL;
  process.env.V2_IDENTITY_SERVICE_URL = `http://127.0.0.1:${idPort}`;

  try {
    const customerCalls = [];
    const mockRmqUsers = {
      customer: async (cmd, payload, actor) => {
        customerCalls.push({ cmd, payload, actor });
        return { ok: true };
      }
    };
    const usersCtrl = new AdminUsersLoyaltyController(mockRmqUsers);
    await usersCtrl.createUser(
      { email: 'newuser@example.com', password: 'StrongPassword123!', name: 'New User' },
      { user_id: 9, roles: ['ADMIN'] }
    );

    const ensureCall = customerCalls.find((c) => c.cmd === COMMANDS.customerProfileEnsure);
    assert.ok(ensureCall, 'createUser must call customerProfileEnsure');
    assert.equal(ensureCall.actor?.kind, 'system', 'customerProfileEnsure must use actor.kind === system');
    assert.equal(ensureCall.actor?.subject_id, '9');

    const updateCall = customerCalls.find((c) => c.cmd === COMMANDS.customerProfileUpdate);
    assert.ok(updateCall, 'createUser must call customerProfileUpdate');
    assert.equal(updateCall.actor?.kind, 'admin', 'customerProfileUpdate must remain actor.kind === admin');
  } finally {
    if (prevIdUrl === undefined) delete process.env.V2_IDENTITY_SERVICE_URL;
    else process.env.V2_IDENTITY_SERVICE_URL = prevIdUrl;
    await new Promise((done) => identityMock.close(done));
  }

  // 2. AdminCatalogController.listProducts calls catalogProductList with include_drafts: true
  const adminCatalogCalls = [];
  const adminCatalogCtrl = new AdminCatalogController({
    catalog: async (cmd, payload, actor) => {
      adminCatalogCalls.push({ cmd, payload, actor });
      return { data: [], meta: { total: 0, page: 1, limit: 100 } };
    }
  });
  await adminCatalogCtrl.listProducts('2', '50', '3', { user_id: 7, roles: ['ADMIN'] });
  assert.equal(adminCatalogCalls.length, 1);
  assert.equal(adminCatalogCalls[0].cmd, COMMANDS.catalogProductList);
  assert.equal(adminCatalogCalls[0].payload.include_drafts, true);
  assert.equal(adminCatalogCalls[0].payload.page, 2);
  assert.equal(adminCatalogCalls[0].payload.limit, 50);
  assert.equal(adminCatalogCalls[0].payload.category_id, 3);
  assert.deepEqual(adminCatalogCalls[0].actor, { kind: 'admin', subject_id: '7' });

  // CatalogGrpcClient bypasses gRPC for include_drafts so RMQ handles it
  const catalogGrpc = new CatalogGrpcClient();
  catalogGrpc.service = {
    listProducts: () => {
      throw new Error('gRPC listProducts must not be called when include_drafts is true');
    }
  };
  const grpcBypassResult = await catalogGrpc.execute(COMMANDS.catalogProductList, {
    page: 1,
    limit: 100,
    include_drafts: true
  });
  assert.equal(grpcBypassResult, null, 'CatalogGrpcClient.execute must return null for include_drafts');

  // 3. CatalogPublicController.products does NOT forward status to catalogProductList
  const publicCatalogCalls = [];
  const publicCatalogCtrl = new CatalogPublicController({
    catalog: async (cmd, payload) => {
      publicCatalogCalls.push({ cmd, payload });
      return { data: [], meta: { total: 0, page: 1, limit: 20 } };
    }
  });
  await publicCatalogCtrl.products('1', '20', '4', 'PUBLISHED');
  assert.equal(publicCatalogCalls.length, 1);
  assert.equal(publicCatalogCalls[0].cmd, COMMANDS.catalogProductList);
  assert.equal('status' in publicCatalogCalls[0].payload, false, 'CatalogPublicController.products must not forward status');
  assert.deepEqual(publicCatalogCalls[0].payload, { page: 1, limit: 20, category_id: 4 });

  // 4. CustomerController.updateProfile ensures profile row with system actor when isAdmin is true
  const profileCalls = [];
  const customerCtrl = new CustomerController({
    customer: async (cmd, payload, actor) => {
      profileCalls.push({ cmd, payload, actor });
      if (cmd === COMMANDS.customerProfileGet) return { version: 2 };
      return { ok: true };
    }
  });
  await customerCtrl.updateProfile(
    { name: 'Edited Name' },
    { user_id: 1, roles: ['ADMIN'] },
    '55',
    'idem-admin-55'
  );
  assert.equal(profileCalls[0].cmd, COMMANDS.customerProfileEnsure);
  assert.deepEqual(profileCalls[0].actor, { kind: 'system', subject_id: '1' });
  assert.equal(profileCalls[0].payload.customer_id, 55);
  assert.equal(profileCalls[1].cmd, COMMANDS.customerProfileGet);
  assert.equal(profileCalls[2].cmd, COMMANDS.customerProfileUpdate);
});
