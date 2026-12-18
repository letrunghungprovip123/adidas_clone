import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createRequire } from 'node:module';
import { of } from 'rxjs';

const require = createRequire(import.meta.url);
const { verifyFirebaseIdToken } = require('../dist/apps/identity-service/src/identity/identity.module.js');
const { OrdersController } = require('../dist/apps/storefront-bff/src/controllers/orders.controller.js');
const { HttpCacheInterceptor } = require('../dist/libs/bff-core/src/http-cache.interceptor.js');
const { CircuitBreaker } = require('../dist/libs/service-clients/src/circuit-breaker.js');
const { ShippingService } = require('../dist/apps/order-service/src/shipping/shipping.service.js');
const { OrderDomainService } = require('../dist/apps/order-service/src/order/order.domain.service.js');

test('Security & NFR Hardening Verification Suite', async t => {
  await t.test('[C-01] verifyFirebaseIdToken validates RS256 signature and rejects forged tokens', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const { privateKey: wrongPrivateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const projectId = 'airbnb-app-5c057';
    const kid = 'test-firebase-kid-1';
    const now = Math.floor(Date.now() / 1000);

    const makeJwt = (payload, signingKey = privateKey, headerOverride) => {
      const h = Buffer.from(JSON.stringify(headerOverride || { alg: 'RS256', typ: 'JWT', kid })).toString('base64url');
      const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
      const s = sign('RSA-SHA256', Buffer.from(`${h}.${p}`), signingKey).toString('base64url');
      return `${h}.${p}.${s}`;
    };

    const resolver = (k) => (k === kid ? publicKey : null);

    // 1. Valid Firebase token passes
    const validToken = makeJwt({
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'firebase-uid-123',
      exp: now + 3600,
      iat: now - 10,
      email: 'Customer@Nike.VN',
      email_verified: true
    });
    const verified = await verifyFirebaseIdToken(validToken, { projectId, keyResolver: resolver });
    assert.equal(verified.email, 'customer@nike.vn');
    assert.equal(verified.email_verified, true);

    // 2. Forged signature (wrong key / tampered payload) is rejected
    const forgedToken = makeJwt(
      {
        aud: projectId,
        iss: `https://securetoken.google.com/${projectId}`,
        sub: 'attacker',
        exp: now + 3600,
        iat: now - 10,
        email: 'admin@nike.local',
        email_verified: true
      },
      wrongPrivateKey
    );
    await assert.rejects(
      () => verifyFirebaseIdToken(forgedToken, { projectId, keyResolver: resolver }),
      /signature/i
    );

    // 3. Unverified email is rejected
    const unverifiedEmailToken = makeJwt({
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'uid-456',
      exp: now + 3600,
      iat: now - 10,
      email: 'victim@nike.vn',
      email_verified: false
    });
    await assert.rejects(
      () => verifyFirebaseIdToken(unverifiedEmailToken, { projectId, keyResolver: resolver }),
      /verified/i
    );

    // 4. alg=none attack is rejected
    const noneToken = makeJwt(
      {
        aud: projectId,
        iss: `https://securetoken.google.com/${projectId}`,
        sub: 'uid-789',
        exp: now + 3600,
        iat: now - 10,
        email: 'admin@nike.local',
        email_verified: true
      },
      privateKey,
      { alg: 'none', kid }
    );
    await assert.rejects(
      () => verifyFirebaseIdToken(noneToken, { projectId, keyResolver: resolver }),
      /algorithm/i
    );
  });

  await t.test('[C-02 & H-03] OrdersController blocks customer_id IDOR and enforces authoritative paymentIntent', async () => {
    const calls = [];
    const mockRmq = {
      order: async (cmd, payload, actor) => {
        calls.push({ svc: 'order', cmd, payload, actor });
        if (cmd === 'order.payment-quote.get.v1') {
          return {
            order_id: payload.order_id,
            checkout_ref: 'chk_auth_1',
            customer_id: 42,
            currency: 'VND',
            payable_minor: 2500000,
            status: 'PENDING_PAYMENT'
          };
        }
        return { ok: true };
      },
      payment: async (cmd, payload, actor) => {
        calls.push({ svc: 'payment', cmd, payload, actor });
        return { id: 'pi_1', amount_minor: payload.amount_minor };
      }
    };

    const ctrl = new OrdersController(mockRmq);

    // Unauthenticated attacker tries to spoof customer_id = 42
    await ctrl.checkout({ customer_id: 42, points_to_use: 50000, items: [] }, null);
    assert.equal(calls[0].payload.customer_id, null);
    assert.equal(calls[0].actor.kind, 'guest');

    // Attacker (user_id 99) tries to initiate payment for victim's order (customer_id 42)
    await assert.rejects(
      () => ctrl.paymentIntent({ order_id: 100, amount: 1 }, { user_id: 99, roles: ['CUSTOMER'] }),
      /not authorized/i
    );

    // Legitimate owner (user_id 42) calls paymentIntent with tampered amount=1 -> server uses 2500000
    calls.length = 0;
    const piRes = await ctrl.paymentIntent({ order_id: 100, amount: 1 }, { user_id: 42, roles: ['CUSTOMER'] });
    assert.equal(piRes.amount_minor, 2500000);

    // Guest order paymentIntent MUST provide matching checkout_ref
    const guestRmq = {
      order: async (cmd, payload) => {
        if (cmd === 'order.payment-quote.get.v1') {
          return {
            order_id: payload.order_id,
            checkout_ref: 'NK-8F3A-9C2D-4B1E',
            customer_id: null,
            currency: 'VND',
            payable_minor: 1800000,
            status: 'PENDING_PAYMENT'
          };
        }
        return { ok: true };
      },
      payment: async (_cmd, payload) => ({ id: 'pi_guest_1', amount_minor: payload.amount_minor })
    };
    const guestCtrl = new OrdersController(guestRmq);
    await assert.rejects(
      () => guestCtrl.paymentIntent({ order_id: 101 }, null),
      /checkout_ref/i
    );
    await assert.rejects(
      () => guestCtrl.paymentIntent({ order_id: 101, checkout_ref: 'NK-WRONG-REF' }, null),
      /checkout_ref/i
    );
    const guestPi = await guestCtrl.paymentIntent({ order_id: 101, checkout_ref: 'NK-8F3A-9C2D-4B1E' }, null);
    assert.equal(guestPi.amount_minor, 1800000);
  });

  await t.test('[C-04] Guest order lookup masks PII without checkout_ref and guest-cancel/returns block ID guessing & Member cross-over', async () => {
    const guestRow = {
      id: '114',
      checkout_ref: 'NK-8F3A-9C2D-4B1E',
      idempotency_key: 'idem-114',
      request_hash: 'hash-114',
      customer_id: null,
      contact_email: 'guest.buyer@gmail.com',
      currency: 'VND',
      subtotal_minor: '2500000',
      discount_minor: '0',
      loyalty_points_used: 0,
      loyalty_discount_minor: '0',
      shipping_fee_minor: '30000',
      carrier_fee_minor: '30000',
      free_shipping_applied: false,
      payable_minor: '2530000',
      coupon_code: null,
      coupon_id: null,
      payment_method: 'COD',
      status: 'CONFIRMED',
      saga_status: 'COMPLETED',
      inventory_reservation_id: null,
      inventory_hold_status: 'COMMITTED',
      promotion_hold_id: null,
      promotion_hold_status: 'NONE',
      loyalty_hold_id: null,
      loyalty_hold_status: 'NONE',
      payment_intent_id: null,
      provider_intent_id: null,
      payment_client_secret: 'pi_secret_should_never_leak',
      payment_status: 'SUCCEEDED',
      shipping_address_id: null,
      shipping_address_snapshot: {
        receiver_name: 'Nguyen Van Hung',
        phone: '0901234567',
        address_line: '19 Nguyen Huu Tho',
        district: 'Quan 7',
        city: 'TP HCM'
      },
      carrier: 'GHN',
      tracking_number: 'GHN000114',
      shipment_status: 'CREATED',
      expected_delivery_at: null,
      loyalty_points_earned: 0,
      loyalty_earn_status: 'NONE',
      return_status: 'NONE',
      cancel_reason: null,
      expires_at: null,
      confirmed_at: new Date(),
      shipped_at: null,
      delivered_at: null,
      cancelled_at: null,
      version: '1',
      created_at: new Date(),
      updated_at: new Date()
    };
    const memberRow = {
      ...guestRow,
      id: '115',
      checkout_ref: 'NK-AAAA-BBBB-CCCC',
      customer_id: '42',
      contact_email: 'member.owner@gmail.com'
    };

    const mockDb = {
      query: async (sql, params = []) => {
        if (sql.includes('FROM orders WHERE id=$1')) {
          const id = Number(params[0]);
          const row = id === 114 ? guestRow : id === 115 ? memberRow : null;
          return { rowCount: row ? 1 : 0, rows: row ? [row] : [] };
        }
        if (sql.includes('LOWER(checkout_ref)=LOWER($1)')) {
          const q = String(params[0] || '').toLowerCase();
          const row = q === guestRow.checkout_ref.toLowerCase() ? guestRow : q === memberRow.checkout_ref.toLowerCase() ? memberRow : null;
          return { rowCount: row ? 1 : 0, rows: row ? [row] : [] };
        }
        return { rowCount: 0, rows: [] };
      }
    };

    const orderSvc = new OrderDomainService(mockDb, {}, {});

    // 1. Lookup by sequential AD-114 + email returns masked PII and hides checkout_ref (cannot escalate to cancel!)
    const readOnly = await orderSvc.lookupOrder({ order_code: 'AD-114', email_or_phone: 'guest.buyer@gmail.com' });
    assert.equal(readOnly.checkout_ref, null);
    assert.equal(readOnly.payment_client_secret, null);
    assert.equal(readOnly.can_guest_manage, false);
    assert.equal(readOnly.pii_masked, true);
    assert.ok(readOnly.shipping_address.phone.includes('****'));
    assert.ok(readOnly.contact_email.includes('***'));

    // 2. Lookup by secret checkout_ref + email unlocks full guest management
    const unlocked = await orderSvc.lookupOrder({ order_code: 'NK-8F3A-9C2D-4B1E', email_or_phone: 'guest.buyer@gmail.com' });
    assert.equal(unlocked.checkout_ref, 'NK-8F3A-9C2D-4B1E');
    assert.equal(unlocked.can_guest_manage, true);
    assert.equal(unlocked.pii_masked, false);
    assert.equal(unlocked.shipping_address.phone, '0901234567');

    // 3. Attacker who knows AD-114 + victim email CANNOT guest-cancel without checkout_ref
    await assert.rejects(
      () => orderSvc.guestCancelOrder({ order_id: '114', email_or_phone: 'guest.buyer@gmail.com' }),
      /Mã bảo mật đơn hàng/
    );

    // 4. Attacker CANNOT guest-cancel a Member order even with checkout_ref + email
    await assert.rejects(
      () => orderSvc.guestCancelOrder({ order_id: '115', checkout_ref: 'NK-AAAA-BBBB-CCCC', email_or_phone: 'member.owner@gmail.com' }),
      /tài khoản thành viên/
    );

    // 5. Attacker CANNOT submit guest-return on a Member order or Guest order without checkout_ref
    await assert.rejects(
      () => orderSvc.guestCreateReturnRequest({ order_id: '114', email_or_phone: 'guest.buyer@gmail.com' }),
      /Mã bảo mật đơn hàng/
    );
    await assert.rejects(
      () => orderSvc.guestCreateReturnRequest({ order_id: '115', checkout_ref: 'NK-AAAA-BBBB-CCCC', email_or_phone: 'member.owner@gmail.com' }),
      /tài khoản thành viên/
    );
  });

  await t.test('[C-03] ShippingService.acceptWebhook fails closed when webhook_secret is missing', () => {
    const svc = new ShippingService(
      { name: 'MOCK' },
      {
        provider: 'mock',
        environment: 'sandbox',
        ghn: {},
        parcel: {},
        free_ship_threshold_vnd: 5000000,
        fallback_fee_vnd: 30000,
        webhook_secret: null
      }
    );
    assert.throws(
      () => svc.acceptWebhook('any-token', { OrderCode: 'GHN000001', Status: 'delivered' }),
      /rejected|not configured/i
    );
  });

  await t.test('[H-01] HttpCacheInterceptor bypasses all private/alias/authenticated routes', async () => {
    const mockReflector = { getAllAndOverride: () => undefined };
    let redisSets = 0;
    const mockRedis = {
      isReady: () => true,
      get: async () => null,
      set: async () => {
        redisSets++;
        return true;
      }
    };
    const interceptor = new HttpCacheInterceptor(mockReflector, mockRedis);

    const sensitiveCases = [
      { path: '/cart', headers: {} },
      { path: '/orders', headers: {} },
      { path: '/orders/all-orders', headers: {} },
      { path: '/api/v1/admin/orders', headers: {} },
      { path: '/api/v1/admin/users', headers: {} },
      { path: '/loyalty-point/me', headers: {} },
      { path: '/loyalty-point/ledger', headers: {} },
      { path: '/addresses', headers: {} },
      { path: '/favorites', headers: {} },
      { path: '/users/getById', headers: {} },
      { path: '/products', headers: { authorization: 'Bearer some-jwt' } }
    ];

    for (const c of sensitiveCases) {
      const resHeaders = {};
      const ctx = {
        switchToHttp: () => ({
          getRequest: () => ({ method: 'GET', path: c.path, query: {}, headers: c.headers }),
          getResponse: () => ({
            setHeader: (k, v) => {
              resHeaders[k.toLowerCase()] = v;
            }
          })
        }),
        getHandler: () => {},
        getClass: () => {}
      };
      const obs = await interceptor.intercept(ctx, { handle: () => of({ secret: true }) });
      await new Promise(resolve => obs.subscribe({ next: resolve }));
      assert.equal(resHeaders['x-cache'], 'BYPASS', `Expected BYPASS for ${c.path}`);
    }
    assert.equal(redisSets, 0, 'No sensitive route may ever be stored in Redis cache');
  });

  await t.test('[P2] CircuitBreaker transitions CLOSED -> OPEN -> HALF_OPEN -> CLOSED', () => {
    const cb = new CircuitBreaker({ failureThreshold: 2, cooldownMs: 1000 });
    assert.equal(cb.canExecute(1000), true);
    cb.recordFailure(1000);
    assert.equal(cb.getSnapshot().state, 'CLOSED');
    cb.recordFailure(1001);
    assert.equal(cb.getSnapshot().state, 'OPEN');
    assert.equal(cb.canExecute(1500), false);
    assert.equal(cb.canExecute(2100), true);
    assert.equal(cb.getSnapshot().state, 'HALF_OPEN');
    cb.recordSuccess();
    assert.equal(cb.getSnapshot().state, 'CLOSED');
  });
});
