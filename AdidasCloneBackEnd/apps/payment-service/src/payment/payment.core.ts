import { createHmac, createHash, timingSafeEqual } from 'node:crypto';

export type PaymentErrorCode =
  | 'VALIDATION_FAILED'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'IDEMPOTENCY_CONFLICT'
  | 'PROVIDER_REJECTED'
  | 'PROVIDER_UNAVAILABLE';

export class PaymentError extends Error {
  readonly code: PaymentErrorCode;
  readonly retryable: boolean;

  constructor(code: PaymentErrorCode, message: string, retryable = false) {
    super(message);
    this.code = code;
    this.retryable = retryable;
  }
}

export type PaymentMethod = 'CARD' | 'COD';
export type PaymentProviderKind = 'STRIPE' | 'MOCK' | 'COD';
export type PaymentIntentStatus =
  | 'REQUIRES_ACTION'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'CANCELED'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED';

export interface ProviderCreateInput {
  order_id: number;
  checkout_ref: string;
  amount_minor: number;
  currency: string;
  idempotency_key: string;
}

export interface ProviderCreateOutput {
  provider: 'STRIPE' | 'MOCK';
  provider_intent_id: string;
  client_secret: string;
  status: 'REQUIRES_ACTION' | 'SUCCEEDED';
}

export interface ProviderRefundInput {
  provider_intent_id: string;
  amount_minor: number;
  reason: string;
  idempotency_key: string;
}

export interface ProviderRefundOutput {
  provider_refund_id: string;
  amount_minor: number;
  status: 'SUCCEEDED';
}

export interface PaymentGatewayProvider {
  readonly kind: 'STRIPE' | 'MOCK';
  createIntent(input: ProviderCreateInput): Promise<ProviderCreateOutput>;
  retrieveIntent?(providerIntentId: string): Promise<{ status: string; amount_minor: number | null }>;
  cancelIntent(providerIntentId: string, idempotencyKey: string): Promise<{ canceled: boolean }>;
  createRefund(input: ProviderRefundInput): Promise<ProviderRefundOutput>;
}

export interface PaymentConfig {
  mode: 'stripe' | 'mock';
  stripeBaseUrl: string;
  stripeSecretKey: string;
  webhookSecret: string;
  webhookToleranceSeconds: number;
  timeoutMs: number;
}

export function positiveId(v: unknown, name: string): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 1 || v > 2147483647) {
    throw new PaymentError('VALIDATION_FAILED', `${name} must be a positive integer`);
  }
  return v;
}

export function amountMinor(v: unknown, name = 'amount_minor', min = 0): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > 50_000_000_000) {
    throw new PaymentError('VALIDATION_FAILED', `${name} must be an integer minor-unit amount >= ${min}`);
  }
  return v;
}

export function cleanText(v: unknown, name: string, max = 180): string {
  if (typeof v !== 'string') throw new PaymentError('VALIDATION_FAILED', `${name} must be a string`);
  const s = v.trim();
  if (!s || s.length > max) {
    throw new PaymentError('VALIDATION_FAILED', `${name} must be 1..${max} printable characters`);
  }
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      throw new PaymentError('VALIDATION_FAILED', `${name} must be 1..${max} printable characters`);
    }
  }
  return s;
}

export function currencyCode(v: unknown): string {
  if (typeof v !== 'string' || !/^[A-Z]{3}$/.test(v.trim())) {
    throw new PaymentError('VALIDATION_FAILED', 'currency must be an ISO-4217 3-letter uppercase code');
  }
  const cur = v.trim();
  if (cur !== 'VND') throw new PaymentError('VALIDATION_FAILED', 'Only VND integer minor units are supported');
  return cur;
}

export function paymentMethod(v: unknown): PaymentMethod {
  if (v === undefined || v === null || v === 'CARD' || v === 'STRIPE') return 'CARD';
  if (v === 'COD') return 'COD';
  throw new PaymentError('VALIDATION_FAILED', 'payment_method must be CARD or COD');
}

export function parsePaymentConfig(env: Record<string, string | undefined>): PaymentConfig {
  const nodeEnv = env.NODE_ENV || 'development';
  const rawProvider = (env.V2_PAYMENT_PROVIDER || 'auto').trim().toLowerCase();
  const secretKey = (env.V2_STRIPE_SECRET_KEY || '').trim();
  const webhookSecret = (env.V2_STRIPE_WEBHOOK_SECRET || 'whsec_v2_local_dev_webhook_secret_key_0123456789').trim();
  const baseUrl = (env.V2_STRIPE_BASE_URL || 'https://api.stripe.com').trim().replace(/\/+$/, '');
  const tolerance = Number(env.V2_STRIPE_WEBHOOK_TOLERANCE_SECONDS || '300');
  const timeoutMs = Number(env.V2_STRIPE_TIMEOUT_MS || '5000');

  if (!Number.isInteger(tolerance) || tolerance < 30 || tolerance > 3600) {
    throw new PaymentError('VALIDATION_FAILED', 'V2_STRIPE_WEBHOOK_TOLERANCE_SECONDS must be 30..3600');
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs < 200 || timeoutMs > 30000) {
    throw new PaymentError('VALIDATION_FAILED', 'V2_STRIPE_TIMEOUT_MS must be 200..30000');
  }

  let mode: 'stripe' | 'mock';
  if (rawProvider === 'stripe') {
    if (!secretKey) throw new PaymentError('VALIDATION_FAILED', 'V2_STRIPE_SECRET_KEY is required when provider=stripe');
    mode = 'stripe';
  } else if (rawProvider === 'mock') {
    if (nodeEnv === 'production') {
      throw new PaymentError('VALIDATION_FAILED', 'Mock payment provider is forbidden in production');
    }
    mode = 'mock';
  } else if (rawProvider === 'auto') {
    mode = secretKey.length > 0 ? 'stripe' : 'mock';
    if (nodeEnv === 'production' && mode === 'mock') {
      throw new PaymentError('VALIDATION_FAILED', 'Production requires V2_STRIPE_SECRET_KEY');
    }
  } else {
    throw new PaymentError('VALIDATION_FAILED', 'V2_PAYMENT_PROVIDER must be auto, stripe, or mock');
  }

  if (nodeEnv === 'production') {
    if (secretKey.startsWith('sk_test_')) {
      throw new PaymentError('VALIDATION_FAILED', 'Production cannot use a Stripe test secret key (sk_test_*)');
    }
    if (!env.V2_STRIPE_WEBHOOK_SECRET || env.V2_STRIPE_WEBHOOK_SECRET.trim().length < 24) {
      throw new PaymentError('VALIDATION_FAILED', 'Production requires a strong V2_STRIPE_WEBHOOK_SECRET');
    }
  }

  return {
    mode,
    stripeBaseUrl: baseUrl,
    stripeSecretKey: secretKey,
    webhookSecret,
    webhookToleranceSeconds: tolerance,
    timeoutMs
  };
}

/**
 * Compute and verify Stripe-Signature header (`t=<unix_sec>,v1=<hex_hmac_sha256>`).
 * Uses constant-time comparison and enforces a replay-protection timestamp window.
 */
export function signStripeWebhookPayload(rawBody: string, secret: string, timestampSec: number): string {
  const mac = createHmac('sha256', secret).update(`${timestampSec}.${rawBody}`, 'utf8').digest('hex');
  return `t=${timestampSec},v1=${mac}`;
}

export function verifyStripeWebhookSignature(
  rawBody: string,
  signatureHeader: unknown,
  secret: string,
  nowMs = Date.now(),
  toleranceSeconds = 300
): { timestamp: number } {
  if (typeof rawBody !== 'string' || !rawBody.length) {
    throw new PaymentError('VALIDATION_FAILED', 'Raw webhook body is required');
  }
  if (typeof secret !== 'string' || secret.trim().length < 16) {
    throw new PaymentError('UNAUTHORIZED', 'Webhook signing secret is not configured');
  }
  if (typeof signatureHeader !== 'string' || !signatureHeader.trim()) {
    throw new PaymentError('UNAUTHORIZED', 'Missing Stripe-Signature header');
  }

  let timestamp = -1;
  const v1Signatures: string[] = [];
  for (const part of signatureHeader.split(',')) {
    const [k, v] = part.trim().split('=', 2);
    if (k === 't' && v && /^\d+$/.test(v)) {
      timestamp = Number(v);
    } else if (k === 'v1' && v && /^[0-9a-f]{64}$/i.test(v)) {
      v1Signatures.push(v.toLowerCase());
    }
  }
  if (timestamp <= 0 || v1Signatures.length === 0) {
    throw new PaymentError('UNAUTHORIZED', 'Malformed Stripe-Signature header');
  }

  const expectedHex = createHmac('sha256', secret)
    .update(`${timestamp}.${rawBody}`, 'utf8')
    .digest('hex')
    .toLowerCase();
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  let matched = false;
  for (const candidate of v1Signatures) {
    const actualBuf = Buffer.from(candidate, 'hex');
    if (actualBuf.length === expectedBuf.length && timingSafeEqual(actualBuf, expectedBuf)) {
      matched = true;
      break;
    }
  }
  if (!matched) {
    throw new PaymentError('UNAUTHORIZED', 'Invalid Stripe webhook signature');
  }

  const ageSeconds = Math.abs(Math.floor(nowMs / 1000) - timestamp);
  if (ageSeconds > toleranceSeconds) {
    throw new PaymentError('UNAUTHORIZED', 'Stripe webhook timestamp is outside tolerance window');
  }
  return { timestamp };
}

export interface NormalizedPaymentWebhook {
  event_id: string;
  event_type: 'payment_intent.succeeded' | 'payment_intent.payment_failed' | 'payment_intent.canceled' | 'ignored';
  provider_intent_id: string | null;
  amount_minor: number | null;
  failure_code: string | null;
  failure_message: string | null;
  payload_hash: string;
}

export function parseStripeWebhookEvent(rawBody: string): NormalizedPaymentWebhook {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    throw new PaymentError('VALIDATION_FAILED', 'Webhook body is not valid JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new PaymentError('VALIDATION_FAILED', 'Webhook event must be a JSON object');
  }
  const eventId = cleanText(parsed.id, 'event.id', 180);
  const rawType = cleanText(parsed.type, 'event.type', 100);
  const dataObj = (parsed.data as { object?: Record<string, unknown> } | undefined)?.object;
  if (!dataObj || typeof dataObj !== 'object') {
    throw new PaymentError('VALIDATION_FAILED', 'Webhook event.data.object is required');
  }

  const payloadHash = createHash('sha256').update(rawBody, 'utf8').digest('hex');
  if (
    rawType !== 'payment_intent.succeeded' &&
    rawType !== 'payment_intent.payment_failed' &&
    rawType !== 'payment_intent.canceled'
  ) {
    return {
      event_id: eventId,
      event_type: 'ignored',
      provider_intent_id: typeof dataObj.id === 'string' ? dataObj.id : null,
      amount_minor: null,
      failure_code: null,
      failure_message: null,
      payload_hash: payloadHash
    };
  }

  const providerIntentId = cleanText(dataObj.id, 'data.object.id', 180);
  const amount =
    typeof dataObj.amount === 'number' && Number.isSafeInteger(dataObj.amount) && dataObj.amount >= 0
      ? dataObj.amount
      : null;
  const lastError = dataObj.last_payment_error as Record<string, unknown> | undefined;
  const failureCode =
    lastError && typeof lastError.code === 'string' ? lastError.code.slice(0, 100) : null;
  const failureMessage =
    lastError && typeof lastError.message === 'string' ? lastError.message.slice(0, 500) : null;

  return {
    event_id: eventId,
    event_type: rawType,
    provider_intent_id: providerIntentId,
    amount_minor: amount,
    failure_code: failureCode,
    failure_message: failureMessage,
    payload_hash: payloadHash
  };
}

/**
 * Build URL-encoded form body for Stripe REST API v1 (`/v1/payment_intents` & `/v1/refunds`).
 * VND is a zero-decimal currency in Stripe, so `amount_minor` is passed directly as integer dong.
 */
export function buildStripePaymentIntentForm(input: ProviderCreateInput): string {
  const params = new URLSearchParams();
  params.set('amount', String(input.amount_minor));
  params.set('currency', input.currency.toLowerCase());
  params.set('automatic_payment_methods[enabled]', 'true');
  params.set('metadata[order_id]', String(input.order_id));
  params.set('metadata[checkout_ref]', input.checkout_ref);
  return params.toString();
}

export function buildStripeRefundForm(input: ProviderRefundInput): string {
  const params = new URLSearchParams();
  params.set('payment_intent', input.provider_intent_id);
  params.set('amount', String(input.amount_minor));
  params.set('reason', 'requested_by_customer');
  params.set('metadata[reason]', input.reason.slice(0, 200));
  return params.toString();
}
