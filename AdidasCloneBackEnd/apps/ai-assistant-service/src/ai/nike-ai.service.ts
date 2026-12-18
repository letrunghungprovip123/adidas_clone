import { Injectable, Logger, Optional } from '@nestjs/common';
import type { ModelMessage } from 'ai';
import type { GatewayUser } from '../../../../libs/bff-core/src';
import { MetricsService } from '../../../../libs/observability/src';
import type {
  AiChatRequestInput,
  AiChatResponse,
  AiClientAction,
  AiRichCard,
  AiToolTraceEntry
} from './ai.types';
import { AiFallbackService } from './ai-fallback.service';
import { NikeAiToolsRegistry, type ToolExecutionContext } from './ai-tools.registry';
import { GeminiClientService } from './gemini-client.service';

const MAX_AGENT_STEPS = 3;
const TOTAL_BUDGET_MS = 22_000;

@Injectable()
export class NikeAiService {
  private readonly logger = new Logger(NikeAiService.name);

  constructor(
    private readonly gemini: GeminiClientService,
    private readonly tools: NikeAiToolsRegistry,
    private readonly fallback: AiFallbackService,
    @Optional() private readonly metrics?: MetricsService
  ) {}

  async chat(input: AiChatRequestInput, user: GatewayUser | null): Promise<AiChatResponse> {
    const startedAt = Date.now();
    const ctx: ToolExecutionContext = {
      user,
      shopperContext: input.context || {}
    };

    if (!this.gemini.isConfigured()) {
      const fb = await this.fallback.respond(input, ctx);
      this.metrics?.recordAiChat('fallback', 'ok');
      return {
        reply: fb.reply,
        cards: fb.cards,
        client_actions: fb.clientActions,
        follow_ups: fb.followUps,
        tool_trace: fb.toolTrace,
        meta: {
          mode: 'fallback',
          engine: 'grounded-fallback',
          model: 'deterministic-concierge',
          latency_ms: Date.now() - startedAt,
          authenticated: Boolean(user)
        }
      };
    }

    try {
      const result = await this.runVercelSdkAgent(input, ctx);
      this.metrics?.recordAiChat('gemini', 'ok');
      return {
        reply: result.reply,
        cards: result.cards,
        client_actions: result.clientActions,
        follow_ups: result.followUps,
        tool_trace: result.toolTrace,
        meta: {
          mode: 'gemini',
          engine: 'vercel-ai-sdk',
          model: this.gemini.getModel(),
          latency_ms: Date.now() - startedAt,
          authenticated: Boolean(user),
          steps: result.stepsCount
        }
      };
    } catch (err) {
      this.logger.warn(
        `Vercel AI SDK agent degraded to grounded fallback: ${err instanceof Error ? err.message : String(err)}`
      );
      const fb = await this.fallback.respond(input, ctx);
      this.metrics?.recordAiChat('fallback', 'ok');
      return {
        reply: fb.reply,
        cards: fb.cards,
        client_actions: fb.clientActions,
        follow_ups: fb.followUps,
        tool_trace: fb.toolTrace,
        meta: {
          mode: 'fallback',
          engine: 'grounded-fallback',
          model: 'deterministic-concierge',
          latency_ms: Date.now() - startedAt,
          authenticated: Boolean(user)
        }
      };
    }
  }

  private buildSystemInstruction(ctx: ToolExecutionContext): string {
    const shopperMeta: Record<string, unknown> = {
      auth: Boolean(ctx.user),
      page: ctx.shopperContext.pathname ?? '/'
    };
    if (ctx.shopperContext.viewing_product_id) {
      shopperMeta.viewing_id = ctx.shopperContext.viewing_product_id;
    }
    if ((ctx.shopperContext.cart_item_count ?? 0) > 0) {
      shopperMeta.cart = {
        count: ctx.shopperContext.cart_item_count,
        subtotal_vnd: ctx.shopperContext.cart_subtotal_vnd ?? 0
      };
    }
    if (ctx.shopperContext.recent_products?.length) {
      shopperMeta.recent = ctx.shopperContext.recent_products
        .slice(0, 4)
        .map((p) => ({ id: p.id, name: p.name }));
    }
    if (ctx.shopperContext.last_recommended_size) {
      shopperMeta.last_size = ctx.shopperContext.last_recommended_size;
    }

    return [
      'You are NikeAI, the friendly Nike Storefront shopping concierge.',
      '- Reply in the exact language of the user (Vietnamese or English), concise (2-4 sentences). Rich UI cards render automatically below your reply.',
      '- Skip tools for pure greetings, identity, or follow-up opinion questions about products ALREADY compared/shown in recent turns (e.g. "đôi nào hợp với tôi hơn") — answer directly from history without re-calling compare_products.',
      '- Whenever the user asks to find, compare, check stock/size/vouchers/orders, ALWAYS call the matching tool immediately.',
      '- When the user attaches an image, examine it carefully. If it does NOT show shoes, sportswear, or sports accessories, politely explain that you only identify Nike footwear/apparel products and skip calling tools.',
      '- If the attached image DOES show shoes, apparel, or sports accessories, call find_similar_products_by_image immediately with your best detected_model, core_family, category, primary_color, gender, and style_keywords.',
      '- Be completely honest about match_level from find_similar_products_by_image: if exact, confirm the exact match; if same_model_other_color, mention the store carries that line in other available colors; if similar_style, clarify the exact shoe in the photo is not currently in stock and present the closest alternatives from tool results.',
      '- When the user asks to add/buy a product ("thêm vào giỏ", "mua đôi này", "lấy size 41"), ALWAYS call add_to_cart. If status=ADDED, confirm it has been added to their bag and they can view cart below. If status=NEED_VARIANT_SELECTION, briefly ask for only the missing_fields (size/color) shown on the picker card.',
      '- NEVER invent SKUs, prices, stock, sizes, vouchers, or orders; ground every fact in tool results. For "2 mẫu đầu", use CTX.recent IDs; for "đôi này", use CTX.viewing_id.',
      '- End with one line: `FOLLOW_UPS: q1 | q2 | q3` (3 short next questions in user language).',
      `CTX:${JSON.stringify(shopperMeta)}`
    ].join('\n');
  }

  private parseReplyAndFollowUps(
    rawText: string,
    cards: AiRichCard[],
    userMessage: string,
    isVisualSearch = false
  ): { reply: string; followUps: string[] } {
    const lines = rawText.split('\n');
    let followUps: string[] = [];
    const keptLines: string[] = [];

    for (const line of lines) {
      const trimmed = line.trim();
      if (/^FOLLOW_UPS\s*:/i.test(trimmed)) {
        const extracted = trimmed
          .replace(/^FOLLOW_UPS\s*:/i, '')
          .split('|')
          .map((s) => s.replace(/^[-•*\d.)\s]+/, '').trim())
          .filter((s) => s.length >= 3 && s.length <= 64)
          .slice(0, 3);
        if (extracted.length > 0) {
          followUps = extracted;
        }
      } else {
        keptLines.push(line);
      }
    }

    const reply = keptLines.join('\n').trim();
    if (followUps.length === 0) {
      followUps = this.defaultFollowUps(cards, userMessage, isVisualSearch);
    }

    return { reply, followUps };
  }

  private defaultFollowUps(cards: AiRichCard[], userMessage: string, isVisualSearch = false): string[] {
    const isVi =
      /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]|giày|chạy|đơn|mã|giảm|triệu/i.test(
        userMessage
      );
    const hasProduct = cards.some((c) => c.type === 'product_carousel');
    const hasVoucher = cards.some((c) => c.type === 'voucher_list');
    const hasSize = cards.some((c) => c.type === 'size_guide');

    if (isVisualSearch && hasProduct) {
      return isVi
        ? ['So sánh 2 mẫu đầu tiên', 'Tư vấn chọn size chuẩn Nike', 'Thêm mẫu đầu tiên vào giỏ']
        : ['Compare top 2 matches', 'Help me find my Nike size', 'Add the first pick to bag'];
    }
    if (hasProduct) {
      return isVi
        ? ['So sánh 2 mẫu đầu tiên', 'Có mã giảm giá nào không?', 'Chân 26.5cm mang size mấy?']
        : ['Compare top 2 picks', 'Any active promo codes?', 'What size fits 26.5cm?'];
    }
    if (hasVoucher) {
      return isVi
        ? ['Tìm giày chạy bộ bán chạy', 'Gợi ý mẫu dưới 3 triệu', 'Kiểm tra đơn hàng của tôi']
        : ['Best running shoes', 'Shoes under 3M VND', 'Track my order'];
    }
    if (hasSize) {
      return isVi
        ? ['Tìm giày chạy bộ êm chân', 'Có mã giảm giá nào không?', 'So sánh Pegasus và Air Force 1']
        : ['Most cushioned running shoes', 'Any active promo codes?', 'Compare Pegasus & Air Force 1'];
    }
    return isVi
      ? ['Gợi ý giày chạy bộ dưới 3 triệu', 'Có mã giảm giá nào không?', 'Tư vấn chọn size Nike']
      : ['Running shoes under 3M VND', 'Check active promo codes', 'Find my Nike size'];
  }

  private mergeCards(existing: AiRichCard[], incoming: AiRichCard[]): AiRichCard[] {
    const next = [...existing];
    for (const card of incoming) {
      const idx = next.findIndex((c) => c.type === card.type);
      if (idx >= 0) {
        next[idx] = card;
      } else {
        next.push(card);
      }
    }
    return next.slice(0, 3);
  }

  private async runVercelSdkAgent(
    input: AiChatRequestInput,
    ctx: ToolExecutionContext
  ): Promise<{
    reply: string;
    cards: AiRichCard[];
    clientActions: AiClientAction[];
    followUps: string[];
    toolTrace: AiToolTraceEntry[];
    stepsCount: number;
  }> {
    let cards: AiRichCard[] = [];
    const clientActions: AiClientAction[] = [];
    const toolTrace: AiToolTraceEntry[] = [];
    const seenAddKeys = new Set<string>();

    const sdkTools = this.tools.buildSdkTools(ctx, (out) => {
      cards = this.mergeCards(cards, out.cards);
      for (const act of out.clientActions) {
        const key = `${act.type}:${act.product.id}:${act.variant.id}`;
        if (!seenAddKeys.has(key)) {
          seenAddKeys.add(key);
          clientActions.push(act);
        }
      }
      toolTrace.push(out.trace);
    });

    const historyMessages: ModelMessage[] = input.history.slice(-6).map((item) => ({
      role: item.role,
      content: item.text.slice(0, 320)
    }));

    const finalUserMessage: ModelMessage = input.image
      ? {
          role: 'user',
          content: [
            { type: 'text', text: input.message },
            {
              type: 'image',
              image: Buffer.from(input.image.data_base64, 'base64'),
              mediaType: input.image.mime_type
            }
          ]
        }
      : {
          role: 'user',
          content: input.message
        };

    const messages: ModelMessage[] = [...historyMessages, finalUserMessage];

    const runResult = await this.gemini.runAgent({
      system: this.buildSystemInstruction(ctx),
      messages,
      tools: sdkTools,
      maxSteps: MAX_AGENT_STEPS,
      timeoutMs: TOTAL_BUDGET_MS
    });

    const finalRawText =
      runResult.text ||
      (cards.length > 0
        ? 'Mình đã xử lý yêu cầu từ hệ thống Nike bên dưới. Bạn xem chi tiết trên thẻ nhé!'
        : '');

    if (!finalRawText) {
      throw new Error('VERCEL_AI_EMPTY_RESPONSE');
    }

    const { reply, followUps } = this.parseReplyAndFollowUps(
      finalRawText,
      cards,
      input.message,
      Boolean(input.image)
    );
    return {
      reply,
      cards,
      clientActions,
      followUps,
      toolTrace,
      stepsCount: runResult.stepsCount
    };
  }
}
