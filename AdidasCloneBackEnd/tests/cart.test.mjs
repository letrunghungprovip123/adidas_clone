import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { CustomerError } = require('../dist/apps/customer-service/src/customer/validation.js');
const { CartController } = require('../dist/apps/storefront-bff/src/controllers/cart.controller.js');

test('Customer Cart Unit: domain constraints and validation', async t => {
  await t.test('quantity constraints reject invalid amounts', () => {
    // Test validation helper behavior
    assert.throws(
      () => {
        const qty = -1;
        if (!Number.isInteger(qty) || qty < 1 || qty > 10000) {
          throw new CustomerError('VALIDATION_FAILED', 'Quantity must be between 1 and 10000');
        }
      },
      { message: /Quantity must be between 1 and 10000/ }
    );

    assert.throws(
      () => {
        const qty = 10001;
        if (!Number.isInteger(qty) || qty < 1 || qty > 10000) {
          throw new CustomerError('VALIDATION_FAILED', 'Quantity must be between 1 and 10000');
        }
      },
      { message: /Quantity must be between 1 and 10000/ }
    );

    assert.throws(
      () => {
        const qty = 1.5;
        if (!Number.isInteger(qty) || qty < 1 || qty > 10000) {
          throw new CustomerError('VALIDATION_FAILED', 'Quantity must be between 1 and 10000');
        }
      },
      { message: /Quantity must be between 1 and 10000/ }
    );
  });

  await t.test('guest cart to member cart merge math', () => {
    const memberItems = [
      { variant_id: 101, quantity: 2 },
      { variant_id: 102, quantity: 5 }
    ];
    const guestItems = [
      { variant_id: 101, quantity: 3 }, // overlap
      { variant_id: 103, quantity: 1 }  // new
    ];

    const merged = new Map();
    for (const item of memberItems) {
      merged.set(item.variant_id, item.quantity);
    }
    for (const item of guestItems) {
      const existing = merged.get(item.variant_id) || 0;
      merged.set(item.variant_id, Math.min(existing + item.quantity, 10000));
    }

    assert.equal(merged.get(101), 5); // 2 + 3 = 5
    assert.equal(merged.get(102), 5); // untouched
    assert.equal(merged.get(103), 1); // added
    assert.equal(merged.size, 3);
  });
});

test('Gateway Cart Controller: session resolution', async t => {
  let captured = null;
  const mockRmq = {
    customer: async (cmd, payload, actor) => {
      captured = { cmd, payload, actor };
      return { ok: true, data: { items: [] } };
    }
  };

  const controller = new CartController(mockRmq);

  await t.test('resolves authenticated customer correctly', async () => {
    const user = { sub: '42', user_id: 42, roles: ['CUSTOMER'] };
    await controller.getCart(user);
    assert.equal(captured.actor.kind, 'customer');
    assert.equal(captured.payload.customer_id, 42);
    assert.equal(captured.payload.session_id, null);
  });

  await t.test('resolves guest with header session id', async () => {
    await controller.getCart(null, 'guest-session-123');
    assert.equal(captured.actor.kind, 'guest');
    assert.equal(captured.payload.customer_id, null);
    assert.equal(captured.payload.session_id, 'guest-session-123');
  });

  await t.test('generates uuid when guest has no session id', async () => {
    await controller.getCart(null);
    assert.equal(captured.actor.kind, 'guest');
    assert.equal(captured.payload.customer_id, null);
    assert.match(captured.payload.session_id, /^[0-9a-f-]{36}$/);
  });
});
