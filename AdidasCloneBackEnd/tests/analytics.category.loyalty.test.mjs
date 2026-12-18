import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { OrderDomainService } = require('../dist/apps/order-service/src/order/order.domain.service.js');
const { CatalogService } = require('../dist/apps/catalog-service/src/catalog/catalog.service.js');
const { AdminUsersLoyaltyController } = require('../dist/apps/admin-bff/src/controllers/admin-users-loyalty.controller.js');
const { AdminCatalogController } = require('../dist/apps/admin-bff/src/controllers/admin-catalog.controller.js');
const { COMMANDS } = require('../dist/libs/contracts/src/index.js');

test('Item #1: SQL Analytics, Category Management & Admin Loyalty Wallet Suite', async t => {
  await t.test('[1A] OrderDomainService.getAnalyticsSummary computes KPIs, PoP growth, payment split, and Top 5 products accurately', async () => {
    const queries = [];
    const mockDb = {
      query: async (sql, params) => {
        queries.push({ sql, params });
        if (sql.includes('prev_net_revenue_minor')) {
          return {
            rows: [
              {
                net_revenue_minor: '15000000',
                gross_revenue_minor: '18000000',
                discount_total_minor: '2000000',
                loyalty_discount_minor: '1500000',
                loyalty_points_used: '1500',
                loyalty_points_earned: '150',
                shipping_total_minor: '500000',
                total_orders: 12,
                valid_orders: 10,
                delivered_orders: 8,
                in_transit_orders: 2,
                processing_orders: 0,
                pending_payment_orders: 0,
                cancelled_orders: 2,
                expired_orders: 0,
                prev_net_revenue_minor: '10000000',
                prev_total_orders: 8,
                prev_valid_orders: 7
              }
            ]
          };
        }
        if (sql.includes('generate_series')) {
          return {
            rows: [
              {
                bucket_key: '2026-11-20',
                label: '20/11',
                net_revenue_minor: '6000000',
                gross_revenue_minor: '7000000',
                orders_count: 5,
                valid_orders_count: 4,
                delivered_count: 3
              },
              {
                bucket_key: '2026-11-21',
                label: '21/11',
                net_revenue_minor: '9000000',
                gross_revenue_minor: '11000000',
                orders_count: 7,
                valid_orders_count: 6,
                delivered_count: 5
              }
            ]
          };
        }
        if (sql.includes('GROUP BY o.status')) {
          return {
            rows: [
              { status: 'DELIVERED', count: 8, amount_minor: '12000000' },
              { status: 'SHIPPED', count: 2, amount_minor: '3000000' },
              { status: 'CANCELLED', count: 2, amount_minor: '2500000' }
            ]
          };
        }
        if (sql.includes('GROUP BY o.payment_method')) {
          return {
            rows: [
              {
                payment_method: 'CARD',
                orders_count: 7,
                valid_orders_count: 6,
                net_revenue_minor: '9000000'
              },
              {
                payment_method: 'COD',
                orders_count: 5,
                valid_orders_count: 4,
                net_revenue_minor: '6000000'
              }
            ]
          };
        }
        if (sql.includes('FROM order_items oi')) {
          return {
            rows: [
              {
                product_id: '101',
                product_name: 'Nike Air Zoom Alphafly 3',
                sku: 'NK-ALPHA-3-42',
                units_sold: 6,
                revenue_minor: '10800000',
                order_count: 5
              },
              {
                product_id: '102',
                product_name: 'Nike Dunk Low Retro',
                sku: 'NK-DUNK-BW-41',
                units_sold: 4,
                revenue_minor: '7200000',
                order_count: 4
              }
            ]
          };
        }
        return { rows: [] };
      }
    };

    const svc = new OrderDomainService(mockDb, {}, {});
    const summary = await svc.getAnalyticsSummary({ range: '7d' });

    assert.equal(summary.range, '7d');
    assert.equal(queries.length, 5, 'Should execute 5 parallel SQL aggregation queries');
    assert.equal(summary.kpis.net_revenue_minor, 15000000);
    assert.equal(summary.kpis.gross_revenue_minor, 18000000);
    assert.equal(summary.kpis.aov_minor, 1500000); // 15,000,000 / 10 valid orders
    assert.equal(summary.kpis.fulfillment_rate, 80); // 8 delivered / (8 delivered + 2 cancelled) * 100
    assert.equal(summary.kpis.revenue_growth_pct, 50); // (15M - 10M) / 10M * 100
    assert.equal(summary.kpis.orders_growth_pct, 50); // (12 - 8) / 8 * 100

    assert.equal(summary.time_series.length, 2);
    assert.equal(summary.payment_method_split.length, 2);
    const cardSplit = summary.payment_method_split.find(x => x.payment_method === 'CARD');
    const codSplit = summary.payment_method_split.find(x => x.payment_method === 'COD');
    assert.equal(cardSplit.share_pct, 60);
    assert.equal(codSplit.share_pct, 40);

    assert.equal(summary.top_products.length, 2);
    assert.equal(summary.top_products[0].rank, 1);
    assert.equal(summary.top_products[0].product_name, 'Nike Air Zoom Alphafly 3');
    assert.equal(summary.top_products[0].revenue_share_pct, 60); // 10.8M / 18M GMV
  });

  await t.test('[1B] CatalogService categories(includeInactive), updateCategory, and duplicate slug conflict protection', async () => {
    const categoriesStore = [
      { id: 1, name: 'Running', slug: 'running', description: 'Running shoes', status: 'ACTIVE' },
      { id: 2, name: 'Basketball', slug: 'basketball', description: 'Court shoes', status: 'INACTIVE' }
    ];
    const opsStore = new Map();

    const mockClient = {
      query: async (sql, params = []) => {
        if (sql.includes('INSERT INTO catalog_operations')) {
          const [key, hash] = params;
          if (opsStore.has(key)) return { rowCount: 0, rows: [] };
          opsStore.set(key, { request_hash: hash, result: null });
          return { rowCount: 1, rows: [{ operation_key: key }] };
        }
        if (sql.includes('SELECT request_hash,result FROM catalog_operations')) {
          const entry = opsStore.get(params[0]);
          return { rowCount: entry ? 1 : 0, rows: entry ? [entry] : [] };
        }
        if (sql.includes('UPDATE catalog_operations SET result=$2')) {
          const entry = opsStore.get(params[0]);
          if (entry) entry.result = JSON.parse(params[1]);
          return { rowCount: 1, rows: [] };
        }
        if (sql.includes('SELECT * FROM catalog_categories WHERE id=$1 FOR UPDATE')) {
          const found = categoriesStore.find(c => c.id === params[0]);
          return { rowCount: found ? 1 : 0, rows: found ? [found] : [] };
        }
        if (sql.includes('SELECT id FROM catalog_categories WHERE slug=$1 AND id!=$2')) {
          const dup = categoriesStore.find(c => c.slug === params[0] && c.id !== params[1]);
          return { rowCount: dup ? 1 : 0, rows: dup ? [dup] : [] };
        }
        if (sql.startsWith('UPDATE catalog_categories SET ')) {
          const id = params[params.length - 1];
          const target = categoriesStore.find(c => c.id === id);
          target.name = params[0];
          target.slug = params[1];
          target.description = params[2];
          return { rowCount: 1, rows: [target] };
        }
        if (sql.includes('FROM catalog_products') && sql.includes('WHERE category_id=$1')) {
          return { rowCount: 1, rows: [{ product_count: 5, published_count: 3 }] };
        }
        return { rowCount: 0, rows: [] };
      }
    };

    const mockDb = {
      query: async (sql, params = []) => {
        if (sql.includes('FROM catalog_categories c')) {
          const includeInactive = params[0] === true;
          const rows = categoriesStore
            .filter(c => includeInactive || c.status === 'ACTIVE')
            .map(c => ({ ...c, product_count: 4, published_count: 2 }));
          return { rowCount: rows.length, rows };
        }
        return { rowCount: 0, rows: [] };
      },
      transaction: async fn => fn(mockClient)
    };

    const svc = new CatalogService(mockDb);

    // 1. Public vs Admin categories
    const publicCats = await svc.categories(false);
    assert.equal(publicCats.length, 1);
    const adminCats = await svc.categories(true);
    assert.equal(adminCats.length, 2);
    assert.equal(adminCats[0].product_count, 4);

    // 2. Update category succeeds and is idempotent
    const updated = await svc.updateCategory(
      1,
      { name: 'Nike Running Pro', slug: 'nike-running-pro', description: 'Elite marathon footwear' },
      'idem-cat-upd-1'
    );
    assert.equal(updated.name, 'Nike Running Pro');
    assert.equal(updated.slug, 'nike-running-pro');
    assert.equal(updated.product_count, 5);
    assert.equal(updated.published_count, 3);

    // 3. Duplicate slug throws CONFLICT
    await assert.rejects(
      () => svc.updateCategory(1, { slug: 'basketball' }, 'idem-cat-upd-dup'),
      err => err.code === 'CONFLICT'
    );
  });

  await t.test('[1B] AdminCatalogController invalidates Redis category cache on category mutations', async () => {
    const invalidatedPatterns = [];
    const mockRmq = {
      catalog: async (cmd, payload) => ({ cmd, payload })
    };
    const mockRedis = {
      isReady: () => true,
      delPattern: async pattern => {
        invalidatedPatterns.push(pattern);
        return 1;
      }
    };

    const ctrl = new AdminCatalogController(mockRmq, mockRedis);
    const adminUser = { user_id: 1, roles: ['ADMIN'] };

    await ctrl.createCategory({ name: 'Jordan', slug: 'jordan' }, adminUser, 'k1');
    await ctrl.updateCategory('2', { name: 'Jordan Retro', slug: 'jordan-retro' }, adminUser, 'k2');
    await ctrl.setCategoryStatus('2', { status: 'INACTIVE' }, adminUser, 'k3');

    assert.equal(invalidatedPatterns.length, 3);
    assert.ok(invalidatedPatterns.every(p => p === 'cache:http:*categories*'));
  });

  await t.test('[1C] AdminUsersLoyaltyController Loyalty Wallet computes Nike Member tiers and enforces audit reason on adjustments', async () => {
    const rmqCalls = [];
    let currentPosted = 2400;
    const ledgerRows = [
      {
        id: 'led-1',
        entry_kind: 'EARN',
        delta_points: 2400,
        source_type: 'ORDER',
        source_ref: '1001',
        reason: 'Earned from delivered order #1001',
        created_at: new Date().toISOString()
      }
    ];

    const mockRmq = {
      customer: async (cmd, payload) => {
        rmqCalls.push({ cmd, payload });
        if (cmd === COMMANDS.customerProfileEnsure) {
          return { customer_id: payload.customer_id };
        }
        if (cmd === COMMANDS.customerLoyaltyBalanceGet) {
          return {
            customer_id: payload.customer_id,
            posted_points: String(currentPosted),
            reserved_points: '100',
            available_points: String(currentPosted - 100),
            version: '2'
          };
        }
        if (cmd === COMMANDS.customerLoyaltyLedgerGet) {
          return { data: ledgerRows, page: 1, limit: 50 };
        }
        if (cmd === COMMANDS.customerLoyaltyAdjust) {
          currentPosted += payload.delta_points;
          ledgerRows.unshift({
            id: 'led-2',
            entry_kind: payload.delta_points > 0 ? 'EARN' : 'ADJUSTMENT',
            delta_points: payload.delta_points,
            source_type: payload.source_type,
            source_ref: payload.source_ref,
            reason: payload.reason,
            created_at: new Date().toISOString()
          });
          return { customer_id: payload.customer_id, posted_points: String(currentPosted) };
        }
        return {};
      },
      order: async () => ({})
    };

    const ctrl = new AdminUsersLoyaltyController(mockRmq);
    const adminUser = { user_id: 99, roles: ['ADMIN'] };

    // 1. Inspect wallet -> 2400 posted points = Nike Gold (threshold 2000..5000)
    const wallet = await ctrl.getCustomerLoyaltyWallet('42', '1', '50', adminUser);
    assert.equal(wallet.balance.posted_points, 2400);
    assert.equal(wallet.balance.available_points, 2300);
    assert.equal(wallet.balance.tier_code, 'GOLD');
    assert.equal(wallet.balance.tier_name, 'Nike Gold');
    assert.equal(wallet.balance.next_tier_name, 'Nike Platinum');
    assert.equal(wallet.balance.points_to_next_tier, 2600);

    // 2. Reject invalid adjustment (0 points or short reason < 5 chars)
    await assert.rejects(
      () => ctrl.adjustCustomerLoyaltyPoints('42', { delta_points: 0, reason: 'Valid reason' }, adminUser),
      /khác 0/i
    );
    await assert.rejects(
      () => ctrl.adjustCustomerLoyaltyPoints('42', { delta_points: 100, reason: 'abc' }, adminUser),
      /5 đến 220 ký tự/i
    );

    // 3. Valid CSKH adjustment (+3000 pts -> upgrades customer to Nike Platinum!)
    const adjusted = await ctrl.adjustCustomerLoyaltyPoints(
      '42',
      { delta_points: 3000, reason: 'Đền bù sự cố giao hàng trễ đơn #NK-1024' },
      adminUser,
      'idem-cskh-1'
    );
    assert.equal(adjusted.ok, true);
    assert.equal(adjusted.balance.posted_points, 5400);
    assert.equal(adjusted.balance.tier_code, 'PLATINUM');
    assert.equal(adjusted.ledger.length, 2);
    assert.match(adjusted.ledger[0].reason, /^\[Admin #99\] Đền bù sự cố/);
  });
});
