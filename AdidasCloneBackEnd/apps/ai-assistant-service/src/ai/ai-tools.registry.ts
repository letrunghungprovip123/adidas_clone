import { Injectable, Logger, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { tool, type ToolSet } from 'ai';
import { z } from 'zod';
import { COMMANDS } from '../../../../libs/contracts/src';
import type { GatewayUser } from '../../../../libs/bff-core/src';
import { MetricsService } from '../../../../libs/observability/src';
import { RmqClientService } from '../../../../libs/service-clients/src';
import type {
  AiClientAction,
  AiComparisonColumn,
  AiProductCardItem,
  AiProductVariantOption,
  AiRichCard,
  AiShopperContext,
  AiToolTraceEntry,
  AiVoucherItem
} from './ai.types';
import { recommendNikeSize } from './size-advisor';

const FALLBACK_IMAGE =
  'https://static.nike.com/a/images/t_web_pw_592_v2/f_auto/2a3501e4-8829-47f1-a949-ef6ff5cb2fb9/AIR+ZOOM+ALPHAFLY+NEXT%25+3+PRM.png';

const SYNONYM_MAP: Array<[RegExp, string]> = [
  [/tempo\s*runs?|marathon|chạy\s*bộ|running|cushioned|êm\s*chân/i, 'Pegasus'],
  [/walking|đi\s*bộ|dạo\s*phố|casual|lifestyle|hàng\s*ngày/i, 'Air Force'],
  [/tech\s*fleece|hoodie|áo\s*khoác|áo\s*thun|dri[\s-]?fit|clothing|quần\s*áo/i, 'Dri-FIT'],
  [/jordan|basketball|bóng\s*rổ/i, 'Jordan'],
  [/football|bóng\s*đá|soccer/i, 'Nike'],
  [/backpack|ba\s*lô|túi|bag/i, 'Backpack'],
  [/air\s*max/i, 'Air Max']
];

export interface ToolExecutionContext {
  user: GatewayUser | null;
  shopperContext: AiShopperContext;
}

export interface ToolExecutionOutput {
  llmResult: Record<string, unknown>;
  cards: AiRichCard[];
  clientActions: AiClientAction[];
  trace: AiToolTraceEntry;
}

interface ToolMethodResult {
  llmResult: Record<string, unknown>;
  cards: AiRichCard[];
  clientActions?: AiClientAction[];
  status?: AiToolTraceEntry['status'];
}

interface RawVariant {
  id: number | string;
  size?: string;
  color?: string;
  available_qty?: number | string;
  status?: string;
}

interface RawProduct {
  id: number | string;
  name?: string;
  slug?: string;
  description?: string;
  base_price_vnd?: number | string;
  price?: number | string;
  brand?: string;
  gender?: string;
  category_id?: number | string;
  category?: { name?: string } | string;
  attributes?: { material?: string; color?: string; size?: string[] };
  images?: Array<{ image_url?: string }>;
  product_images?: Array<{ image_url?: string }>;
  variants?: RawVariant[];
  product_variants?: RawVariant[];
}

interface RawCoupon {
  code?: string;
  description?: string;
  discount_type?: string;
  percent_bps?: number | string;
  fixed_amount_minor?: number | string;
  max_discount_minor?: number | string | null;
  min_order_minor?: number | string | null;
  usage_limit?: number | string | null;
  usage_count?: number | string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  status?: string;
}

interface RawOrder {
  id?: number | string;
  order_code?: string;
  status?: string;
  payment_status?: string;
  total_minor?: number | string;
  total_vnd?: number | string;
  grand_total_minor?: number | string;
  items?: unknown[];
  created_at?: string;
}

const TOOL_LABELS: Record<string, string> = {
  search_catalog: 'Tìm kiếm Elasticsearch',
  get_product_detail_and_stock: 'Kiểm tra chi tiết & tồn kho',
  compare_products: 'So sánh sản phẩm',
  get_active_promotions: 'Tra cứu mã giảm giá',
  get_my_orders: 'Tra cứu đơn hàng',
  get_my_loyalty: 'Kiểm tra điểm thưởng',
  recommend_nike_size: 'Tính chuẩn Size Nike',
  add_to_cart: 'Thêm vào giỏ hàng',
  find_similar_products_by_image: 'Tìm mẫu theo hình ảnh'
};

const COLOR_ALIAS_GROUPS: string[][] = [
  ['black', 'đen', 'obsidian', 'anthracite', 'triple black'],
  ['white', 'trắng', 'sail', 'ivory', 'cream', 'triple white', 'summit white'],
  ['red', 'đỏ', 'crimson', 'bred', 'university red', 'gym red', 'maroon'],
  ['blue', 'xanh dương', 'navy', 'cobalt', 'royal', 'aqua', 'teal', 'indigo'],
  ['grey', 'gray', 'xám', 'silver', 'wolf grey', 'smoke grey', 'platinum'],
  ['green', 'xanh lá', 'olive', 'volt', 'mint', 'forest', 'emerald'],
  ['pink', 'hồng', 'rose', 'coral', 'magenta'],
  ['yellow', 'vàng', 'gold', 'amber', 'mustard'],
  ['orange', 'cam', 'peach', 'rust'],
  ['brown', 'nâu', 'tan', 'khaki', 'mocha', 'gum'],
  ['beige', 'kem', 'sand', 'bone', 'stone'],
  ['purple', 'tím', 'violet', 'lavender']
];

const MODEL_STOP_WORDS = new Set([
  'nike',
  'shoe',
  'shoes',
  'sneaker',
  'sneakers',
  'giày',
  'men',
  'women',
  'unisex',
  'kids',
  'the',
  'and',
  'for'
]);

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Tool timeout: ${label}`)), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

@Injectable()
export class NikeAiToolsRegistry {
  private readonly logger = new Logger(NikeAiToolsRegistry.name);

  constructor(
    private readonly rmq: RmqClientService,
    @Optional() private readonly metrics?: MetricsService
  ) {}

  /**
   * Build strictly Zod-validated Vercel AI SDK ToolSet bound to the current shopper context.
   * Captures grounded Rich UI Cards and execution traces on every tool invocation.
   */
  buildSdkTools(
    ctx: ToolExecutionContext,
    onResult: (output: ToolExecutionOutput) => void
  ): ToolSet {
    const run = async (name: string, args: Record<string, unknown>) => {
      const output = await this.execute(name, args, ctx);
      onResult(output);
      return output.llmResult;
    };

    return {
      search_catalog: tool({
        description:
          'Search real Nike products in Elasticsearch by keyword, sport/style, gender, VND price range, size, or color. Always call before recommending products.',
        inputSchema: z.object({
          query: z.string().max(120).optional().describe('Keywords like "Pegasus", "Air Force 1", "Jordan", "Dri-FIT", "Backpack"'),
          gender: z.enum(['MEN', 'WOMEN', 'UNISEX', 'KIDS']).optional(),
          price_min: z.number().nonnegative().optional().describe('Minimum price in VND'),
          price_max: z.number().positive().optional().describe('Maximum price in VND'),
          size: z.string().max(20).optional().describe('Size filter e.g. "42", "M"'),
          color: z.string().max(40).optional(),
          in_stock: z.boolean().optional(),
          limit: z.number().int().min(1).max(6).optional()
        }),
        execute: (args) => run('search_catalog', args as Record<string, unknown>)
      }),

      get_product_detail_and_stock: tool({
        description:
          'Fetch authoritative product details and real-time Inventory Service stock availability for a product ID and optional size.',
        inputSchema: z.object({
          product_id: z.number().int().positive().describe('Numeric product ID'),
          size: z.string().max(20).optional().describe('Optional size to check live stock')
        }),
        execute: (args) => run('get_product_detail_and_stock', args as Record<string, unknown>)
      }),

      compare_products: tool({
        description:
          'Compare 2 to 3 Nike products side-by-side by product_ids (preferred when comparing recently shown items) or product names.',
        inputSchema: z.object({
          product_ids: z.array(z.number().int().positive()).min(2).max(3).optional(),
          queries: z.array(z.string().min(1).max(80)).min(2).max(3).optional()
        }),
        execute: (args) => run('compare_products', args as Record<string, unknown>)
      }),

      get_active_promotions: tool({
        description:
          'Retrieve currently active store voucher codes and check eligibility against shopper cart subtotal in VND.',
        inputSchema: z.object({
          cart_subtotal_vnd: z.number().nonnegative().optional()
        }),
        execute: (args) => run('get_active_promotions', args as Record<string, unknown>)
      }),

      get_my_orders: tool({
        description:
          'Check recent orders for an authenticated Nike member, or look up a guest order when order_code and email_or_phone are both provided.',
        inputSchema: z.object({
          order_code: z.string().max(60).optional(),
          email_or_phone: z.string().max(120).optional(),
          limit: z.number().int().min(1).max(5).optional()
        }),
        execute: (args) => run('get_my_orders', args as Record<string, unknown>)
      }),

      get_my_loyalty: tool({
        description: 'Check Nike Member loyalty points balance and VND redemption value for authenticated members.',
        inputSchema: z.object({}),
        execute: () => run('get_my_loyalty', {})
      }),

      recommend_nike_size: tool({
        description:
          'Calculate official Nike EU/US shoe size from foot length in cm or current size, adjusted for foot width and sport type.',
        inputSchema: z.object({
          foot_length_cm: z.number().min(15).max(35).optional(),
          current_eu: z.number().min(25).max(52).optional(),
          current_us: z.number().min(1).max(18).optional(),
          foot_width: z.enum(['slim', 'regular', 'wide']).optional(),
          sport: z.enum(['running', 'basketball', 'football', 'lifestyle']).optional(),
          gender: z.enum(['MEN', 'WOMEN', 'KIDS']).optional()
        }),
        execute: (args) => run('recommend_nike_size', args as Record<string, unknown>)
      }),

      add_to_cart: tool({
        description:
          'Add a Nike product directly into the shopper cart with real-time stock verification and smart slot-filling. If size or color is missing and multiple options exist, returns NEED_VARIANT_SELECTION and renders a 1-tap Variant Picker Card.',
        inputSchema: z.object({
          product_id: z.number().int().positive().optional().describe('Product ID from CTX.recent or CTX.viewing_id'),
          product_name: z.string().max(120).optional().describe('Product name if product_id is unknown (e.g. "Pegasus 43")'),
          size: z.string().max(20).optional().describe('Requested size e.g. "41", "42", "M"'),
          color: z.string().max(60).optional().describe('Requested color if user specified one'),
          quantity: z.number().int().min(1).max(10).optional().describe('Quantity to add (default 1)')
        }),
        execute: (args) => run('add_to_cart', args as Record<string, unknown>)
      }),

      find_similar_products_by_image: tool({
        description:
          'Find exact or visually similar Nike footwear, apparel, or sports accessories in the store catalog from attributes extracted from a user-uploaded product image. Runs a 3-tier cascade (exact model + color -> same model/family -> similar style) in a single call.',
        inputSchema: z.object({
          is_product_image: z
            .boolean()
            .describe('true if the image depicts footwear, apparel, or sports gear; false if unrelated'),
          detected_model: z
            .string()
            .max(120)
            .optional()
            .describe('Specific model name e.g. "Nike Air Force 1", "Air Zoom Pegasus 43", "Dunk Low"'),
          core_family: z
            .string()
            .max(80)
            .optional()
            .describe(
              'Broader product line without generation number e.g. "Air Force", "Pegasus", "Dunk", "Jordan", "Dri-FIT", "Backpack"'
            ),
          category: z
            .string()
            .max(60)
            .optional()
            .describe('Sport or category e.g. "running", "lifestyle", "basketball", "training", "backpack", "apparel"'),
          primary_color: z
            .string()
            .max(40)
            .optional()
            .describe('Primary color e.g. "Black", "White", "Red", "Blue", "Grey", "Green"'),
          gender: z.enum(['MEN', 'WOMEN', 'UNISEX', 'KIDS']).optional(),
          style_keywords: z.array(z.string().max(40)).max(4).optional(),
          max_price_vnd: z.number().positive().optional()
        }),
        execute: (args) => run('find_similar_products_by_image', args as Record<string, unknown>)
      })
    };
  }

  async execute(
    name: string,
    args: Record<string, unknown>,
    ctx: ToolExecutionContext
  ): Promise<ToolExecutionOutput> {
    const started = Date.now();
    const label = TOOL_LABELS[name] || name;

    try {
      let result: ToolMethodResult;
      switch (name) {
        case 'search_catalog':
          result = await withTimeout(this.searchCatalog(args), 4500, name);
          break;
        case 'get_product_detail_and_stock':
          result = await withTimeout(this.getProductDetailAndStock(args, ctx), 4500, name);
          break;
        case 'compare_products':
          result = await withTimeout(this.compareProducts(args), 5000, name);
          break;
        case 'get_active_promotions':
          result = await withTimeout(this.getActivePromotions(args, ctx), 4000, name);
          break;
        case 'get_my_orders':
          result = await withTimeout(this.getMyOrders(args, ctx), 4000, name);
          break;
        case 'get_my_loyalty':
          result = await withTimeout(this.getMyLoyalty(ctx), 4000, name);
          break;
        case 'recommend_nike_size':
          result = await withTimeout(this.recommendSize(args, ctx), 3500, name);
          break;
        case 'add_to_cart':
          result = await withTimeout(this.addToCart(args, ctx), 5000, name);
          break;
        case 'find_similar_products_by_image':
          result = await withTimeout(this.findSimilarProductsByImage(args), 5500, name);
          break;
        default:
          this.metrics?.recordAiToolCall(name, 'error');
          return {
            llmResult: { error: `Unknown tool: ${name}` },
            cards: [],
            clientActions: [],
            trace: { tool: name, label, status: 'error', duration_ms: Date.now() - started }
          };
      }

      const status = result.status || 'ok';
      this.metrics?.recordAiToolCall(name, status === 'error' ? 'error' : 'ok');

      return {
        llmResult: result.llmResult,
        cards: result.cards,
        clientActions: result.clientActions || [],
        trace: {
          tool: name,
          label,
          status,
          duration_ms: Date.now() - started
        }
      };
    } catch (err) {
      this.logger.warn(`Tool [${name}] failed: ${err instanceof Error ? err.message : String(err)}`);
      this.metrics?.recordAiToolCall(name, 'error');
      return {
        llmResult: { error: 'Service temporarily unavailable for this query.' },
        cards: [],
        clientActions: [],
        trace: { tool: name, label, status: 'error', duration_ms: Date.now() - started }
      };
    }
  }

  private normalizeImage(p: RawProduct): string {
    return (
      p.product_images?.[0]?.image_url ||
      p.images?.[0]?.image_url ||
      FALLBACK_IMAGE
    );
  }

  private normalizePrice(p: RawProduct): number {
    return Math.round(Number(p.base_price_vnd ?? p.price ?? 0));
  }

  private normalizeVariants(p: RawProduct): AiProductVariantOption[] {
    const raw = Array.isArray(p.product_variants)
      ? p.product_variants
      : Array.isArray(p.variants)
        ? p.variants
        : [];
    return raw
      .filter((v) => !v.status || v.status === 'ACTIVE')
      .map((v) => ({
        id: Number(v.id),
        size: String(v.size ?? 'Standard'),
        color: String(v.color ?? 'Default'),
        available_qty: Math.max(0, Number(v.available_qty ?? 0))
      }));
  }

  private async hydrateProductCard(
    raw: RawProduct,
    highlightedSize?: string
  ): Promise<AiProductCardItem> {
    const id = Number(raw.id);
    let detailed: RawProduct = raw;
    if (!raw.product_variants?.length && !raw.variants?.length && Number.isFinite(id) && id > 0) {
      try {
        const fetched = await this.rmq.catalog<RawProduct>(COMMANDS.catalogProductGet, { id });
        if (fetched && typeof fetched === 'object') {
          detailed = { ...raw, ...fetched };
        }
      } catch {
        // Keep base search payload if detail call fails
      }
    }

    const variants = this.normalizeVariants(detailed);
    const inStock = variants.length > 0 ? variants.some((v) => v.available_qty > 0) : true;
    const categoryLabel =
      typeof detailed.category === 'string'
        ? detailed.category
        : detailed.category?.name || detailed.gender || detailed.brand || 'Nike';

    return {
      id,
      name: String(detailed.name || 'Nike Product'),
      slug: detailed.slug,
      description: detailed.description,
      price_vnd: this.normalizePrice(detailed),
      image_url: this.normalizeImage(detailed),
      brand: detailed.brand || 'Nike',
      gender: detailed.gender || 'UNISEX',
      category_label: categoryLabel,
      in_stock: inStock,
      highlighted_size: highlightedSize,
      variants
    };
  }

  private resolveSynonymQuery(rawQuery: string): string | null {
    for (const [pattern, replacement] of SYNONYM_MAP) {
      if (pattern.test(rawQuery) && !rawQuery.toLowerCase().includes(replacement.toLowerCase())) {
        return replacement;
      }
    }
    return null;
  }

  private async runCatalogSearchRaw(params: {
    q: string;
    gender?: string;
    price_min?: number;
    price_max?: number;
    size?: string;
    color?: string;
    in_stock?: boolean;
    limit: number;
  }): Promise<RawProduct[]> {
    const payload: Record<string, unknown> = {
      q: params.q,
      limit: params.limit,
      page: 1
    };
    if (params.gender && ['MEN', 'WOMEN', 'UNISEX', 'KIDS'].includes(params.gender.toUpperCase())) {
      payload.gender = params.gender.toUpperCase();
    }
    if (typeof params.price_min === 'number' && Number.isFinite(params.price_min) && params.price_min > 0) {
      payload.price_min = Math.round(params.price_min);
    }
    if (typeof params.price_max === 'number' && Number.isFinite(params.price_max) && params.price_max > 0) {
      payload.price_max = Math.round(params.price_max);
    }
    if (params.size) payload.size = String(params.size).trim();
    if (params.color) payload.color = String(params.color).trim();
    if (params.in_stock === true) payload.in_stock = true;

    const res = await this.rmq.catalog<{ data?: RawProduct[]; items?: RawProduct[] } | RawProduct[]>(
      COMMANDS.catalogProductSearch,
      payload
    );
    if (Array.isArray(res)) return res;
    if (Array.isArray(res?.data)) return res.data;
    if (Array.isArray(res?.items)) return res.items;
    return [];
  }

  private async searchCatalog(args: Record<string, unknown>): Promise<ToolMethodResult> {
    const rawQuery = typeof args.query === 'string' ? args.query.trim() : '';
    const gender = typeof args.gender === 'string' ? args.gender.toUpperCase() : undefined;
    const priceMin = typeof args.price_min === 'number' ? args.price_min : undefined;
    const priceMax = typeof args.price_max === 'number' ? args.price_max : undefined;
    const size = typeof args.size === 'string' && args.size.trim() ? args.size.trim() : undefined;
    const color = typeof args.color === 'string' && args.color.trim() ? args.color.trim() : undefined;
    const inStock = args.in_stock === true;
    const limit = Math.max(1, Math.min(6, Number(args.limit) || 4));

    let rawProducts: RawProduct[] = [];

    if (rawQuery) {
      rawProducts = await this.runCatalogSearchRaw({
        q: rawQuery,
        gender,
        price_min: priceMin,
        price_max: priceMax,
        size,
        color,
        in_stock: inStock,
        limit
      });

      // Smart synonym retry if Elasticsearch returns 0 hits for conversational phrasing
      if (rawProducts.length === 0) {
        const mapped = this.resolveSynonymQuery(rawQuery);
        if (mapped) {
          rawProducts = await this.runCatalogSearchRaw({
            q: mapped,
            gender,
            price_min: priceMin,
            price_max: priceMax,
            size,
            limit
          });
        }
      }

      // Broaden fallback if strict filters returned 0 hits
      if (rawProducts.length === 0) {
        rawProducts = await this.runCatalogSearchRaw({
          q: 'Nike',
          gender,
          price_min: priceMin,
          price_max: priceMax,
          limit
        });
      }
    } else {
      // No keyword (e.g. "shoes under 2M VND") -> query published product list safely
      const listRes = await this.rmq.catalog<{ data?: RawProduct[]; items?: RawProduct[] } | RawProduct[]>(
        COMMANDS.catalogProductList,
        { page: 1, limit: 24, status: 'PUBLISHED' }
      );
      const all = Array.isArray(listRes)
        ? listRes
        : Array.isArray(listRes?.data)
          ? listRes.data
          : Array.isArray(listRes?.items)
            ? listRes.items
            : [];

      rawProducts = all
        .filter((p) => {
          const price = this.normalizePrice(p);
          if (gender && p.gender && p.gender !== gender && p.gender !== 'UNISEX') return false;
          if (priceMin !== undefined && price < priceMin) return false;
          if (priceMax !== undefined && price > priceMax) return false;
          return true;
        })
        .slice(0, limit);
    }

    const hydrated = await Promise.all(
      rawProducts.slice(0, limit).map((p) => this.hydrateProductCard(p, size))
    );

    if (hydrated.length === 0) {
      return {
        llmResult: { found: 0, products: [] },
        cards: [],
        status: 'empty' as const
      };
    }

    const titleParts = ['Gợi ý từ kho Nike'];
    if (size) titleParts.push(`Size ${size}`);
    if (priceMax) titleParts.push(`≤ ${(priceMax / 1_000_000).toFixed(1).replace(/\.0$/, '')}tr`);

    const cards: AiRichCard[] = [
      {
        type: 'product_carousel',
        title: titleParts.join(' · '),
        items: hydrated
      }
    ];

    return {
      llmResult: {
        found: hydrated.length,
        products: hydrated.map((p) => ({
          id: p.id,
          name: p.name,
          price_vnd: p.price_vnd,
          gender: p.gender,
          in_stock: p.in_stock,
          available_sizes: p.variants.filter((v) => v.available_qty > 0).map((v) => v.size),
          description: p.description?.slice(0, 80)
        }))
      },
      cards,
      status: 'ok' as const
    };
  }

  private async getProductDetailAndStock(
    args: Record<string, unknown>,
    ctx: ToolExecutionContext
  ): Promise<ToolMethodResult> {
    const productId = Number(args.product_id ?? ctx.shopperContext.viewing_product_id);
    if (!Number.isInteger(productId) || productId <= 0) {
      return {
        llmResult: { error: 'Missing valid product_id' },
        cards: [],
        status: 'empty' as const
      };
    }

    const requestedSize = typeof args.size === 'string' && args.size.trim() ? args.size.trim() : undefined;
    const raw = await this.rmq.catalog<RawProduct>(COMMANDS.catalogProductGet, { id: productId });
    const cardItem = await this.hydrateProductCard(raw, requestedSize);

    // Enrich authoritative real-time stock via Inventory Service for requested size (or top 3 variants)
    const variantsToCheck = requestedSize
      ? cardItem.variants.filter((v) => v.size.toLowerCase() === requestedSize.toLowerCase())
      : cardItem.variants.slice(0, 3);

    await Promise.allSettled(
      variantsToCheck.map(async (variant) => {
        const live = await this.rmq.inventory<{ available_qty?: number }>(
          COMMANDS.inventoryAvailabilityGet,
          { variant_id: variant.id },
          { kind: 'system' }
        );
        if (live && typeof live.available_qty === 'number') {
          variant.available_qty = Math.max(0, live.available_qty);
        }
      })
    );

    cardItem.in_stock = cardItem.variants.some((v) => v.available_qty > 0);
    const sizeMatch = requestedSize
      ? cardItem.variants.find((v) => v.size.toLowerCase() === requestedSize.toLowerCase())
      : undefined;

    return {
      llmResult: {
        product: {
          id: cardItem.id,
          name: cardItem.name,
          price_vnd: cardItem.price_vnd,
          gender: cardItem.gender,
          description: cardItem.description,
          material: raw.attributes?.material || 'Nike Performance Materials',
          in_stock: cardItem.in_stock,
          requested_size_check: requestedSize
            ? {
                size: requestedSize,
                in_stock: Boolean(sizeMatch && sizeMatch.available_qty > 0),
                available_qty: sizeMatch?.available_qty ?? 0
              }
            : undefined,
          available_sizes: cardItem.variants
            .filter((v) => v.available_qty > 0)
            .map((v) => ({ size: v.size, color: v.color, qty: v.available_qty }))
        }
      },
      cards: [
        {
          type: 'product_carousel',
          title: requestedSize ? `${cardItem.name} · Kiểm tra Size ${requestedSize}` : cardItem.name,
          items: [cardItem]
        }
      ],
      status: 'ok' as const
    };
  }

  private async compareProducts(args: Record<string, unknown>): Promise<ToolMethodResult> {
    const ids: number[] = [];
    if (Array.isArray(args.product_ids)) {
      for (const id of args.product_ids) {
        const n = Number(id);
        if (Number.isInteger(n) && n > 0 && !ids.includes(n)) ids.push(n);
      }
    }

    if (ids.length < 2 && Array.isArray(args.queries)) {
      for (const q of args.queries.slice(0, 3)) {
        if (typeof q !== 'string' || !q.trim()) continue;
        const found = await this.runCatalogSearchRaw({ q: q.trim(), limit: 1 }).catch(() => []);
        const matchId = Number(found[0]?.id);
        if (Number.isInteger(matchId) && matchId > 0 && !ids.includes(matchId)) {
          ids.push(matchId);
        }
      }
    }

    // Fallback: pick top 2 published products if user asked generic compare
    if (ids.length < 2) {
      const found = await this.runCatalogSearchRaw({ q: 'Nike', limit: 2 }).catch(() => []);
      for (const item of found) {
        const n = Number(item.id);
        if (Number.isInteger(n) && n > 0 && !ids.includes(n)) ids.push(n);
      }
    }

    const detailed = await Promise.all(
      ids.slice(0, 3).map(async (id) => {
        const raw = await this.rmq.catalog<RawProduct>(COMMANDS.catalogProductGet, { id });
        const card = await this.hydrateProductCard(raw);
        return { raw, card };
      })
    );

    if (detailed.length < 2) {
      return {
        llmResult: { error: 'Not enough products found to compare.' },
        cards: [],
        status: 'empty' as const
      };
    }

    const columns: AiComparisonColumn[] = detailed.map(({ raw, card }) => ({
      id: card.id,
      name: card.name,
      image_url: card.image_url,
      price_vnd: card.price_vnd,
      gender: card.gender || 'UNISEX',
      material: raw.attributes?.material || 'Synthetic / Mesh',
      color: raw.attributes?.color || card.variants[0]?.color || 'Multi',
      available_sizes: Array.from(
        new Set(card.variants.filter((v) => v.available_qty > 0).map((v) => v.size))
      ).slice(0, 6),
      highlight: (card.description || 'Thiết kế chính hãng Nike').slice(0, 90)
    }));

    return {
      llmResult: { compared: columns },
      cards: [
        {
          type: 'comparison_table',
          title: 'So sánh nhanh sản phẩm',
          products: columns
        }
      ],
      status: 'ok' as const
    };
  }

  private async getActivePromotions(
    args: Record<string, unknown>,
    ctx: ToolExecutionContext
  ): Promise<ToolMethodResult> {
    const subtotalVnd = Number(args.cart_subtotal_vnd ?? ctx.shopperContext.cart_subtotal_vnd ?? 0);
    const res = await this.rmq.promotion<{ data?: RawCoupon[]; items?: RawCoupon[] } | RawCoupon[]>(
      COMMANDS.promotionCouponList,
      { page: 1, limit: 15, status: 'ACTIVE' },
      { kind: 'admin', subject_id: 'nikeai-concierge' }
    );

    const rawList = Array.isArray(res)
      ? res
      : Array.isArray(res?.data)
        ? res.data
        : Array.isArray(res?.items)
          ? res.items
          : [];

    const now = Date.now();
    const vouchers: AiVoucherItem[] = rawList
      .filter((c) => {
        if (!c.code) return false;
        if (c.status && c.status !== 'ACTIVE') return false;
        if (c.starts_at && new Date(c.starts_at).getTime() > now) return false;
        if (c.ends_at && new Date(c.ends_at).getTime() < now) return false;
        if (c.usage_limit !== null && c.usage_limit !== undefined) {
          if (Number(c.usage_count ?? 0) >= Number(c.usage_limit)) return false;
        }
        return true;
      })
      .slice(0, 5)
      .map((c) => {
        const minOrder = Math.round(Number(c.min_order_minor ?? 0));
        const maxDiscount =
          c.max_discount_minor !== null && c.max_discount_minor !== undefined
            ? Math.round(Number(c.max_discount_minor))
            : null;
        const discountLabel =
          c.discount_type === 'PERCENT'
            ? `Giảm ${Number(c.percent_bps ?? 0) / 100}%`
            : `Giảm ${Math.round(Number(c.fixed_amount_minor ?? 0)).toLocaleString('vi-VN')}₫`;
        const eligible = subtotalVnd >= minOrder;
        const shortfall = eligible ? 0 : Math.max(0, minOrder - subtotalVnd);

        return {
          code: String(c.code),
          description: String(c.description || discountLabel),
          discount_label: discountLabel,
          min_order_vnd: minOrder,
          max_discount_vnd: maxDiscount,
          ends_at: c.ends_at ?? null,
          eligible,
          shortfall_vnd: shortfall
        };
      });

    if (vouchers.length === 0) {
      return {
        llmResult: { active_vouchers: [] },
        cards: [],
        status: 'empty' as const
      };
    }

    return {
      llmResult: { cart_subtotal_vnd: subtotalVnd, active_vouchers: vouchers },
      cards: [
        {
          type: 'voucher_list',
          title: 'Ưu đãi đang áp dụng',
          vouchers
        }
      ],
      status: 'ok' as const
    };
  }

  private async getMyOrders(
    args: Record<string, unknown>,
    ctx: ToolExecutionContext
  ): Promise<ToolMethodResult> {
    const orderCode = typeof args.order_code === 'string' ? args.order_code.trim() : '';
    const emailOrPhone = typeof args.email_or_phone === 'string' ? args.email_or_phone.trim() : '';

    // Case 1: Guest lookup by order_code + email_or_phone
    if (!ctx.user && orderCode && emailOrPhone) {
      const found = await this.rmq.order<RawOrder>(
        COMMANDS.orderLookup,
        { order_code: orderCode, email_or_phone: emailOrPhone },
        { kind: 'guest' }
      );
      if (found && found.order_code) {
        const item = this.mapOrderItem(found);
        return {
          llmResult: { orders: [item] },
          cards: [{ type: 'order_status', title: 'Kết quả tra cứu đơn hàng', orders: [item] }],
          status: 'ok' as const
        };
      }
    }

    // Case 2: Unauthenticated guest asking for personal orders -> secure login prompt
    if (!ctx.user) {
      return {
        llmResult: {
          auth_required: true,
          message: 'Shopper is not signed in. Invite them to Sign In or provide order_code + email/phone.'
        },
        cards: [
          {
            type: 'login_prompt',
            title: 'Đăng nhập để xem đơn hàng của bạn',
            description:
              'Đăng nhập tài khoản Nike Member để tra cứu nhanh tiến độ giao hàng, hoặc dùng trang Track Order nếu bạn mua với tư cách khách.',
            show_track_order: true
          }
        ],
        status: 'auth_required' as const
      };
    }

    // Case 3: Verified JWT Member -> strictly scoped to ctx.user.user_id
    const limit = Math.max(1, Math.min(5, Number(args.limit) || 3));
    const res = await this.rmq.order<{ data?: RawOrder[]; items?: RawOrder[] } | RawOrder[]>(
      COMMANDS.orderList,
      { page: 1, limit },
      { kind: 'customer', subject_id: String(ctx.user.user_id) }
    );
    const rawOrders = Array.isArray(res)
      ? res
      : Array.isArray(res?.data)
        ? res.data
        : Array.isArray(res?.items)
          ? res.items
          : [];

    const orders = rawOrders.slice(0, limit).map((o) => this.mapOrderItem(o));
    if (orders.length === 0) {
      return {
        llmResult: { orders: [] },
        cards: [],
        status: 'empty' as const
      };
    }

    return {
      llmResult: { orders },
      cards: [
        {
          type: 'order_status',
          title: 'Đơn hàng gần nhất của bạn',
          orders
        }
      ],
      status: 'ok' as const
    };
  }

  private mapOrderItem(o: RawOrder) {
    return {
      id: Number(o.id ?? 0),
      order_code: String(o.order_code || `#${o.id}`),
      status: String(o.status || 'PENDING'),
      payment_status: o.payment_status ? String(o.payment_status) : undefined,
      total_vnd: Math.round(Number(o.total_minor ?? o.grand_total_minor ?? o.total_vnd ?? 0)),
      item_count: Array.isArray(o.items) ? o.items.length : 1,
      created_at: o.created_at ? String(o.created_at) : new Date().toISOString()
    };
  }

  private async getMyLoyalty(ctx: ToolExecutionContext): Promise<ToolMethodResult> {
    if (!ctx.user) {
      return {
        llmResult: { auth_required: true },
        cards: [
          {
            type: 'login_prompt',
            title: 'Đăng nhập để kiểm tra điểm Nike Member',
            description: 'Đăng nhập để xem số dư điểm thưởng và quy đổi giảm giá trực tiếp khi thanh toán.',
            show_track_order: false
          }
        ],
        status: 'auth_required' as const
      };
    }

    const res = await this.rmq.customer<{
      balance_points?: number;
      points_balance?: number;
      available_points?: number;
      posted_points?: number;
      points?: number;
      tier?: string;
    }>(
      COMMANDS.customerLoyaltyBalanceGet,
      { customer_id: ctx.user.user_id },
      { kind: 'customer', subject_id: String(ctx.user.user_id) }
    );

    const available = Math.max(
      0,
      Math.round(Number(res?.available_points ?? res?.balance_points ?? res?.points_balance ?? res?.points ?? 0))
    );
    const tierPoints = Math.max(
      0,
      Math.round(Number(res?.posted_points ?? available))
    );
    const vndPerPoint = Number(process.env.V2_ORDER_LOYALTY_VND_PER_POINT) || 1;
    const estimatedVnd = Math.round(available * vndPerPoint);
    const tier =
      res?.tier ||
      (tierPoints >= 5000
        ? 'Nike Platinum'
        : tierPoints >= 2000
          ? 'Nike Gold'
          : tierPoints >= 500
            ? 'Nike Silver'
            : 'Nike Member');

    return {
      llmResult: { points_balance: available, estimated_value_vnd: estimatedVnd, tier_label: tier },
      cards: [
        {
          type: 'loyalty_summary',
          title: 'Điểm thưởng Nike Member',
          points_balance: available,
          estimated_value_vnd: estimatedVnd,
          tier_label: tier,
          note:
            available > 0
              ? 'Bạn có thể quy đổi điểm trực tiếp tại bước thanh toán Checkout.'
              : 'Hoàn tất đơn hàng để tích lũy điểm thưởng đổi ưu đãi cho lần mua kế tiếp.'
        }
      ],
      status: 'ok' as const
    };
  }

  private async recommendSize(
    args: Record<string, unknown>,
    ctx: ToolExecutionContext
  ): Promise<ToolMethodResult> {
    const rec = recommendNikeSize({
      foot_length_cm: typeof args.foot_length_cm === 'number' ? args.foot_length_cm : undefined,
      current_eu: typeof args.current_eu === 'number' ? args.current_eu : undefined,
      current_us: typeof args.current_us === 'number' ? args.current_us : undefined,
      foot_width:
        args.foot_width === 'slim' || args.foot_width === 'regular' || args.foot_width === 'wide'
          ? args.foot_width
          : undefined,
      sport:
        args.sport === 'running' ||
        args.sport === 'basketball' ||
        args.sport === 'football' ||
        args.sport === 'lifestyle'
          ? args.sport
          : undefined,
      gender:
        args.gender === 'MEN' || args.gender === 'WOMEN' || args.gender === 'KIDS'
          ? args.gender
          : undefined
    });

    // If shopper is currently viewing a product, cross-check stock for the recommended size
    let stockMatch:
      | {
          product_id: number;
          product_name: string;
          size: string;
          in_stock: boolean;
          available_qty: number;
        }
      | undefined;

    const viewingId = ctx.shopperContext.viewing_product_id;
    if (viewingId && viewingId > 0) {
      try {
        const raw = await this.rmq.catalog<RawProduct>(COMMANDS.catalogProductGet, { id: viewingId });
        const variants = this.normalizeVariants(raw);
        const euNumStr = String(rec.adjusted_eu);
        const euRoundedStr = String(Math.round(rec.adjusted_eu));
        const match =
          variants.find((v) => v.size === euNumStr) ||
          variants.find((v) => v.size === euRoundedStr);
        if (match) {
          stockMatch = {
            product_id: viewingId,
            product_name: String(raw.name || 'Sản phẩm đang xem'),
            size: match.size,
            in_stock: match.available_qty > 0,
            available_qty: match.available_qty
          };
        }
      } catch {
        // Optional enrichment; ignore if unavailable
      }
    }

    return {
      llmResult: { ...rec, stock_match: stockMatch },
      cards: [
        {
          type: 'size_guide',
          title: 'Tư vấn Size chuẩn Nike',
          recommended_eu: rec.recommended_eu,
          recommended_us: rec.recommended_us,
          foot_length_cm: rec.foot_length_cm,
          fit_note: rec.fit_note,
          stock_match: stockMatch
        }
      ],
      status: 'ok' as const
    };
  }

  private normalizeSizeToken(raw?: unknown): string | undefined {
    if (typeof raw !== 'string' && typeof raw !== 'number') return undefined;
    const cleaned = String(raw)
      .replace(/^(?:eu|us|size|cỡ)\s*/i, '')
      .trim();
    return cleaned.length > 0 ? cleaned : undefined;
  }

  private async resolveProductIdForCart(
    args: Record<string, unknown>,
    ctx: ToolExecutionContext
  ): Promise<number | null> {
    const explicitId = Number(args.product_id);
    if (Number.isInteger(explicitId) && explicitId > 0) return explicitId;

    const rawName = typeof args.product_name === 'string' ? args.product_name.trim() : '';
    if (rawName && ctx.shopperContext.recent_products?.length) {
      const lower = rawName.toLowerCase();
      const matchedRecent = ctx.shopperContext.recent_products.find(
        (p) =>
          p.name.toLowerCase().includes(lower) ||
          lower.includes(p.name.toLowerCase()) ||
          lower
            .split(/\s+/)
            .filter((t) => t.length >= 2)
            .every((tok) => p.name.toLowerCase().includes(tok))
      );
      if (matchedRecent) return matchedRecent.id;
    }

    if (rawName) {
      const found = await this.runCatalogSearchRaw({ q: rawName, limit: 1 }).catch(() => []);
      const firstId = Number(found[0]?.id);
      if (Number.isInteger(firstId) && firstId > 0) return firstId;
    }

    if (ctx.shopperContext.viewing_product_id && ctx.shopperContext.viewing_product_id > 0) {
      return ctx.shopperContext.viewing_product_id;
    }

    if (ctx.shopperContext.recent_products?.length) {
      return ctx.shopperContext.recent_products[0].id;
    }

    return null;
  }

  private async addToCart(
    args: Record<string, unknown>,
    ctx: ToolExecutionContext
  ): Promise<ToolMethodResult> {
    const productId = await this.resolveProductIdForCart(args, ctx);
    if (!productId) {
      return {
        llmResult: {
          status: 'PRODUCT_NOT_FOUND',
          message: 'Ask the user which specific Nike product they would like to add to their bag.'
        },
        cards: [],
        clientActions: [],
        status: 'empty'
      };
    }

    const quantity = Math.max(1, Math.min(10, Math.round(Number(args.quantity) || 1)));
    const raw = await this.rmq.catalog<RawProduct>(COMMANDS.catalogProductGet, { id: productId });
    const cardItem = await this.hydrateProductCard(raw);

    const inStockVariants = cardItem.variants.filter((v) => v.available_qty > 0);
    if (inStockVariants.length === 0) {
      return {
        llmResult: {
          status: 'OUT_OF_STOCK',
          product_name: cardItem.name,
          available_sizes: [],
          available_colors: []
        },
        cards: [],
        clientActions: [],
        status: 'empty'
      };
    }

    const distinctColors = Array.from(new Set(inStockVariants.map((v) => v.color)));
    const distinctSizes = Array.from(new Set(inStockVariants.map((v) => v.size)));

    // Use explicit size from args, or auto-inherit last_recommended_size if user did not specify one
    const requestedSize =
      this.normalizeSizeToken(args.size) ||
      this.normalizeSizeToken(ctx.shopperContext.last_recommended_size);
    const requestedColor =
      typeof args.color === 'string' && args.color.trim() ? args.color.trim() : undefined;

    const matchColor = (v: AiProductVariantOption, targetColor: string) =>
      v.color.toLowerCase() === targetColor.toLowerCase() ||
      v.color.toLowerCase().includes(targetColor.toLowerCase()) ||
      targetColor.toLowerCase().includes(v.color.toLowerCase());

    const matchSize = (v: AiProductVariantOption, targetSize: string) =>
      v.size.toLowerCase() === targetSize.toLowerCase() ||
      String(Math.round(Number(v.size))) === String(Math.round(Number(targetSize)));

    // Determine missing required slots without ever asking redundant questions
    const colorMatchedPool = requestedColor
      ? inStockVariants.filter((v) => matchColor(v, requestedColor))
      : distinctColors.length === 1
        ? inStockVariants
        : [];

    const sizeMatchedPool = requestedSize
      ? (colorMatchedPool.length > 0 ? colorMatchedPool : inStockVariants).filter((v) =>
          matchSize(v, requestedSize)
        )
      : distinctSizes.length === 1
        ? colorMatchedPool.length > 0
          ? colorMatchedPool
          : inStockVariants
        : [];

    // Case A: User explicitly requested a size or color that is currently OUT OF STOCK
    if ((requestedSize && sizeMatchedPool.length === 0) || (requestedColor && colorMatchedPool.length === 0)) {
      const note = requestedSize
        ? `Size ${requestedSize} hiện tạm hết hàng — vui lòng chọn size đang có sẵn bên dưới:`
        : `Màu "${requestedColor}" hiện tạm hết hàng — vui lòng chọn màu đang có sẵn bên dưới:`;
      return {
        llmResult: {
          status: 'OUT_OF_STOCK',
          product_id: cardItem.id,
          product_name: cardItem.name,
          requested_size: requestedSize,
          requested_color: requestedColor,
          available_colors: distinctColors,
          available_sizes: distinctSizes
        },
        cards: [
          {
            type: 'variant_picker',
            title: `Chọn phân loại còn hàng · ${cardItem.name}`,
            product_id: cardItem.id,
            product_name: cardItem.name,
            price_vnd: cardItem.price_vnd,
            image_url: cardItem.image_url,
            quantity,
            colors: distinctColors,
            variants: inStockVariants,
            missing_fields: [
              ...(distinctColors.length > 1 ? (['color'] as const) : []),
              ...(distinctSizes.length > 1 ? (['size'] as const) : [])
            ],
            out_of_stock_note: note
          }
        ],
        clientActions: [],
        status: 'ok'
      };
    }

    // Case B: Missing required size and/or color -> return 1-tap Variant Picker Card
    const missingFields: Array<'color' | 'size'> = [];
    if (distinctColors.length > 1 && !requestedColor) {
      missingFields.push('color');
    }
    if (distinctSizes.length > 1 && !requestedSize) {
      missingFields.push('size');
    }

    if (missingFields.length > 0) {
      return {
        llmResult: {
          status: 'NEED_VARIANT_SELECTION',
          product_id: cardItem.id,
          product_name: cardItem.name,
          price_vnd: cardItem.price_vnd,
          missing_fields: missingFields,
          available_colors: distinctColors,
          available_sizes: distinctSizes
        },
        cards: [
          {
            type: 'variant_picker',
            title:
              missingFields.includes('color') && missingFields.includes('size')
                ? 'Chọn màu & size để thêm vào giỏ'
                : missingFields.includes('color')
                  ? 'Chọn màu để thêm vào giỏ'
                  : 'Chọn size để thêm vào giỏ',
            product_id: cardItem.id,
            product_name: cardItem.name,
            price_vnd: cardItem.price_vnd,
            image_url: cardItem.image_url,
            quantity,
            colors: distinctColors,
            variants: inStockVariants,
            missing_fields: missingFields
          }
        ],
        clientActions: [],
        status: 'ok'
      };
    }

    // Case C: Unique in-stock variant resolved! Perform authoritative live Inventory check.
    const chosen = sizeMatchedPool[0] || colorMatchedPool[0] || inStockVariants[0];
    let liveAvailable = chosen.available_qty;
    try {
      const live = await this.rmq.inventory<{ available_qty?: number }>(
        COMMANDS.inventoryAvailabilityGet,
        { variant_id: chosen.id },
        { kind: 'system' }
      );
      if (live && typeof live.available_qty === 'number') {
        liveAvailable = Math.max(0, live.available_qty);
        chosen.available_qty = liveAvailable;
      }
    } catch {
      // Fallback to synced catalog stock projection if inventory RPC is briefly busy
    }

    if (liveAvailable < quantity) {
      const remaining = inStockVariants.filter((v) => v.id !== chosen.id && v.available_qty >= quantity);
      return {
        llmResult: {
          status: 'OUT_OF_STOCK',
          product_name: cardItem.name,
          requested_size: chosen.size,
          available_qty: liveAvailable,
          available_sizes: remaining.map((v) => v.size)
        },
        cards: remaining.length
          ? [
              {
                type: 'variant_picker',
                title: `Chọn size thay thế · ${cardItem.name}`,
                product_id: cardItem.id,
                product_name: cardItem.name,
                price_vnd: cardItem.price_vnd,
                image_url: cardItem.image_url,
                quantity,
                colors: Array.from(new Set(remaining.map((v) => v.color))),
                variants: remaining,
                missing_fields: ['size'],
                out_of_stock_note: `Size ${chosen.size} hiện chỉ còn ${liveAvailable} sản phẩm. Bạn chọn size khác bên dưới nhé:`
              }
            ]
          : [],
        clientActions: [],
        status: 'ok'
      };
    }

    // Persist directly to Customer Cart Service if shopper is authenticated Member
    let serverSynced = false;
    if (ctx.user?.user_id) {
      try {
        await this.rmq.customer(
          COMMANDS.customerCartItemAdd,
          {
            customer_id: ctx.user.user_id,
            session_id: null,
            variant_id: chosen.id,
            quantity,
            idempotency_key: randomUUID()
          },
          { kind: 'customer', subject_id: String(ctx.user.user_id) }
        );
        serverSynced = true;
      } catch (err) {
        this.logger.warn(
          `AI add_to_cart server sync skipped: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    const clientAction: AiClientAction = {
      type: 'ADD_TO_CART',
      server_synced: serverSynced,
      quantity,
      product: {
        id: cardItem.id,
        name: cardItem.name,
        price: cardItem.price_vnd,
        base_price_vnd: cardItem.price_vnd,
        description: cardItem.description || cardItem.category_label || 'Nike Performance',
        category: cardItem.category_label || 'Nike',
        images: [{ image_url: cardItem.image_url }],
        product_images: [{ image_url: cardItem.image_url }],
        product_variants: cardItem.variants
      },
      variant: chosen
    };

    return {
      llmResult: {
        status: 'ADDED',
        product_id: cardItem.id,
        product_name: cardItem.name,
        price_vnd: cardItem.price_vnd,
        size: chosen.size,
        color: chosen.color,
        quantity,
        server_synced: serverSynced
      },
      cards: [
        {
          type: 'cart_added',
          title: 'Đã thêm vào giỏ hàng',
          product_id: cardItem.id,
          product_name: cardItem.name,
          price_vnd: cardItem.price_vnd,
          image_url: cardItem.image_url,
          variant_id: chosen.id,
          size: chosen.size,
          color: chosen.color,
          quantity,
          server_synced: serverSynced
        }
      ],
      clientActions: [clientAction],
      status: 'ok'
    };
  }

  private tokenizeModelText(text: string): string[] {
    return text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length >= 1 && !MODEL_STOP_WORDS.has(t));
  }

  private expandColorTerms(color: string): string[] {
    const lower = color.trim().toLowerCase();
    if (!lower) return [];
    for (const group of COLOR_ALIAS_GROUPS) {
      if (group.some((alias) => lower === alias || lower.includes(alias))) {
        return Array.from(new Set([lower, ...group]));
      }
    }
    return [lower];
  }

  private itemMatchesColor(item: AiProductCardItem, raw: RawProduct, primaryColor: string): boolean {
    const terms = this.expandColorTerms(primaryColor);
    if (terms.length === 0) return false;
    const haystack = [
      ...item.variants.map((v) => v.color),
      raw.attributes?.color || '',
      item.name,
      item.description || ''
    ]
      .join(' ')
      .toLowerCase();
    return terms.some((term) => haystack.includes(term));
  }

  private itemHasExplicitColors(item: AiProductCardItem, raw: RawProduct): boolean {
    if (raw.attributes?.color && raw.attributes.color.trim() && raw.attributes.color.toLowerCase() !== 'multi') {
      return true;
    }
    return item.variants.some((v) => {
      const c = v.color.trim().toLowerCase();
      return c.length > 0 && c !== 'default' && c !== 'multi';
    });
  }

  private async listCatalogProductsRaw(): Promise<RawProduct[]> {
    const listRes = await this.rmq.catalog<{ data?: RawProduct[]; items?: RawProduct[] } | RawProduct[]>(
      COMMANDS.catalogProductList,
      { page: 1, limit: 24, status: 'PUBLISHED' }
    );
    if (Array.isArray(listRes)) return listRes;
    if (Array.isArray(listRes?.data)) return listRes.data;
    if (Array.isArray(listRes?.items)) return listRes.items;
    return [];
  }

  private async findSimilarProductsByImage(args: Record<string, unknown>): Promise<ToolMethodResult> {
    if (args.is_product_image === false) {
      return {
        llmResult: { match_level: 'not_a_product', items: [] },
        cards: [],
        status: 'empty'
      };
    }

    const detectedModel = typeof args.detected_model === 'string' ? args.detected_model.trim() : '';
    const coreFamily = typeof args.core_family === 'string' ? args.core_family.trim() : '';
    const category = typeof args.category === 'string' ? args.category.trim() : '';
    const primaryColor = typeof args.primary_color === 'string' ? args.primary_color.trim() : '';
    const gender =
      typeof args.gender === 'string' && ['MEN', 'WOMEN', 'UNISEX', 'KIDS'].includes(args.gender.toUpperCase())
        ? args.gender.toUpperCase()
        : undefined;
    const styleKeywords = Array.isArray(args.style_keywords)
      ? args.style_keywords
          .filter((k): k is string => typeof k === 'string' && k.trim().length > 0)
          .map((k) => k.trim())
          .slice(0, 4)
      : [];
    const maxPriceVnd =
      typeof args.max_price_vnd === 'number' && Number.isFinite(args.max_price_vnd) && args.max_price_vnd > 0
        ? Math.round(args.max_price_vnd)
        : undefined;

    let candidates: RawProduct[] = [];
    let matchLevel: 'exact' | 'same_model_other_color' | 'similar_style' = 'similar_style';

    // Tier 1 (exact): search detected_model (or core_family) with primary_color (+ optional gender / max_price_vnd)
    const tier1Query = detectedModel || coreFamily;
    if (tier1Query) {
      candidates = await this.runCatalogSearchRaw({
        q: tier1Query,
        color: primaryColor || undefined,
        gender,
        price_max: maxPriceVnd,
        limit: 8
      });
      if (candidates.length === 0 && gender) {
        candidates = await this.runCatalogSearchRaw({
          q: tier1Query,
          color: primaryColor || undefined,
          price_max: maxPriceVnd,
          limit: 8
        });
      }
      if (candidates.length > 0) {
        matchLevel = 'exact';
      }
    }

    // Tier 2 (same_model_other_color): relax color on detected_model, then broaden to core_family without color
    if (candidates.length === 0) {
      if (detectedModel) {
        candidates = await this.runCatalogSearchRaw({
          q: detectedModel,
          gender,
          price_max: maxPriceVnd,
          limit: 8
        });
        if (candidates.length === 0 && gender) {
          candidates = await this.runCatalogSearchRaw({
            q: detectedModel,
            price_max: maxPriceVnd,
            limit: 8
          });
        }
      }
      if (candidates.length === 0 && coreFamily && coreFamily.toLowerCase() !== detectedModel.toLowerCase()) {
        candidates = await this.runCatalogSearchRaw({
          q: coreFamily,
          gender,
          price_max: maxPriceVnd,
          limit: 8
        });
        if (candidates.length === 0 && gender) {
          candidates = await this.runCatalogSearchRaw({
            q: coreFamily,
            price_max: maxPriceVnd,
            limit: 8
          });
        }
      }
      if (candidates.length > 0) {
        matchLevel = 'same_model_other_color';
      }
    }

    // Tier 3 (similar_style): search by category + color / style_keywords, or rank published catalog list
    if (candidates.length === 0) {
      if (category) {
        const categoryQuery = this.resolveSynonymQuery(category) || category;
        candidates = await this.runCatalogSearchRaw({
          q: categoryQuery,
          color: primaryColor || undefined,
          gender,
          price_max: maxPriceVnd,
          limit: 8
        });
        if (candidates.length === 0 && primaryColor) {
          candidates = await this.runCatalogSearchRaw({
            q: categoryQuery,
            gender,
            price_max: maxPriceVnd,
            limit: 8
          });
        }
        if (candidates.length === 0 && gender) {
          candidates = await this.runCatalogSearchRaw({
            q: categoryQuery,
            price_max: maxPriceVnd,
            limit: 8
          });
        }
      }

      if (candidates.length === 0 && styleKeywords.length > 0) {
        const kwQuery = styleKeywords.join(' ');
        candidates = await this.runCatalogSearchRaw({
          q: kwQuery,
          color: primaryColor || undefined,
          price_max: maxPriceVnd,
          limit: 8
        });
        if (candidates.length === 0 && primaryColor) {
          candidates = await this.runCatalogSearchRaw({
            q: kwQuery,
            price_max: maxPriceVnd,
            limit: 8
          });
        }
      }

      if (candidates.length === 0) {
        const listed = await this.listCatalogProductsRaw().catch(() => []);
        candidates = listed.filter((p) => {
          if (maxPriceVnd !== undefined && this.normalizePrice(p) > maxPriceVnd) return false;
          return true;
        });
      }

      if (candidates.length === 0) {
        candidates = await this.runCatalogSearchRaw({
          q: 'Nike',
          price_max: maxPriceVnd,
          limit: 8
        });
      }

      if (candidates.length > 0) {
        matchLevel = 'similar_style';
      }
    }

    // Deduplicate candidates by numeric ID
    const deduped: RawProduct[] = [];
    const seenIds = new Set<number>();
    for (const raw of candidates) {
      const id = Number(raw.id);
      if (!Number.isInteger(id) || id <= 0 || seenIds.has(id)) continue;
      if (maxPriceVnd !== undefined && this.normalizePrice(raw) > maxPriceVnd) continue;
      seenIds.add(id);
      deduped.push(raw);
    }

    if (deduped.length === 0) {
      return {
        llmResult: { match_level: 'similar_style', found: 0, items: [] },
        cards: [],
        status: 'empty'
      };
    }

    // Hydrate top candidate pool (same AiProductCardItem builder used by search_catalog)
    const pool = deduped.slice(0, 8);
    const hydratedPairs = await Promise.all(
      pool.map(async (raw) => ({
        raw,
        card: await this.hydrateProductCard(raw)
      }))
    );

    // Honesty guard: if Tier 1 matched model but explicit colors exist and none match primaryColor, downgrade matchLevel
    if (matchLevel === 'exact' && primaryColor) {
      const hasAnyExplicitColor = hydratedPairs.some(({ raw, card }) => this.itemHasExplicitColors(card, raw));
      const hasAnyColorMatch = hydratedPairs.some(({ raw, card }) =>
        this.itemMatchesColor(card, raw, primaryColor)
      );
      if (hasAnyExplicitColor && !hasAnyColorMatch) {
        matchLevel = 'same_model_other_color';
      }
    }

    // Score & rank: exact model token hit > core family hit > color match > in_stock
    const detectedLower = detectedModel.toLowerCase();
    const detectedTokens = this.tokenizeModelText(detectedModel);
    const familyLower = coreFamily.toLowerCase();
    const familyTokens = this.tokenizeModelText(coreFamily);
    const categoryLower = category.toLowerCase();
    const styleLower = styleKeywords.map((k) => k.toLowerCase());

    const scored = hydratedPairs.map(({ raw, card }) => {
      const nameLower = card.name.toLowerCase();
      const metaLower = `${card.name} ${card.description || ''} ${card.category_label || ''} ${card.brand || ''}`.toLowerCase();
      let score = 0;

      // 1. Exact model token hit (highest weight)
      if (detectedLower && nameLower.includes(detectedLower)) {
        score += 60;
      }
      for (const tok of detectedTokens) {
        if (nameLower.includes(tok)) {
          score += 25;
        }
      }

      // 2. Core family hit
      if (familyLower && nameLower.includes(familyLower)) {
        score += 35;
      }
      for (const tok of familyTokens) {
        if (nameLower.includes(tok)) {
          score += 15;
        }
      }

      // 3. Color match
      if (primaryColor && this.itemMatchesColor(card, raw, primaryColor)) {
        score += 12;
      }

      // 4. Category / style keywords / gender
      if (categoryLower && metaLower.includes(categoryLower)) {
        score += 8;
      }
      for (const kw of styleLower) {
        if (metaLower.includes(kw)) {
          score += 4;
        }
      }
      if (gender && card.gender) {
        if (card.gender.toUpperCase() === gender) score += 4;
        else if (card.gender.toUpperCase() === 'UNISEX') score += 2;
      }

      // 5. In-stock tie-breaker
      if (card.in_stock) {
        score += 5;
      }

      return { card, score };
    });

    scored.sort((a, b) => b.score - a.score);
    const topItems = scored.slice(0, 4).map((entry) => entry.card);

    const cardTitle =
      matchLevel === 'exact'
        ? 'Mẫu giày khớp với ảnh của bạn'
        : matchLevel === 'same_model_other_color'
          ? 'Cùng dòng sản phẩm (màu khác đang có sẵn)'
          : 'Các mẫu tương tự với ảnh của bạn';

    const cards: AiRichCard[] = [
      {
        type: 'product_carousel',
        title: cardTitle,
        items: topItems
      }
    ];

    return {
      llmResult: {
        match_level: matchLevel,
        found: topItems.length,
        detected_model: detectedModel || undefined,
        core_family: coreFamily || undefined,
        primary_color: primaryColor || undefined,
        items: topItems.map((p) => ({
          id: p.id,
          name: p.name,
          price_vnd: p.price_vnd,
          gender: p.gender,
          in_stock: p.in_stock,
          available_colors: Array.from(new Set(p.variants.map((v) => v.color))),
          available_sizes: p.variants.filter((v) => v.available_qty > 0).map((v) => v.size),
          description: p.description?.slice(0, 80)
        }))
      },
      cards,
      status: 'ok'
    };
  }
}
