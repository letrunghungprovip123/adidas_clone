import { Injectable } from '@nestjs/common';
import type {
  AiChatRequestInput,
  AiClientAction,
  AiRichCard,
  AiToolTraceEntry
} from './ai.types';
import { NikeAiToolsRegistry, type ToolExecutionContext } from './ai-tools.registry';

function isVietnamese(text: string): boolean {
  return /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]|giày|chạy|đơn|mã|giảm|triệu|size mấy|còn hàng|so sánh|chào|thêm vào giỏ/i.test(
    text
  );
}

function parsePriceMaxVnd(text: string): number | undefined {
  const m = text.match(/(?:dưới|under|<=|tối đa|below)\s*(\d+(?:[.,]\d+)?)\s*(triệu|tr|m|k)?/i);
  if (!m) return undefined;
  const val = Number(m[1].replace(',', '.'));
  if (!Number.isFinite(val) || val <= 0) return undefined;
  const unit = (m[2] || '').toLowerCase();
  if (unit === 'triệu' || unit === 'tr' || unit === 'm') return Math.round(val * 1_000_000);
  if (unit === 'k') return Math.round(val * 1_000);
  return val < 100 ? Math.round(val * 1_000_000) : Math.round(val);
}

function parseGender(text: string): 'MEN' | 'WOMEN' | 'KIDS' | undefined {
  if (/\b(nam|men|men's|male)\b/i.test(text)) return 'MEN';
  if (/\b(nữ|women|women's|female)\b/i.test(text)) return 'WOMEN';
  if (/\b(trẻ em|kids|kid|bé)\b/i.test(text)) return 'KIDS';
  return undefined;
}

function parseRequestedSize(text: string): string | undefined {
  const m = text.match(/\b(?:size|cỡ|eu)\s*(\d{2}(?:\.5)?|xs|s|m|l|xl)\b/i);
  return m ? m[1].toUpperCase() : undefined;
}

function parseRequestedColor(text: string): string | undefined {
  const m = text.match(/(?:màu|color)\s+([^\d,.;!?]+?)(?=\s+(?:size|cỡ|eu|vào|to|in|\d|$))/i);
  return m ? m[1].trim() : undefined;
}

function parseFootLengthCm(text: string): number | undefined {
  const m = text.match(/(\d{2}(?:[.,]\d)?)\s*cm\b/i);
  if (!m) return undefined;
  const val = Number(m[1].replace(',', '.'));
  return Number.isFinite(val) ? val : undefined;
}

function extractProductNameForCart(text: string): string | undefined {
  const cleaned = text
    .replace(/\b(thêm|cho|bỏ|mua|lấy|đặt|add|put|buy|vào giỏ hàng|vào giỏ|giỏ hàng|to cart|to bag|into bag|nhé|giúp mình|cho tôi|cho mình)\b/gi, ' ')
    .replace(/\b(?:size|cỡ|eu)\s*(\d{2}(?:\.5)?|xs|s|m|l|xl)\b/gi, ' ')
    .replace(/(?:màu|color)\s+[^\d,.;!?]+?(?=\s|$)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 2 ? cleaned.slice(0, 80) : undefined;
}

function extractSearchKeyword(text: string): string {
  const lowered = text.toLowerCase();
  if (/tempo|running|cushioned|pegasus|chạy\s*bộ|marathon|êm/.test(lowered)) return 'Pegasus';
  if (/air\s*force|af1/.test(lowered)) return 'Air Force';
  if (/jordan|basketball|bóng\s*rổ/.test(lowered)) return 'Jordan';
  if (/air\s*max/.test(lowered)) return 'Air Max';
  if (/tech\s*fleece|dri[\s-]?fit|áo|tee|hoodie|jacket|clothing|quần/.test(lowered)) return 'Dri-FIT';
  if (/backpack|ba\s*lô|bag|túi/.test(lowered)) return 'Backpack';
  if (/walking|đi\s*bộ|dạo\s*phố|casual|lifestyle/.test(lowered)) return 'Air Force';
  if (/football|soccer|bóng\s*đá/.test(lowered)) return 'Nike';

  const cleaned = text
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(
      /\b(what|are|the|best|shoes|for|do|you|have|is|most|popular|nike|tìm|giúp|mình|cho|tôi|có|không|nào|giày|dưới|triệu|tr|nam|nữ|size|còn)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  return cleaned.length >= 2 ? cleaned.slice(0, 60) : 'Nike';
}

function extractComparePair(text: string): string[] | null {
  const match = text.match(/(?:so sánh|compare)\s+(.+?)\s+(?:và|với|vs\.?|and|hay)\s+(.+)/i);
  if (match) {
    const pair = [
      match[1].replace(/[?!.]/g, '').trim(),
      match[2].replace(/[?!.]/g, '').trim()
    ].filter(Boolean);
    if (pair.length >= 2) return pair;
  }
  return null;
}

@Injectable()
export class AiFallbackService {
  constructor(private readonly tools: NikeAiToolsRegistry) {}

  async respond(
    input: AiChatRequestInput,
    ctx: ToolExecutionContext
  ): Promise<{
    reply: string;
    cards: AiRichCard[];
    clientActions: AiClientAction[];
    followUps: string[];
    toolTrace: AiToolTraceEntry[];
  }> {
    const msg = input.message.trim();
    const vi = isVietnamese(msg);

    if (input.image && input.has_user_text === false) {
      return {
        reply: vi
          ? 'Tính năng nhận diện hình ảnh tạm thời chưa khả dụng lúc này. Bạn có thể nhập tên dòng giày (ví dụ: Air Force 1, Pegasus, Jordan), màu sắc hoặc nhu cầu sử dụng để mình tìm ngay mẫu phù hợp trong kho nhé!'
          : 'Visual image recognition is temporarily unavailable right now. Please type the shoe name (e.g., Air Force 1, Pegasus, Jordan), color, or style and I will search our live catalog for you!',
        cards: [],
        clientActions: [],
        followUps: vi
          ? ['Tìm Nike Air Force 1 trắng', 'Tìm giày chạy bộ Pegasus dưới 3 triệu', 'Tìm giày Jordan đang có sẵn']
          : ['Search white Nike Air Force 1', 'Running shoes Pegasus under 3M VND', 'Show in-stock Jordan shoes'],
        toolTrace: []
      };
    }

    const result = await this.respondToText(msg, vi, ctx);
    if (input.image) {
      const note = vi
        ? '*(Tính năng phân tích hình ảnh tạm thời gián đoạn — kết quả bên dưới được tìm theo mô tả bạn đã nhập)*\n\n'
        : '*(Image analysis is temporarily unavailable — results below are based on your text description)*\n\n';
      return {
        ...result,
        reply: `${note}${result.reply}`
      };
    }
    return result;
  }

  private async respondToText(
    msg: string,
    vi: boolean,
    ctx: ToolExecutionContext
  ): Promise<{
    reply: string;
    cards: AiRichCard[];
    clientActions: AiClientAction[];
    followUps: string[];
    toolTrace: AiToolTraceEntry[];
  }> {
    const cards: AiRichCard[] = [];
    const clientActions: AiClientAction[] = [];
    const toolTrace: AiToolTraceEntry[] = [];

    // 0. Natural Greeting / Identity / Capability questions
    if (
      /^(chào|xin chào|hello|hi|hey|alo|yo)\b/i.test(msg) ||
      /(bạn là ai|bạn là gì|mày là ai|who are you|what are you|bạn làm được gì|what can you do|giới thiệu về bạn|có thật là ai)/i.test(
        msg
      )
    ) {
      return {
        reply: vi
          ? 'Mình là **NikeAI** — trợ lý mua sắm thông minh tích hợp trực tiếp với hệ thống Nike Storefront (**Elasticsearch**, **Inventory**, **Promotion**, **Cart** và **Order Service**).\n- Tìm giày/áo theo tầm giá, giới tính, size thực tế\n- So sánh trực diện & **thêm thẳng vào giỏ hàng**\n- Tư vấn chọn size chuẩn Nike, tra mã giảm giá và theo dõi đơn hàng'
          : 'I am **NikeAI**, your interactive shopping concierge connected live to Nike **Elasticsearch**, **Inventory**, **Promotion**, **Cart**, and **Order** microservices. I can help you find shoes, compare models, add items straight to your bag, calculate your Nike size, and track orders.',
        cards: [],
        clientActions: [],
        followUps: vi
          ? ['Tìm giày chạy bộ nam dưới 3 triệu', 'Có mã giảm giá nào không?', 'Chân 26.5cm hơi bè mang size mấy?']
          : ['Best running shoes under 3M VND', 'Show active promo codes', 'What size fits a 26.5cm foot?'],
        toolTrace: []
      };
    }

    // 0.5 Actionable Add-to-Cart intent (Slot-Filling + Zero-Click Cart Sync)
    if (/(thêm|cho|bỏ|đặt|mua|lấy).*(giỏ|bag|cart)|add\s+.+\s+to\s+(?:cart|bag)/i.test(msg)) {
      const size = parseRequestedSize(msg);
      const color = parseRequestedColor(msg);
      const productName = extractProductNameForCart(msg);
      const res = await this.tools.execute(
        'add_to_cart',
        { product_name: productName, size, color, quantity: 1 },
        ctx
      );
      cards.push(...res.cards);
      clientActions.push(...res.clientActions);
      toolTrace.push(res.trace);

      const status = String(res.llmResult.status || '');
      const prodName = String(res.llmResult.product_name || 'sản phẩm');
      let reply: string;

      if (status === 'ADDED') {
        const addedSize = String(res.llmResult.size || '');
        reply = vi
          ? `Mình đã thêm **${prodName} (Size ${addedSize})** vào giỏ hàng cho bạn rồi nhé! Bạn có thể bấm **Xem giỏ hàng** ngay bên dưới để kiểm tra.`
          : `I've added **${prodName} (Size ${addedSize})** straight to your bag! You can tap **View Bag** below to check it out.`;
      } else if (status === 'OUT_OF_STOCK') {
        reply = vi
          ? `Tiếc quá, phân loại bạn chọn cho **${prodName}** hiện tạm hết hàng. Bạn chọn size đang có sẵn ngay trên thẻ bên dưới nhé!`
          : `Sorry, that option for **${prodName}** is currently out of stock. Pick an available size on the card below!`;
      } else if (status === 'NEED_VARIANT_SELECTION') {
        const missing = Array.isArray(res.llmResult.missing_fields)
          ? (res.llmResult.missing_fields as string[])
          : ['size'];
        const askLabel =
          missing.includes('color') && missing.includes('size')
            ? vi
              ? 'màu sắc và size'
              : 'color and size'
            : missing.includes('color')
              ? vi
                ? 'màu sắc'
                : 'color'
              : 'size';
        reply = vi
          ? `**${prodName}** đang sẵn hàng! Bạn chọn **${askLabel}** ngay trên thẻ bên dưới (chạm 1 phát là thêm thẳng vào giỏ luôn nhé).`
          : `**${prodName}** is in stock! Tap your **${askLabel}** below to add it straight to your bag.`;
      } else {
        reply = vi
          ? 'Bạn cho mình biết tên đôi giày cụ thể bạn muốn thêm vào giỏ nhé!'
          : 'Which specific Nike item would you like me to add to your bag?';
      }

      return {
        reply,
        cards,
        clientActions,
        followUps:
          status === 'ADDED'
            ? vi
              ? ['Có mã giảm giá nào áp được không?', 'Tìm thêm phụ kiện phối cùng', 'Kiểm tra điểm thưởng của tôi']
              : ['Any active promo codes?', 'Suggest matching accessories', 'Check my loyalty points']
            : vi
              ? ['Tư vấn chọn size chuẩn Nike', 'Có mã giảm giá nào không?', 'So sánh với mẫu khác']
              : ['Help me find my Nike size', 'Any active promo codes?', 'Compare with another model'],
        toolTrace
      };
    }

    // 1. Order tracking intent
    if (/(đơn hàng|order|giao hàng|tới đâu|tracking|vận chuyển|track)/i.test(msg)) {
      const orderCodeMatch = msg.match(/\b(ORD-[A-Z0-9-]+)\b/i);
      const emailMatch = msg.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
      const phoneMatch = msg.match(/\b0\d{9,10}\b/);
      const res = await this.tools.execute(
        'get_my_orders',
        {
          order_code: orderCodeMatch?.[1],
          email_or_phone: emailMatch?.[0] || phoneMatch?.[0]
        },
        ctx
      );
      cards.push(...res.cards);
      toolTrace.push(res.trace);

      const authRequired = res.trace.status === 'auth_required';
      const reply = authRequired
        ? vi
          ? 'Để bảo mật thông tin đơn hàng cá nhân, bạn vui lòng **đăng nhập tài khoản Nike Member** hoặc tra cứu nhanh bằng mã đơn tại trang Track Order bên dưới nhé.'
          : 'To protect your order privacy, please **Sign In** to your Nike Member account or look up your guest order via Track Order below.'
        : res.cards.length > 0
          ? vi
            ? 'Đây là các đơn hàng gần nhất của bạn trong hệ thống. Bạn có thể bấm trực tiếp vào thẻ để xem chi tiết tiến độ giao hàng.'
            : 'Here are your most recent orders from our system. Select an order below to view full delivery details.'
          : vi
            ? 'Hiện tại tài khoản của bạn chưa có đơn hàng nào. Mình có thể gợi ý vài mẫu giày Nike đang bán chạy cho bạn nhé!'
            : 'You do not have any orders yet. Would you like me to recommend our bestselling Nike shoes?';

      return {
        reply,
        cards,
        clientActions,
        followUps: vi
          ? ['Có mã giảm giá nào không?', 'Gợi ý giày chạy bộ bán chạy', 'Kiểm tra điểm thưởng của tôi']
          : ['Any active promo codes?', 'Show bestselling running shoes', 'Check my loyalty points'],
        toolTrace
      };
    }

    // 2. Loyalty points intent
    if (/(điểm thưởng|điểm tích lũy|loyalty|hạng thành viên|points)/i.test(msg)) {
      const res = await this.tools.execute('get_my_loyalty', {}, ctx);
      cards.push(...res.cards);
      toolTrace.push(res.trace);

      const authRequired = res.trace.status === 'auth_required';
      return {
        reply: authRequired
          ? vi
            ? 'Bạn hãy **đăng nhập tài khoản Nike Member** để NikeAI kiểm tra số dư điểm thưởng và mức quy đổi giảm giá của bạn nhé.'
            : 'Please **Sign In** to your Nike Member account so I can check your loyalty balance.'
          : vi
            ? 'Mình đã kiểm tra số dư **Nike Member Loyalty** của bạn từ hệ thống Customer Service bên dưới.'
            : 'Here is your current **Nike Member Loyalty** balance fetched live from our Customer Service.',
        cards,
        clientActions,
        followUps: vi
          ? ['Có mã giảm giá nào đang áp dụng?', 'Kiểm tra đơn hàng gần nhất', 'Gợi ý giày dưới 3 triệu']
          : ['Show active promo codes', 'Track my latest order', 'Recommend shoes under 3M VND'],
        toolTrace
      };
    }

    // 3. Promotions / Vouchers intent
    if (/(mã giảm|voucher|coupon|khuyến mãi|ưu đãi|discount|promo)/i.test(msg)) {
      const res = await this.tools.execute(
        'get_active_promotions',
        { cart_subtotal_vnd: ctx.shopperContext.cart_subtotal_vnd },
        ctx
      );
      cards.push(...res.cards);
      toolTrace.push(res.trace);

      const hasVouchers = res.cards.length > 0;
      return {
        reply: hasVouchers
          ? vi
            ? 'Dưới đây là các **mã giảm giá đang có hiệu lực** từ hệ thống Promotion Service. Bạn có thể bấm **Copy** để áp dụng trực tiếp tại bước thanh toán!'
            : 'Here are the **currently active promo codes** from our Promotion Service. Tap **Copy** to apply them at checkout!'
          : vi
            ? 'Hiện chưa có mã voucher công khai nào đang hoạt động. Bạn có thể tham khảo các mẫu giày Nike đang có mức giá tốt trong cửa hàng nhé.'
            : 'There are currently no public active promo codes. Let me know if you want to explore our current best-value Nike styles!',
        cards,
        clientActions,
        followUps: vi
          ? ['Tìm giày chạy bộ dưới 3 triệu', 'So sánh Air Force 1 và Pegasus', 'Tư vấn chọn size giày']
          : ['Running shoes under 3M VND', 'Compare Air Force 1 and Pegasus', 'Help me find my Nike size'],
        toolTrace
      };
    }

    // 4. Nike Size Advisor intent
    const cm = parseFootLengthCm(msg);
    if (cm || /(size mấy|chọn size|tư vấn size|bàn chân|chân dài|bàn chân bè|foot length|size guide|fit)/i.test(msg)) {
      const footWidth = /(bè|rộng|wide)/i.test(msg)
        ? 'wide'
        : /(thon|nhỏ|slim|narrow)/i.test(msg)
          ? 'slim'
          : 'regular';
      const sport = /(chạy|running|tempo|marathon)/i.test(msg)
        ? 'running'
        : /(bóng rổ|basketball)/i.test(msg)
          ? 'basketball'
          : /(bóng đá|football|soccer)/i.test(msg)
            ? 'football'
            : 'lifestyle';
      const gender = parseGender(msg);
      const currentEuMatch = msg.match(/\beu\s*(\d{2}(?:\.5)?)\b/i);
      const currentUsMatch = msg.match(/\bus\s*(\d{1,2}(?:\.5)?)\b/i);

      const res = await this.tools.execute(
        'recommend_nike_size',
        {
          foot_length_cm: cm,
          current_eu: currentEuMatch ? Number(currentEuMatch[1]) : undefined,
          current_us: currentUsMatch ? Number(currentUsMatch[1]) : undefined,
          foot_width: footWidth,
          sport,
          gender
        },
        ctx
      );
      cards.push(...res.cards);
      toolTrace.push(res.trace);

      const sizeCard = res.cards.find((c) => c.type === 'size_guide');
      const recEu = sizeCard && sizeCard.type === 'size_guide' ? sizeCard.recommended_eu : 'EU 42';

      return {
        reply: vi
          ? `Dựa trên thông số của bạn, NikeAI đề xuất **${recEu}** theo bảng chuẩn chính thức của Nike. Chi tiết quy đổi và lưu ý form chân nằm ở thẻ bên dưới.`
          : `Based on your measurements, I recommend **${recEu}** using Nike's official fit chart. Check the conversion card below for full details.`,
        cards,
        clientActions,
        followUps: vi
          ? [`Tìm giày còn ${recEu}`, 'Gợi ý giày chạy bộ êm chân', 'Có mã giảm giá nào không?']
          : [`Find shoes in stock for ${recEu}`, 'Most cushioned running shoes', 'Any active promo codes?'],
        toolTrace
      };
    }

    // 5. Product Comparison intent
    if (/(so sánh|compare|\bvs\.?\b|khác nhau|nên chọn đôi nào)/i.test(msg)) {
      const explicitPair = extractComparePair(msg);
      const recentIds = (ctx.shopperContext.recent_products || [])
        .map((p) => p.id)
        .filter((id) => Number.isInteger(id) && id > 0);

      const compareArgs = explicitPair
        ? { queries: explicitPair }
        : recentIds.length >= 2
          ? { product_ids: recentIds.slice(0, 2) }
          : { queries: ['Air Force 1', 'Pegasus'] };

      const res = await this.tools.execute('compare_products', compareArgs, ctx);
      cards.push(...res.cards);
      toolTrace.push(res.trace);

      return {
        reply: vi
          ? 'Mình đã đối chiếu trực tiếp thông số giá, chất liệu và dải size còn hàng giữa các mẫu sản phẩm để bạn dễ lựa chọn nhất:'
          : 'Here is a side-by-side comparison of pricing, materials, and in-stock sizes to help you decide:',
        cards,
        clientActions,
        followUps: vi
          ? ['Tư vấn chọn size cho mình', 'Có mã giảm giá nào áp được không?', 'Tìm thêm mẫu dưới 3 triệu']
          : ['Help me pick my size', 'Check active promo codes', 'Show more under 3M VND'],
        toolTrace
      };
    }

    // 6. Currently viewing product stock/detail check
    const requestedSize = parseRequestedSize(msg);
    if (
      ctx.shopperContext.viewing_product_id &&
      /(đôi này|sản phẩm này|mẫu này|còn size|tồn kho|còn hàng|chất liệu|this shoe|in stock)/i.test(msg)
    ) {
      const res = await this.tools.execute(
        'get_product_detail_and_stock',
        {
          product_id: ctx.shopperContext.viewing_product_id,
          size: requestedSize
        },
        ctx
      );
      cards.push(...res.cards);
      toolTrace.push(res.trace);

      return {
        reply: vi
          ? 'Mình đã kiểm tra trực tiếp dữ liệu tồn kho từ **Inventory Service** cho sản phẩm bạn đang xem. Bạn có thể chọn size và bấm **+ Giỏ** ngay bên dưới!'
          : 'I checked live stock directly from our **Inventory Service** for the item you are viewing. Pick your size and add straight to your bag below!',
        cards,
        clientActions,
        followUps: vi
          ? ['Tư vấn chọn size chuẩn Nike', 'Có mã giảm giá nào áp được không?', 'So sánh với mẫu khác']
          : ['Help me find my size', 'Check active promo codes', 'Compare with another model'],
        toolTrace
      };
    }

    // 7. Default: Grounded Elasticsearch Product Discovery
    const keyword = extractSearchKeyword(msg);
    const priceMax = parsePriceMaxVnd(msg);
    const gender = parseGender(msg);

    const res = await this.tools.execute(
      'search_catalog',
      {
        query: keyword,
        gender,
        price_max: priceMax,
        size: requestedSize,
        in_stock: Boolean(requestedSize),
        limit: 4
      },
      ctx
    );
    cards.push(...res.cards);
    toolTrace.push(res.trace);

    let reply: string;
    if (/tech\s*fleece/i.test(msg)) {
      reply = vi
        ? '**Nike Tech Fleece** là chất liệu nỉ kỹ thuật 2 mặt siêu nhẹ giúp giữ ấm vượt trội mà vẫn gọn gàng, thoáng khí. Dưới đây là các mẫu trang phục thể thao Nike nổi bật hiện có sẵn trong kho:'
        : '**Nike Tech Fleece** is our signature lightweight, double-sided thermal fleece engineered for warmth without bulk. Here are our featured Nike performance apparel picks currently in stock:';
    } else if (res.cards.length > 0) {
      reply = vi
        ? 'Mình đã tìm trực tiếp trong kho **Elasticsearch** những mẫu Nike phù hợp nhất với nhu cầu của bạn. Bạn có thể chọn size và bấm **+ Giỏ** ngay trên thẻ nhé!'
        : 'I searched our live **Elasticsearch** catalog and picked the best Nike matches for you. Select a size to add directly to your bag below!';
    } else {
      reply = vi
        ? 'Hiện chưa tìm thấy mẫu khớp hoàn toàn với bộ lọc này. Bạn thử mở rộng tầm giá hoặc cho mình biết thêm môn thể thao bạn đang quan tâm nhé!'
        : 'I could not find an exact match for those filters. Try broadening your price range or tell me which sport you are shopping for!';
    }

    return {
      reply,
      cards,
      clientActions,
      followUps: vi
        ? ['So sánh 2 mẫu đầu tiên', 'Có mã giảm giá nào không?', 'Chân 26.5cm mang size mấy?']
        : ['Compare the top 2 picks', 'Any active promo codes?', 'What size fits a 26.5cm foot?'],
      toolTrace
    };
  }
}
