import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';

import { recommendNikeSize } from '../dist/apps/ai-assistant-service/src/ai/size-advisor.js';
import { NikeAiToolsRegistry } from '../dist/apps/ai-assistant-service/src/ai/ai-tools.registry.js';
import { AiFallbackService } from '../dist/apps/ai-assistant-service/src/ai/ai-fallback.service.js';
import { NikeAiService } from '../dist/apps/ai-assistant-service/src/ai/nike-ai.service.js';
import { AiController } from '../dist/apps/ai-assistant-service/src/controllers/ai.controller.js';
import { MetricsService } from '../dist/libs/observability/src/metrics.service.js';

function createMockRmq() {
  return {
    async catalog(cmd, payload) {
      if (cmd === 'catalog.product.search.v1') {
        return {
          data: [
            {
              id: 15,
              name: 'Nike Air Force 1',
              base_price_vnd: '2990000.00',
              gender: 'UNISEX',
              brand: 'Nike',
              description: 'Classic Nike Air cushioning sneaker.',
              images: [{ image_url: 'https://static.nike.com/af1.png' }]
            },
            {
              id: 22,
              name: 'Nike Air Zoom Pegasus 40',
              base_price_vnd: '2790000.00',
              gender: 'MEN',
              brand: 'Nike',
              description: 'Responsive running shoe for tempo runs.',
              images: [{ image_url: 'https://static.nike.com/peg40.png' }]
            }
          ]
        };
      }
      if (cmd === 'catalog.product.get.v1') {
        return {
          id: payload.id,
          name: payload.id === 22 ? 'Nike Air Zoom Pegasus 40' : 'Nike Air Force 1',
          base_price_vnd: payload.id === 22 ? '2790000.00' : '2990000.00',
          gender: payload.id === 22 ? 'MEN' : 'UNISEX',
          brand: 'Nike',
          attributes: { material: 'Engineered Mesh', color: 'Black' },
          images: [{ image_url: 'https://static.nike.com/sample.png' }],
          product_variants: [
            { id: 101, size: '41', color: 'Black', available_qty: 5, status: 'ACTIVE' },
            { id: 102, size: '42', color: 'Black', available_qty: 3, status: 'ACTIVE' }
          ]
        };
      }
      return { data: [] };
    },
    async inventory(_cmd, payload) {
      return { variant_id: payload.variant_id, available_qty: 3 };
    },
    async promotion() {
      return {
        data: [
          {
            code: 'NIKE15',
            description: 'Giảm 15% đơn từ 2 triệu',
            discount_type: 'PERCENT',
            percent_bps: 1500,
            min_order_minor: 2000000,
            max_discount_minor: 300000,
            status: 'ACTIVE',
            usage_limit: 100,
            usage_count: 5
          }
        ]
      };
    },
    async order(cmd, _payload, actor) {
      if (cmd === 'order.list.v1') {
        assert.equal(actor.kind, 'customer');
        return {
          data: [
            {
              id: 501,
              order_code: 'ORD-2026-0501',
              status: 'SHIPPING',
              payment_status: 'PAID',
              total_minor: 2990000,
              items: [{ id: 1 }],
              created_at: '2026-11-20T09:00:00Z'
            }
          ]
        };
      }
      return {};
    },
    async customer(cmd, _payload, actor) {
      assert.equal(actor.kind, 'customer');
      if (cmd === 'customer.cart.item.add.v1') {
        return { ok: true };
      }
      return { available_points: 450 };
    }
  };
}

test('recommendNikeSize converts cm accurately and adjusts for wide running foot', () => {
  const regular = recommendNikeSize({ foot_length_cm: 26.5, foot_width: 'regular', sport: 'lifestyle' });
  assert.equal(regular.recommended_eu, 'EU 42');
  assert.equal(regular.recommended_us, 'US 8.5');

  const wideRunner = recommendNikeSize({ foot_length_cm: 26.5, foot_width: 'wide', sport: 'running' });
  assert.equal(wideRunner.recommended_eu, 'EU 42.5');
  assert.equal(wideRunner.recommended_us, 'US 9');

  const womenUs = recommendNikeSize({ foot_length_cm: 24.5, gender: 'WOMEN' });
  assert.equal(womenUs.recommended_eu, 'EU 39');
  assert.equal(womenUs.recommended_us, 'US W 8');
});

test('NikeAiService executes Vercel AI SDK ToolSet with Zod schemas and collects cards + follow_ups', async () => {
  const rmq = createMockRmq();
  const tools = new NikeAiToolsRegistry(rmq);
  const fallback = new AiFallbackService(tools);

  const mockSdkClient = {
    isConfigured: () => true,
    getModel: () => 'gemini-2.5-flash',
    async runAgent({ tools: sdkTools }) {
      assert.ok(sdkTools.search_catalog, 'search_catalog SDK tool must be registered');
      assert.ok(sdkTools.compare_products, 'compare_products SDK tool must be registered');
      assert.ok(sdkTools.recommend_nike_size, 'recommend_nike_size SDK tool must be registered');

      // Execute real Zod-backed Vercel AI SDK tool
      await sdkTools.search_catalog.execute(
        { query: 'Pegasus', price_max: 3000000, size: '42' },
        { toolCallId: 'tc_1', messages: [] }
      );

      return {
        text: 'Mình đề xuất **Nike Air Zoom Pegasus 40** rất êm cho tempo run.\nFOLLOW_UPS: So sánh 2 mẫu đầu tiên | Có mã giảm giá không? | Tư vấn chọn size',
        stepsCount: 2
      };
    }
  };

  const service = new NikeAiService(mockSdkClient, tools, fallback);
  const res = await service.chat(
    { message: 'Tìm giày chạy bộ dưới 3 triệu size 42', history: [], context: {} },
    null
  );

  assert.equal(res.meta.mode, 'gemini');
  assert.equal(res.meta.engine, 'vercel-ai-sdk');
  assert.equal(res.meta.steps, 2);
  assert.equal(res.cards.length, 1);
  assert.equal(res.cards[0].type, 'product_carousel');
  assert.equal(res.cards[0].items.length, 2);
  assert.equal(res.follow_ups.length, 3);
  assert.equal(res.tool_trace[0].tool, 'search_catalog');
  assert.equal(res.tool_trace[0].status, 'ok');
});

test('NikeAiService gracefully falls back to grounded tools when provider throws 429', async () => {
  const rmq = createMockRmq();
  const tools = new NikeAiToolsRegistry(rmq);
  const fallback = new AiFallbackService(tools);

  const failingSdkClient = {
    isConfigured: () => true,
    getModel: () => 'gemini-2.5-flash',
    async runAgent() {
      throw new Error('RESOURCE_EXHAUSTED_429');
    }
  };

  const service = new NikeAiService(failingSdkClient, tools, fallback);
  const res = await service.chat(
    { message: 'Có mã giảm giá nào không?', history: [], context: { cart_subtotal_vnd: 1500000 } },
    null
  );

  assert.equal(res.meta.mode, 'fallback');
  assert.equal(res.meta.engine, 'grounded-fallback');
  assert.equal(res.cards[0].type, 'voucher_list');
  assert.equal(res.cards[0].vouchers[0].code, 'NIKE15');
  assert.equal(res.cards[0].vouchers[0].eligible, false);
  assert.equal(res.cards[0].vouchers[0].shortfall_vnd, 500000);
});

test('NikeAiService enforces JWT gate for orders & compares exact recent_products in multi-turn chat', async () => {
  const rmq = createMockRmq();
  const tools = new NikeAiToolsRegistry(rmq);
  const fallback = new AiFallbackService(tools);
  const unconfiguredClient = { isConfigured: () => false, getModel: () => 'gemini-2.5-flash' };

  const service = new NikeAiService(unconfiguredClient, tools, fallback);

  const guestRes = await service.chat(
    { message: 'Đơn hàng của tôi tới đâu rồi?', history: [], context: {} },
    null
  );
  assert.equal(guestRes.cards[0].type, 'login_prompt');
  assert.equal(guestRes.tool_trace[0].status, 'auth_required');

  const memberRes = await service.chat(
    { message: 'Đơn hàng của tôi tới đâu rồi?', history: [], context: {} },
    { user_id: 42, email: 'member@nike.local', roles: ['CUSTOMER'] }
  );
  assert.equal(memberRes.cards[0].type, 'order_status');
  assert.equal(memberRes.cards[0].orders[0].order_code, 'ORD-2026-0501');
  assert.equal(memberRes.meta.authenticated, true);

  const compareRes = await service.chat(
    {
      message: 'So sánh 2 mẫu đầu tiên',
      history: [{ role: 'user', text: 'Tìm giày chạy bộ dưới 3 triệu' }],
      context: {
        recent_products: [
          { id: 15, name: 'Nike Air Force 1' },
          { id: 22, name: 'Nike Air Zoom Pegasus 40' }
        ]
      }
    },
    null
  );
  assert.equal(compareRes.cards[0].type, 'comparison_table');
  assert.deepEqual(
    compareRes.cards[0].products.map((p) => p.id),
    [15, 22]
  );
});

test('add_to_cart enforces 4-case slot-filling: missing size -> variant_picker; valid size -> cart_added + client_action; OOS -> alternatives', async () => {
  const rmq = createMockRmq();
  const tools = new NikeAiToolsRegistry(rmq);
  const fallback = new AiFallbackService(tools);
  const unconfiguredClient = { isConfigured: () => false, getModel: () => 'gemini-flash-lite-latest' };
  const service = new NikeAiService(unconfiguredClient, tools, fallback);

  // Case 1: User says "Thêm Pegasus 40 vào giỏ hàng" without size -> single color so ONLY asks for size!
  const missingSizeRes = await service.chat(
    {
      message: 'Thêm Pegasus 40 vào giỏ hàng',
      history: [],
      context: { recent_products: [{ id: 22, name: 'Nike Air Zoom Pegasus 40' }] }
    },
    null
  );
  assert.equal(missingSizeRes.cards[0].type, 'variant_picker');
  assert.deepEqual(missingSizeRes.cards[0].missing_fields, ['size']);
  assert.equal(missingSizeRes.client_actions.length, 0);

  // Case 2: User specifies size 42 as authenticated member -> server syncs DB + emits ADD_TO_CART client_action + cart_added card!
  const addedRes = await service.chat(
    {
      message: 'Thêm Pegasus 40 size 42 vào giỏ hàng',
      history: [],
      context: { recent_products: [{ id: 22, name: 'Nike Air Zoom Pegasus 40' }] }
    },
    { user_id: 42, email: 'member@nike.local', roles: ['CUSTOMER'] }
  );
  assert.equal(addedRes.cards[0].type, 'cart_added');
  assert.equal(addedRes.cards[0].size, '42');
  assert.equal(addedRes.cards[0].server_synced, true);
  assert.equal(addedRes.client_actions.length, 1);
  assert.equal(addedRes.client_actions[0].type, 'ADD_TO_CART');
  assert.equal(addedRes.client_actions[0].server_synced, true);
  assert.equal(addedRes.client_actions[0].variant.id, 102);

  // Case 3: Requested size 45 is out of stock -> never adds, returns variant_picker with out_of_stock_note
  const oosRes = await service.chat(
    {
      message: 'Thêm Pegasus 40 size 45 vào giỏ hàng',
      history: [],
      context: { recent_products: [{ id: 22, name: 'Nike Air Zoom Pegasus 40' }] }
    },
    null
  );
  assert.equal(oosRes.cards[0].type, 'variant_picker');
  assert.ok(oosRes.cards[0].out_of_stock_note);
  assert.equal(oosRes.client_actions.length, 0);

  // Case 4: Inherits last_recommended_size automatically when user says "Thêm Pegasus 40 vào giỏ"
  const inheritedRes = await service.chat(
    {
      message: 'Thêm Pegasus 40 vào giỏ hàng',
      history: [],
      context: {
        recent_products: [{ id: 22, name: 'Nike Air Zoom Pegasus 40' }],
        last_recommended_size: 'EU 41'
      }
    },
    null
  );
  assert.equal(inheritedRes.cards[0].type, 'cart_added');
  assert.equal(inheritedRes.cards[0].size, '41');
  assert.equal(inheritedRes.client_actions.length, 1);
});

test('get_my_loyalty aligns tier thresholds with AdminController and exports Prometheus AI counters', async () => {
  const prevRate = process.env.V2_ORDER_LOYALTY_VND_PER_POINT;
  delete process.env.V2_ORDER_LOYALTY_VND_PER_POINT;

  try {
    const metrics = new MetricsService();
    let balancePoints = 450;
    const rmq = {
      ...createMockRmq(),
      async customer(cmd, _payload, actor) {
        assert.equal(actor.kind, 'customer');
        if (cmd === 'customer.loyalty.balance.get.v1') {
          return { available_points: balancePoints };
        }
        return { ok: true };
      }
    };

    const tools = new NikeAiToolsRegistry(rmq, metrics);
    const fallback = new AiFallbackService(tools);
    const unconfiguredClient = { isConfigured: () => false, getModel: () => 'gemini-flash-lite-latest' };
    const service = new NikeAiService(unconfiguredClient, tools, fallback, metrics);
    const member = { user_id: 42, email: 'member@nike.local', roles: ['CUSTOMER'] };

    // < 500 -> Nike Member, default rate 1 VND/pt
    const memberRes = await service.chat({ message: 'Kiểm tra điểm thưởng của tôi', history: [], context: {} }, member);
    assert.equal(memberRes.cards[0].type, 'loyalty_summary');
    assert.equal(memberRes.cards[0].tier_label, 'Nike Member');
    assert.equal(memberRes.cards[0].estimated_value_vnd, 450);

    // >= 500 -> Nike Silver
    balancePoints = 500;
    const silverRes = await service.chat({ message: 'Kiểm tra điểm thưởng của tôi', history: [], context: {} }, member);
    assert.equal(silverRes.cards[0].tier_label, 'Nike Silver');

    // >= 2000 -> Nike Gold with custom V2_ORDER_LOYALTY_VND_PER_POINT
    process.env.V2_ORDER_LOYALTY_VND_PER_POINT = '100';
    balancePoints = 2000;
    const goldRes = await service.chat({ message: 'Kiểm tra điểm thưởng của tôi', history: [], context: {} }, member);
    assert.equal(goldRes.cards[0].tier_label, 'Nike Gold');
    assert.equal(goldRes.cards[0].estimated_value_vnd, 200000);

    // >= 5000 -> Nike Platinum
    balancePoints = 5000;
    const platRes = await service.chat({ message: 'Kiểm tra điểm thưởng của tôi', history: [], context: {} }, member);
    assert.equal(platRes.cards[0].tier_label, 'Nike Platinum');

    const prom = metrics.getMetricsText();
    assert.match(prom, /ai_chat_requests_total\{engine="fallback",status="ok"\}\s+4/);
    assert.match(prom, /ai_tool_calls_total\{tool="get_my_loyalty",status="ok"\}\s+4/);
  } finally {
    if (prevRate === undefined) {
      delete process.env.V2_ORDER_LOYALTY_VND_PER_POINT;
    } else {
      process.env.V2_ORDER_LOYALTY_VND_PER_POINT = prevRate;
    }
  }
});

const VALID_1X1_PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('AiController image validation rejects invalid MIME, spoofed magic bytes, oversized base64, and accepts valid 1x1 PNG with empty message', async () => {
  const rmq = createMockRmq();
  const tools = new NikeAiToolsRegistry(rmq);
  const fallback = new AiFallbackService(tools);
  const unconfiguredClient = { isConfigured: () => false, getModel: () => 'gemini-flash-lite-latest' };
  const service = new NikeAiService(unconfiguredClient, tools, fallback);
  const controller = new AiController(service);

  // 0. Empty message without image -> 400
  await assert.rejects(
    () => controller.chat({ message: '' }, null),
    (err) => {
      assert.ok(err instanceof BadRequestException);
      assert.equal(err.getStatus(), 400);
      assert.match(err.message, /message or image is required/i);
      return true;
    }
  );

  // 1. Invalid MIME type (image/gif) -> 400
  await assert.rejects(
    () =>
      controller.chat(
        {
          message: '',
          image: {
            mime_type: 'image/gif',
            data_base64: Buffer.from('GIF89a123456').toString('base64')
          }
        },
        null
      ),
    (err) => {
      assert.ok(err instanceof BadRequestException);
      assert.equal(err.getStatus(), 400);
      return true;
    }
  );

  // 2. Spoofed magic bytes (claiming image/png with ASCII bytes) -> 400
  await assert.rejects(
    () =>
      controller.chat(
        {
          message: '',
          image: {
            mime_type: 'image/png',
            data_base64: Buffer.from('NOT_A_REAL_PNG_FILE_PAYLOAD').toString('base64')
          }
        },
        null
      ),
    (err) => {
      assert.ok(err instanceof BadRequestException);
      assert.equal(err.getStatus(), 400);
      assert.match(err.message, /mime_type/i);
      return true;
    }
  );

  // 3. Oversized base64 (> 1.5 MB decoded) -> 400
  const oversizedBuf = Buffer.alloc(1_572_865, 0x00);
  // Write valid PNG magic header so only size triggers rejection
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(oversizedBuf, 0);
  await assert.rejects(
    () =>
      controller.chat(
        {
          message: '',
          image: {
            mime_type: 'image/png',
            data_base64: oversizedBuf.toString('base64')
          }
        },
        null
      ),
    (err) => {
      assert.ok(err instanceof BadRequestException);
      assert.equal(err.getStatus(), 400);
      assert.match(err.message, /1\.5 MB/i);
      return true;
    }
  );

  // 4. Valid minimal 1x1 PNG (with data URI prefix) + empty message -> accepted (200), clean image-only fallback
  const imageOnlyRes = await controller.chat(
    {
      message: '',
      image: {
        mime_type: 'image/png',
        data_base64: `data:image/png;base64,${VALID_1X1_PNG_B64}`
      }
    },
    null
  );
  assert.equal(imageOnlyRes.meta.mode, 'fallback');
  assert.match(imageOnlyRes.reply, /nhận diện hình ảnh|temporarily unavailable/i);
  assert.equal(imageOnlyRes.cards.length, 0);
  assert.ok(imageOnlyRes.follow_ups.length >= 2);

  // 5. Valid PNG + meaningful user text -> runs text fallback with prepended image-unavailable note
  const imagePlusTextRes = await controller.chat(
    {
      message: 'tìm Pegasus đen',
      image: {
        mime_type: 'image/png',
        data_base64: VALID_1X1_PNG_B64
      }
    },
    null
  );
  assert.equal(imagePlusTextRes.meta.mode, 'fallback');
  assert.match(imagePlusTextRes.reply, /phân tích hình ảnh/i);
  assert.equal(imagePlusTextRes.cards[0]?.type, 'product_carousel');
});

test('NikeAiService sends multimodal ImagePart to Gemini agent and keeps history text-only', async () => {
  const rmq = createMockRmq();
  const tools = new NikeAiToolsRegistry(rmq);
  const fallback = new AiFallbackService(tools);

  let capturedMessages = null;
  let capturedSystem = '';
  const mockSdkClient = {
    isConfigured: () => true,
    getModel: () => 'gemini-2.5-flash',
    async runAgent({ system, messages, tools: sdkTools }) {
      capturedSystem = system;
      capturedMessages = messages;
      assert.ok(sdkTools.find_similar_products_by_image, 'find_similar_products_by_image tool must be registered');

      await sdkTools.find_similar_products_by_image.execute(
        {
          is_product_image: true,
          detected_model: 'Nike Air Force 1',
          core_family: 'Air Force',
          category: 'lifestyle',
          primary_color: 'Black'
        },
        { toolCallId: 'tc_visual_1', messages: [] }
      );

      return {
        text: 'Mình tìm thấy mẫu **Nike Air Force 1** màu đen khớp với ảnh của bạn!',
        stepsCount: 2
      };
    }
  };

  const service = new NikeAiService(mockSdkClient, tools, fallback);
  const controller = new AiController(service);

  const res = await controller.chat(
    {
      message: '',
      history: [
        { role: 'user', text: 'Xin chào' },
        { role: 'assistant', text: 'Chào bạn!' }
      ],
      image: {
        mime_type: 'image/png',
        data_base64: VALID_1X1_PNG_B64
      }
    },
    null
  );

  assert.equal(res.meta.mode, 'gemini');
  assert.match(capturedSystem, /find_similar_products_by_image/);
  assert.equal(capturedMessages.length, 3);
  assert.equal(typeof capturedMessages[0].content, 'string', 'History messages must stay text-only');
  assert.equal(typeof capturedMessages[1].content, 'string', 'History messages must stay text-only');
  assert.ok(Array.isArray(capturedMessages[2].content), 'Final user message with image must be multimodal array');
  assert.equal(capturedMessages[2].content[0].type, 'text');
  assert.equal(capturedMessages[2].content[1].type, 'image');
  assert.equal(capturedMessages[2].content[1].mediaType, 'image/png');
  assert.ok(Buffer.isBuffer(capturedMessages[2].content[1].image));
  assert.equal(res.cards[0]?.type, 'product_carousel');
  assert.equal(res.tool_trace[0]?.tool, 'find_similar_products_by_image');
  assert.equal(res.tool_trace[0]?.label, 'Tìm mẫu theo hình ảnh');
  assert.equal(res.tool_trace[0]?.status, 'ok');
  assert.ok(res.follow_ups.length === 3);
});

test('NikeAiToolsRegistry find_similar_products_by_image executes 3-tier cascade (exact, same_model_other_color, similar_style) and not_a_product', async () => {
  const af1White = {
    id: 15,
    name: 'Nike Air Force 1 White',
    base_price_vnd: '2990000',
    gender: 'UNISEX',
    brand: 'Nike',
    category: { name: 'Lifestyle' },
    description: 'Classic low-top white leather sneaker.',
    images: [{ image_url: 'https://static.nike.com/af1-white.png' }],
    product_variants: [{ id: 101, size: '42', color: 'White', available_qty: 5, status: 'ACTIVE' }]
  };
  const af1Black = {
    id: 16,
    name: 'Nike Air Force 1 Black',
    base_price_vnd: '2990000',
    gender: 'UNISEX',
    brand: 'Nike',
    category: { name: 'Lifestyle' },
    description: 'Triple black lifestyle sneaker.',
    images: [{ image_url: 'https://static.nike.com/af1-black.png' }],
    product_variants: [{ id: 102, size: '42', color: 'Black', available_qty: 4, status: 'ACTIVE' }]
  };
  const pegasusRed = {
    id: 22,
    name: 'Nike Air Zoom Pegasus 40',
    base_price_vnd: '2790000',
    gender: 'MEN',
    brand: 'Nike',
    category: { name: 'Running' },
    description: 'Responsive running shoe in crimson red.',
    images: [{ image_url: 'https://static.nike.com/peg40-red.png' }],
    product_variants: [{ id: 201, size: '42', color: 'Red', available_qty: 6, status: 'ACTIVE' }]
  };
  const pegasusOos = {
    id: 23,
    name: 'Nike Air Zoom Pegasus 39',
    base_price_vnd: '2590000',
    gender: 'MEN',
    brand: 'Nike',
    category: { name: 'Running' },
    description: 'Previous generation running shoe.',
    images: [{ image_url: 'https://static.nike.com/peg39.png' }],
    product_variants: [{ id: 202, size: '42', color: 'Blue', available_qty: 0, status: 'ACTIVE' }]
  };

  let catalogCalls = 0;
  const mockRmq = {
    async catalog(cmd, payload) {
      catalogCalls += 1;
      if (cmd === 'catalog.product.search.v1') {
        const q = String(payload.q || '').toLowerCase();
        const color = String(payload.color || '').toLowerCase();

        // Exact AF1 White hit
        if (q.includes('air force 1') && color === 'white') {
          return { data: [af1White] };
        }
        // AF1 Red -> empty in Tier 1; AF1 without color -> Tier 2 returns AF1 White & Black
        if (q.includes('air force 1') && !color) {
          return { data: [af1White, af1Black] };
        }
        // Pegasus 43 -> empty; core family Pegasus without color -> Tier 2 returns Pegasus 40
        if (q === 'pegasus' && !color) {
          return { data: [pegasusRed] };
        }
        // Unknown brand/model -> empty for search, falls back to Tier 3 catalog list
        return { data: [] };
      }
      if (cmd === 'catalog.product.list.v1') {
        return { data: [pegasusOos, af1White, pegasusRed, af1Black] };
      }
      return { data: [] };
    }
  };

  const registry = new NikeAiToolsRegistry(mockRmq);
  const ctx = { user: null, shopperContext: {} };

  // Case 1: not_a_product -> zero catalog calls
  catalogCalls = 0;
  const notProduct = await registry.execute(
    'find_similar_products_by_image',
    { is_product_image: false },
    ctx
  );
  assert.equal(catalogCalls, 0, 'not_a_product must not query catalog');
  assert.equal(notProduct.llmResult.match_level, 'not_a_product');
  assert.deepEqual(notProduct.llmResult.items, []);
  assert.equal(notProduct.cards.length, 0);
  assert.equal(notProduct.trace.tool, 'find_similar_products_by_image');
  assert.equal(notProduct.trace.label, 'Tìm mẫu theo hình ảnh');
  assert.equal(notProduct.trace.status, 'empty');

  // Case 2: Tier 1 exact match (model + primary_color)
  const exactRes = await registry.execute(
    'find_similar_products_by_image',
    {
      is_product_image: true,
      detected_model: 'Nike Air Force 1',
      core_family: 'Air Force',
      primary_color: 'White'
    },
    ctx
  );
  assert.equal(exactRes.llmResult.match_level, 'exact');
  assert.equal(exactRes.cards[0].type, 'product_carousel');
  assert.equal(exactRes.cards[0].title, 'Mẫu giày khớp với ảnh của bạn');
  assert.equal(exactRes.cards[0].items[0].id, 15);
  assert.equal(exactRes.trace.status, 'ok');

  // Case 3: Tier 2 same_model_other_color (Tier 1 AF1 Red empty -> Tier 2 AF1 without color)
  const otherColorRes = await registry.execute(
    'find_similar_products_by_image',
    {
      is_product_image: true,
      detected_model: 'Nike Air Force 1',
      core_family: 'Air Force',
      primary_color: 'Red'
    },
    ctx
  );
  assert.equal(otherColorRes.llmResult.match_level, 'same_model_other_color');
  assert.equal(otherColorRes.cards[0].title, 'Cùng dòng sản phẩm (màu khác đang có sẵn)');
  assert.equal(otherColorRes.cards[0].items.length, 2);
  assert.equal(otherColorRes.trace.status, 'ok');

  // Case 3b: Tier 2 core_family fallback (Pegasus 43 empty -> core_family Pegasus hits Pegasus 40)
  const familyRes = await registry.execute(
    'find_similar_products_by_image',
    {
      is_product_image: true,
      detected_model: 'Nike Air Zoom Pegasus 43',
      core_family: 'Pegasus',
      primary_color: 'Green'
    },
    ctx
  );
  assert.equal(familyRes.llmResult.match_level, 'same_model_other_color');
  assert.equal(familyRes.cards[0].items[0].id, 22);

  // Case 4: Tier 3 similar_style (unknown model -> ranks catalog list by color + category + in_stock)
  const similarRes = await registry.execute(
    'find_similar_products_by_image',
    {
      is_product_image: true,
      detected_model: 'Ultraboost Light',
      core_family: 'Ultraboost',
      category: 'running',
      primary_color: 'Red',
      style_keywords: ['responsive', 'running']
    },
    ctx
  );
  assert.equal(similarRes.llmResult.match_level, 'similar_style');
  assert.equal(similarRes.cards[0].title, 'Các mẫu tương tự với ảnh của bạn');
  assert.equal(similarRes.cards[0].items[0].id, 22, 'In-stock red running shoe must rank #1 in Tier 3');
  assert.ok(similarRes.cards[0].items.length <= 4);
  assert.equal(similarRes.trace.status, 'ok');
});
