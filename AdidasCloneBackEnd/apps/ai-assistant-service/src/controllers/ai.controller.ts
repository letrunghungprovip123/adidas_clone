import { BadRequestException, Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, RateLimit, type GatewayUser } from '../../../../libs/bff-core/src';
import type {
  AiCartItemSummary,
  AiChatHistoryItem,
  AiChatImageInput,
  AiImageMimeType,
  AiRecentProductRef,
  AiShopperContext
} from '../ai/ai.types';
import { NikeAiService } from '../ai/nike-ai.service';
import { AiChatSwaggerDto } from '../swagger/ai.swagger';

const MAX_IMAGE_BYTES = 1_572_864; // 1.5 MiB decoded
const MAX_IMAGE_BASE64_CHARS = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;
const ALLOWED_IMAGE_MIMES = new Set<AiImageMimeType>(['image/jpeg', 'image/png', 'image/webp']);
const DATA_URI_PREFIX_RE = /^data:image\/(jpeg|png|webp);base64,/i;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const DEFAULT_VISUAL_SEARCH_PROMPT = 'Tìm mẫu giày phù hợp với hình ảnh này';

function matchesMagicBytes(mime: AiImageMimeType, buf: Buffer): boolean {
  if (mime === 'image/jpeg') {
    return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === 'image/png') {
    return (
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mime === 'image/webp') {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

export function validateAndParseChatImage(raw: unknown): AiChatImageInput | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new BadRequestException('image must be an object with mime_type and data_base64');
  }

  const obj = raw as Record<string, unknown>;
  const mimeRaw = typeof obj.mime_type === 'string' ? obj.mime_type.trim().toLowerCase() : '';
  if (!ALLOWED_IMAGE_MIMES.has(mimeRaw as AiImageMimeType)) {
    throw new BadRequestException('image.mime_type must be one of image/jpeg, image/png, image/webp');
  }
  const mimeType = mimeRaw as AiImageMimeType;

  if (typeof obj.data_base64 !== 'string' || !obj.data_base64.trim()) {
    throw new BadRequestException('image.data_base64 is required');
  }

  const stripped = obj.data_base64.trim().replace(DATA_URI_PREFIX_RE, '').trim();
  if (!stripped || stripped.length % 4 !== 0 || !BASE64_RE.test(stripped)) {
    throw new BadRequestException('image.data_base64 must be valid base64');
  }
  if (stripped.length > MAX_IMAGE_BASE64_CHARS) {
    throw new BadRequestException('image exceeds maximum decoded size of 1.5 MB');
  }

  const decoded = Buffer.from(stripped, 'base64');
  if (decoded.length === 0 || decoded.length > MAX_IMAGE_BYTES) {
    throw new BadRequestException('image decoded size must be between 1 byte and 1.5 MB');
  }

  if (!matchesMagicBytes(mimeType, decoded)) {
    throw new BadRequestException('image bytes do not match declared mime_type');
  }

  return {
    mime_type: mimeType,
    data_base64: stripped,
    size_bytes: decoded.length
  };
}

@ApiTags('ai')
@Controller()
export class AiController {
  constructor(private readonly nikeAi: NikeAiService) {}

  @Public()
  @ApiBearerAuth()
  @RateLimit({ limit: 25, ttlSeconds: 60 })
  @Post(['api/v1/ai/chat', 'ai/chat'])
  @HttpCode(200)
  @ApiOperation({
    summary: 'Agentic NikeAI Shopping Concierge (Gemini 2.5 Flash Function Calling + Live Microservice Tools)'
  })
  @ApiBody({ type: AiChatSwaggerDto })
  @ApiResponse({
    status: 200,
    description: 'Concierge reply with grounded interactive cards (products, comparison, vouchers, orders, size guide), follow-up chips and tool execution trace'
  })
  @ApiResponse({ status: 400, description: 'Invalid or empty message/image payload' })
  @ApiResponse({ status: 429, description: 'Rate limit exceeded (max 25 requests / 60s)' })
  async chat(
    @Body() body: Record<string, unknown>,
    @CurrentUser() user: GatewayUser | null
  ) {
    if (body?.message !== undefined && body?.message !== null && typeof body.message !== 'string') {
      throw new BadRequestException('message must be a string');
    }
    const rawMessage = typeof body?.message === 'string' ? body.message.trim() : '';
    if (rawMessage.length > 500) {
      throw new BadRequestException('message must be at most 500 characters');
    }

    const parsedImage = validateAndParseChatImage(body?.image);

    if (!rawMessage && !parsedImage) {
      throw new BadRequestException('message or image is required');
    }

    const hasUserText = rawMessage.length > 0;
    const effectiveMessage = hasUserText ? rawMessage : DEFAULT_VISUAL_SEARCH_PROMPT;

    const history: AiChatHistoryItem[] = [];
    if (Array.isArray(body?.history)) {
      for (const item of body.history.slice(-10)) {
        if (!item || typeof item !== 'object') continue;
        const role = (item as Record<string, unknown>).role;
        const text = (item as Record<string, unknown>).text;
        if ((role === 'user' || role === 'assistant') && typeof text === 'string' && text.trim()) {
          history.push({ role, text: text.trim().slice(0, 600) });
        }
      }
    }

    const rawCtx =
      body?.context && typeof body.context === 'object'
        ? (body.context as Record<string, unknown>)
        : {};
    const viewingId = Number(rawCtx.viewing_product_id);
    const cartCount = Number(rawCtx.cart_item_count);
    const cartSubtotal = Number(rawCtx.cart_subtotal_vnd);

    const cartItems: AiCartItemSummary[] = [];
    if (Array.isArray(rawCtx.cart_items)) {
      for (const ci of rawCtx.cart_items.slice(0, 10)) {
        if (!ci || typeof ci !== 'object') continue;
        const obj = ci as Record<string, unknown>;
        const pid = Number(obj.product_id);
        const qty = Number(obj.quantity);
        if (Number.isInteger(pid) && pid > 0 && typeof obj.name === 'string') {
          cartItems.push({
            product_id: pid,
            name: obj.name.slice(0, 120),
            size: typeof obj.size === 'string' ? obj.size.slice(0, 20) : undefined,
            quantity: Number.isFinite(qty) && qty > 0 ? Math.min(99, Math.round(qty)) : 1,
            price_vnd:
              Number.isFinite(Number(obj.price_vnd)) && Number(obj.price_vnd) >= 0
                ? Math.round(Number(obj.price_vnd))
                : undefined
          });
        }
      }
    }

    const recentProducts: AiRecentProductRef[] = [];
    if (Array.isArray(rawCtx.recent_products)) {
      for (const rp of rawCtx.recent_products.slice(0, 6)) {
        if (!rp || typeof rp !== 'object') continue;
        const obj = rp as Record<string, unknown>;
        const pid = Number(obj.id);
        if (Number.isInteger(pid) && pid > 0 && typeof obj.name === 'string') {
          recentProducts.push({
            id: pid,
            name: obj.name.slice(0, 120),
            price_vnd:
              Number.isFinite(Number(obj.price_vnd)) && Number(obj.price_vnd) >= 0
                ? Math.round(Number(obj.price_vnd))
                : undefined
          });
        }
      }
    }

    const context: AiShopperContext = {
      pathname: typeof rawCtx.pathname === 'string' ? rawCtx.pathname.slice(0, 160) : undefined,
      viewing_product_id: Number.isInteger(viewingId) && viewingId > 0 ? viewingId : undefined,
      cart_item_count: Number.isFinite(cartCount) && cartCount >= 0 ? Math.min(99, Math.round(cartCount)) : undefined,
      cart_subtotal_vnd:
        Number.isFinite(cartSubtotal) && cartSubtotal >= 0 ? Math.round(cartSubtotal) : undefined,
      cart_items: cartItems.length > 0 ? cartItems : undefined,
      recent_products: recentProducts.length > 0 ? recentProducts : undefined,
      last_recommended_size:
        typeof rawCtx.last_recommended_size === 'string' && rawCtx.last_recommended_size.trim()
          ? rawCtx.last_recommended_size.trim().slice(0, 20)
          : undefined
    };

    return this.nikeAi.chat(
      {
        message: effectiveMessage,
        history,
        context,
        image: parsedImage,
        has_user_text: hasUserText
      },
      user
    );
  }
}
