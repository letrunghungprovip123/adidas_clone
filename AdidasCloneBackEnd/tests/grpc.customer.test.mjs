import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const protoLoader = require('@grpc/proto-loader');
const grpc = require('@grpc/grpc-js');

const { CustomerGrpcController } = require('../dist/apps/customer-service/src/customer/customer.grpc.controller.js');
const { CustomerGrpcClient } = require('../dist/libs/service-clients/src/customer-grpc.client.js');
const { COMMANDS } = require('../dist/libs/contracts/src/index.js');

test('gRPC Milestone 2: Customer & Cart Proto schema & Controller validation', async t => {
  await t.test('customer.proto loads cleanly with all RPC definitions', () => {
    const protoPath = join(process.cwd(), 'libs/contracts/proto/customer.proto');
    const packageDefinition = protoLoader.loadSync(protoPath, {
      keepCase: true,
      longs: String,
      enums: String,
      defaults: true,
      oneofs: true
    });
    const loadedPackage = grpc.loadPackageDefinition(packageDefinition);

    assert.ok(loadedPackage.adidas);
    assert.ok(loadedPackage.adidas.customer);
    assert.ok(loadedPackage.adidas.customer.v1);
    assert.ok(loadedPackage.adidas.customer.v1.CustomerGrpcService);
  });

  await t.test('CustomerGrpcController handles cart & profile operations with authentication', async () => {
    // 32-character internal token
    const testToken = 'test-internal-token-with-at-least-32-chars-long';
    process.env.V2_CUSTOMER_INTERNAL_TOKEN = testToken;

    const mockCustomerService = {
      cartGet: async (customerId) => ({
        items: [{ variant_id: 101, quantity: 2, updated_at: new Date() }],
        total_items: 1,
        total_quantity: 2
      }),
      cartItemAdd: async (customerId, variantId, quantity) => ({
        items: [{ variant_id: variantId, quantity, updated_at: new Date() }]
      }),
      profile: async (customerId) => ({
        id: customerId,
        email: 'test@adidas.vn',
        first_name: 'Test',
        last_name: 'User'
      }),
      addresses: async (customerId) => [
        { id: 1, customer_id: customerId, city: 'TP HCM' }
      ]
    };

    const controller = new CustomerGrpcController(mockCustomerService);

    // 1. Authenticated customer gets cart
    const cartRes = await controller.getCart({
      customer_id: 42,
      actor: { kind: 'customer', subject_id: '42' },
      internal_token: testToken
    });
    assert.equal(cartRes.ok, true);
    const cartData = JSON.parse(cartRes.data_json);
    assert.equal(cartData.total_items, 1);
    assert.equal(cartData.items[0].variant_id, 101);

    // 2. Guest cart returns empty items list
    const guestCartRes = await controller.getCart({
      actor: { kind: 'guest', subject_id: 'guest-session-1' },
      internal_token: testToken
    });
    assert.equal(guestCartRes.ok, true);
    const guestCartData = JSON.parse(guestCartRes.data_json);
    assert.equal(guestCartData.total_items, 0);

    // 3. Unauthorized access (wrong token) is rejected
    const badTokenRes = await controller.getCart({
      customer_id: 42,
      actor: { kind: 'customer', subject_id: '42' },
      internal_token: 'wrong-token'
    });
    assert.equal(badTokenRes.ok, false);
    assert.equal(badTokenRes.error_code, 'UNAUTHORIZED');

    // 4. Accessing another customer account is forbidden
    const forbiddenRes = await controller.getCart({
      customer_id: 99,
      actor: { kind: 'customer', subject_id: '42' },
      internal_token: testToken
    });
    assert.equal(forbiddenRes.ok, false);
    assert.equal(forbiddenRes.error_code, 'FORBIDDEN');

    // 5. Profile retrieval
    const profileRes = await controller.getProfile({
      customer_id: 42,
      actor: { kind: 'customer', subject_id: '42' },
      internal_token: testToken
    });
    assert.equal(profileRes.ok, true);
    const profileData = JSON.parse(profileRes.data_json);
    assert.equal(profileData.email, 'test@adidas.vn');
  });

  await t.test('CustomerGrpcClient canHandle identifies all cart and customer commands', () => {
    const client = new CustomerGrpcClient();

    // Before service attachment
    assert.equal(client.canHandle(COMMANDS.customerCartGet), false);

    // Attach mock service
    client.service = {
      getCart: () => {},
      addCartItem: () => {},
      getProfile: () => {},
      listAddresses: () => {}
    };

    assert.equal(client.canHandle(COMMANDS.customerCartGet), true);
    assert.equal(client.canHandle(COMMANDS.customerCartItemAdd), true);
    assert.equal(client.canHandle(COMMANDS.customerCartItemUpdate), true);
    assert.equal(client.canHandle(COMMANDS.customerProfileGet), true);
    assert.equal(client.canHandle(COMMANDS.customerAddressList), true);
    assert.equal(client.canHandle(COMMANDS.customerLoyaltyBalanceGet), true);
    // Non-customer command must not be handled
    assert.equal(client.canHandle(COMMANDS.catalogProductGet), false);
  });
});
