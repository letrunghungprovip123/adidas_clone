export interface AiChatHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

export interface AiCartItemSummary {
  product_id: number;
  name: string;
  size?: string;
  quantity: number;
  price_vnd?: number;
}

export interface AiRecentProductRef {
  id: number;
  name: string;
  price_vnd?: number;
}

export interface AiShopperContext {
  pathname?: string;
  viewing_product_id?: number;
  cart_item_count?: number;
  cart_subtotal_vnd?: number;
  cart_items?: AiCartItemSummary[];
  recent_products?: AiRecentProductRef[];
  last_recommended_size?: string;
}

export type AiImageMimeType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface AiChatImageInput {
  mime_type: AiImageMimeType;
  data_base64: string;
  size_bytes: number;
}

export interface AiChatRequestInput {
  message: string;
  history: AiChatHistoryItem[];
  context: AiShopperContext;
  image?: AiChatImageInput;
  has_user_text?: boolean;
}

export interface AiProductVariantOption {
  id: number;
  size: string;
  color: string;
  available_qty: number;
}

export interface AiProductCardItem {
  id: number;
  name: string;
  slug?: string;
  description?: string;
  price_vnd: number;
  image_url: string;
  brand?: string;
  gender?: string;
  category_label?: string;
  in_stock: boolean;
  highlighted_size?: string;
  variants: AiProductVariantOption[];
}

export interface AiProductCarouselCard {
  type: 'product_carousel';
  title: string;
  items: AiProductCardItem[];
}

export interface AiComparisonColumn {
  id: number;
  name: string;
  image_url: string;
  price_vnd: number;
  gender: string;
  material: string;
  color: string;
  available_sizes: string[];
  highlight: string;
}

export interface AiComparisonCard {
  type: 'comparison_table';
  title: string;
  products: AiComparisonColumn[];
}

export interface AiVoucherItem {
  code: string;
  description: string;
  discount_label: string;
  min_order_vnd: number;
  max_discount_vnd?: number | null;
  ends_at?: string | null;
  eligible: boolean;
  shortfall_vnd: number;
}

export interface AiVoucherListCard {
  type: 'voucher_list';
  title: string;
  vouchers: AiVoucherItem[];
}

export interface AiOrderStatusItem {
  id: number;
  order_code: string;
  status: string;
  payment_status?: string;
  total_vnd: number;
  item_count: number;
  created_at: string;
}

export interface AiOrderStatusCard {
  type: 'order_status';
  title: string;
  orders: AiOrderStatusItem[];
}

export interface AiLoyaltySummaryCard {
  type: 'loyalty_summary';
  title: string;
  points_balance: number;
  estimated_value_vnd: number;
  tier_label: string;
  note: string;
}

export interface AiSizeGuideCard {
  type: 'size_guide';
  title: string;
  recommended_eu: string;
  recommended_us: string;
  foot_length_cm: number;
  fit_note: string;
  stock_match?: {
    product_id: number;
    product_name: string;
    size: string;
    in_stock: boolean;
    available_qty: number;
  };
}

export interface AiLoginPromptCard {
  type: 'login_prompt';
  title: string;
  description: string;
  show_track_order: boolean;
}

export interface AiVariantPickerCard {
  type: 'variant_picker';
  title: string;
  product_id: number;
  product_name: string;
  price_vnd: number;
  image_url: string;
  quantity: number;
  colors: string[];
  variants: AiProductVariantOption[];
  missing_fields: Array<'color' | 'size'>;
  out_of_stock_note?: string;
}

export interface AiCartAddedCard {
  type: 'cart_added';
  title: string;
  product_id: number;
  product_name: string;
  price_vnd: number;
  image_url: string;
  variant_id: number;
  size: string;
  color: string;
  quantity: number;
  server_synced: boolean;
}

export interface AiAddToCartClientAction {
  type: 'ADD_TO_CART';
  server_synced: boolean;
  quantity: number;
  product: {
    id: number;
    name: string;
    price: number;
    base_price_vnd: number;
    description?: string;
    category?: string;
    images: Array<{ image_url: string }>;
    product_images: Array<{ image_url: string }>;
    product_variants: AiProductVariantOption[];
  };
  variant: AiProductVariantOption;
}

export type AiClientAction = AiAddToCartClientAction;

export type AiRichCard =
  | AiProductCarouselCard
  | AiComparisonCard
  | AiVoucherListCard
  | AiOrderStatusCard
  | AiLoyaltySummaryCard
  | AiSizeGuideCard
  | AiLoginPromptCard
  | AiVariantPickerCard
  | AiCartAddedCard;

export interface AiToolTraceEntry {
  tool: string;
  label: string;
  status: 'ok' | 'empty' | 'auth_required' | 'error';
  duration_ms: number;
}

export interface AiChatResponse {
  reply: string;
  cards: AiRichCard[];
  client_actions: AiClientAction[];
  follow_ups: string[];
  tool_trace: AiToolTraceEntry[];
  meta: {
    mode: 'gemini' | 'fallback';
    engine: 'vercel-ai-sdk' | 'grounded-fallback';
    model: string;
    latency_ms: number;
    authenticated: boolean;
    steps?: number;
  };
}
