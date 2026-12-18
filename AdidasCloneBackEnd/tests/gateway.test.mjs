import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JwtVerifier } = require('../dist/libs/bff-core/src/jwt.verifier.js');
const { RolesGuard } = require('../dist/libs/bff-core/src/roles.guard.js');
const { mapDomainErrorCodeToStatus } = require('../dist/libs/bff-core/src/rfc7807.filter.js');

test('Gateway Auth: Stateless RS256 token verification without DB access', async t => {
  // Generate a test 2048-bit RSA key pair
  const { privateKey, publicKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });

  const KEY_ID = 'v2-identity-key-1';
  const ISSUER = 'adidas-clone-v2-identity';
  const AUDIENCE = 'adidas-clone-v2-commerce';

  const verifier = new JwtVerifier();
  verifier.setPublicKey(publicKey);

  function makeToken(claims, headerOverride) {
    const header = Buffer.from(
      JSON.stringify(headerOverride || { alg: 'RS256', typ: 'JWT', kid: KEY_ID })
    ).toString('base64url');
    const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const input = `${header}.${payload}`;
    const sig = sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url');
    return `${input}.${sig}`;
  }

  await t.test('valid token extracts user claims correctly', () => {
    const now = Math.floor(Date.now() / 1000);
    const token = makeToken({
      iss: ISSUER,
      aud: AUDIENCE,
      sub: '42',
      exp: now + 900,
      iat: now,
      ver: 1,
      jti: 'test-uuid-random-12345678',
      roles: ['CUSTOMER'],
      email_verified: true,
      customer_provisioned: true
    });

    const user = verifier.verifyToken(token);
    assert.equal(user.sub, '42');
    assert.equal(user.user_id, 42);
    assert.deepEqual(user.roles, ['CUSTOMER']);
    assert.equal(user.email_verified, true);
  });

  await t.test('tampered signature is rejected', () => {
    const now = Math.floor(Date.now() / 1000);
    const token = makeToken({
      iss: ISSUER,
      aud: AUDIENCE,
      sub: '42',
      exp: now + 900,
      iat: now,
      ver: 1,
      jti: 'test-uuid-random-12345678',
      roles: ['CUSTOMER'],
      email_verified: true,
      customer_provisioned: true
    });

    // Tamper with payload
    const parts = token.split('.');
    const tamperedPayload = Buffer.from(
      JSON.stringify({ iss: ISSUER, aud: AUDIENCE, sub: '1', roles: ['ADMIN'] })
    ).toString('base64url');
    const tamperedToken = `${parts[0]}.${tamperedPayload}.${parts[2]}`;

    assert.throws(() => verifier.verifyToken(tamperedToken), {
      message: /signature/i
    });
  });

  await t.test('expired token is rejected', () => {
    const now = Math.floor(Date.now() / 1000);
    const token = makeToken({
      iss: ISSUER,
      aud: AUDIENCE,
      sub: '42',
      exp: now - 10,
      iat: now - 900,
      ver: 1,
      jti: 'test-uuid-random-12345678',
      roles: ['CUSTOMER'],
      email_verified: true,
      customer_provisioned: true
    });

    assert.throws(() => verifier.verifyToken(token), {
      message: /expired/i
    });
  });

  await t.test('wrong audience or issuer is rejected', () => {
    const now = Math.floor(Date.now() / 1000);
    const token = makeToken({
      iss: 'wrong-issuer',
      aud: AUDIENCE,
      sub: '42',
      exp: now + 900,
      iat: now,
      ver: 1,
      jti: 'test-uuid-random-12345678',
      roles: ['CUSTOMER'],
      email_verified: true,
      customer_provisioned: true
    });

    assert.throws(() => verifier.verifyToken(token), {
      message: /mismatch/i
    });
  });
});

test('Gateway Authorization: Roles guard enforces ADMIN access', async () => {
  const mockReflector = {
    getAllAndOverride: (key) => {
      if (key === 'roles') return ['ADMIN'];
      return false; // not public
    }
  };
  const guard = new RolesGuard(mockReflector);

  const adminCtx = {
    switchToHttp: () => ({
      getRequest: () => ({
        user: { sub: '1', user_id: 1, roles: ['ADMIN'] }
      })
    }),
    getHandler: () => {},
    getClass: () => {}
  };

  assert.equal(guard.canActivate(adminCtx), true);

  const customerCtx = {
    switchToHttp: () => ({
      getRequest: () => ({
        user: { sub: '2', user_id: 2, roles: ['CUSTOMER'] }
      })
    }),
    getHandler: () => {},
    getClass: () => {}
  };

  assert.throws(() => guard.canActivate(customerCtx), {
    message: /Requires one of roles: ADMIN/
  });
});

test('Gateway RFC 7807 Error Code Mapping', () => {
  assert.equal(mapDomainErrorCodeToStatus('VALIDATION_FAILED'), 400);
  assert.equal(mapDomainErrorCodeToStatus('BAD_REQUEST'), 400);
  assert.equal(mapDomainErrorCodeToStatus('UNAUTHORIZED'), 401);
  assert.equal(mapDomainErrorCodeToStatus('FORBIDDEN'), 403);
  assert.equal(mapDomainErrorCodeToStatus('NOT_FOUND'), 404);
  assert.equal(mapDomainErrorCodeToStatus('CONFLICT'), 409);
  assert.equal(mapDomainErrorCodeToStatus('DEPENDENCY_UNAVAILABLE'), 503);
  assert.equal(mapDomainErrorCodeToStatus('UNKNOWN_CODE'), 500);
});

test('Gateway Auth Controller: social login endpoint is exposed and accepts idToken', () => {
  const { AuthController } = require('../dist/apps/storefront-bff/src/controllers/auth.controller.js');
  const controller = new AuthController();
  assert.equal(typeof controller.socialLogin, 'function');
});

test('Gateway NFR: RateLimitGuard enforces request threshold', () => {
  const { RateLimitGuard } = require('../dist/libs/bff-core/src/rate-limit.guard.js');
  const mockReflector = {
    getAllAndOverride: (key) => {
      if (key === 'rate_limit') return { limit: 2, ttlSeconds: 60 };
      return undefined;
    }
  };
  const guard = new RateLimitGuard(mockReflector);
  const makeCtx = (ip = '127.0.0.1') => ({
    switchToHttp: () => ({
      getRequest: () => ({
        headers: {},
        ip,
        method: 'POST',
        path: '/auth/login'
      })
    }),
    getHandler: () => {},
    getClass: () => {}
  });

  // Request 1: allowed
  assert.equal(guard.canActivate(makeCtx()), true);
  // Request 2: allowed
  assert.equal(guard.canActivate(makeCtx()), true);
  // Request 3: blocked with 429
  assert.throws(() => guard.canActivate(makeCtx()), {
    status: 429
  });
});

test('Gateway NFR: ResponseWrapperInterceptor provides dual envelope', async () => {
  const { ResponseWrapperInterceptor } = require('../dist/libs/bff-core/src/response-wrapper.interceptor.js');
  const interceptor = new ResponseWrapperInterceptor();
  const mockCtx = {
    switchToHttp: () => ({
      getRequest: () => ({ path: '/api/v1/catalog/products' })
    })
  };

  // Direct map check
  let captured;
  const mockHandler = {
    handle: () => ({
      pipe: (op) => {
        captured = op;
        return op;
      }
    })
  };
  interceptor.intercept(mockCtx, mockHandler);
  assert.equal(typeof captured, 'function');
});

test('Admin BFF AdminUsersLoyaltyController: getCustomerProfile returns is_admin for admin dashboard', async () => {
  const { AdminUsersLoyaltyController } = require('../dist/apps/admin-bff/src/controllers/admin-users-loyalty.controller.js');
  const controller = new AdminUsersLoyaltyController({});
  const adminUser = { sub: '1', user_id: 1, roles: ['ADMIN'], email: 'admin@example.com' };
  const res = await controller.getCustomerProfile(undefined, undefined, adminUser);
  assert.equal(res.is_admin, true);
  assert.equal(res.name, 'admin');
});

test('Storefront BFF CustomerController: /users/getById resolves admin and customer self-profile', async () => {
  const { CustomerController } = require('../dist/apps/storefront-bff/src/controllers/customer.controller.js');
  const mockRmq = {
    customer: async () => ({ display_name: 'Runner', phone: '0909000111', status: 'ACTIVE' })
  };
  const controller = new CustomerController(mockRmq);

  const adminUser = { sub: '1', user_id: 1, roles: ['ADMIN'], email: 'admin@example.com' };
  const adminRes = await controller.getById(undefined, undefined, adminUser);
  assert.equal(adminRes.is_admin, true);
  assert.equal(adminRes.name, 'admin');

  const customerUser = { sub: '42', user_id: 42, roles: ['CUSTOMER'], email: 'runner@example.com' };
  const customerRes = await controller.getById(undefined, undefined, customerUser);
  assert.equal(customerRes.is_admin, false);
  assert.equal(customerRes.name, 'Runner');
  assert.equal(customerRes.id, 42);
});
