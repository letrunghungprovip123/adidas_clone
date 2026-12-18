import { createHash } from 'node:crypto';
import {
  PaymentError,
  buildStripePaymentIntentForm,
  buildStripeRefundForm,
  type PaymentConfig,
  type PaymentGatewayProvider,
  type ProviderCreateInput,
  type ProviderCreateOutput,
  type ProviderRefundInput,
  type ProviderRefundOutput
} from './payment.core';

export const PAYMENT_GATEWAY_PROVIDER = Symbol('PAYMENT_GATEWAY_PROVIDER');

/**
 * Live Stripe REST API v1 client (`https://api.stripe.com/v1/*`).
 * Uses native Node 24 `fetch` with `Authorization: Bearer <V2_STRIPE_SECRET_KEY>` and `Idempotency-Key` headers.
 * Never logs or exposes `stripeSecretKey`.
 */
export class StripePaymentProvider implements PaymentGatewayProvider {
  readonly kind = 'STRIPE' as const;

  constructor(private readonly cfg: PaymentConfig) {
    if (!cfg.stripeSecretKey) {
      throw new PaymentError('VALIDATION_FAILED', 'StripePaymentProvider requires stripeSecretKey');
    }
  }

  private async postForm(path: string, formBody: string, idempotencyKey: string): Promise<Record<string, unknown>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.cfg.timeoutMs);
    try {
      const res = await fetch(`${this.cfg.stripeBaseUrl}${path}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.cfg.stripeSecretKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': idempotencyKey
        },
        body: formBody,
        signal: controller.signal
      });
      const text = await res.text();
      let json: Record<string, unknown> = {};
      try {
        json = JSON.parse(text) as Record<string, unknown>;
      } catch {
        throw new PaymentError('PROVIDER_UNAVAILABLE', `Stripe returned non-JSON HTTP ${res.status}`, res.status >= 500);
      }

      if (!res.ok) {
        const errObj = json.error as Record<string, unknown> | undefined;
        const msg =
          errObj && typeof errObj.message === 'string'
            ? errObj.message
            : `Stripe error HTTP ${res.status}`;
        if (res.status === 401 || res.status === 403) {
          throw new PaymentError('UNAUTHORIZED', 'Stripe API authentication failed', false);
        }
        if (res.status === 429 || res.status >= 500) {
          throw new PaymentError('PROVIDER_UNAVAILABLE', msg, true);
        }
        throw new PaymentError('PROVIDER_REJECTED', msg, false);
      }
      return json;
    } catch (e) {
      if (e instanceof PaymentError) throw e;
      throw new PaymentError('PROVIDER_UNAVAILABLE', 'Stripe network request failed or timed out', true);
    } finally {
      clearTimeout(timer);
    }
  }

  async createIntent(input: ProviderCreateInput): Promise<ProviderCreateOutput> {
    const body = buildStripePaymentIntentForm(input);
    const res = await this.postForm('/v1/payment_intents', body, `pi-create:${input.idempotency_key}`);
    const id = typeof res.id === 'string' ? res.id : '';
    const clientSecret = typeof res.client_secret === 'string' ? res.client_secret : '';
    const rawStatus = typeof res.status === 'string' ? res.status : 'requires_payment_method';
    if (!id.startsWith('pi_') || !clientSecret) {
      throw new PaymentError('PROVIDER_UNAVAILABLE', 'Stripe response missing PaymentIntent id or client_secret');
    }
    return {
      provider: 'STRIPE',
      provider_intent_id: id,
      client_secret: clientSecret,
      status: rawStatus === 'succeeded' ? 'SUCCEEDED' : 'REQUIRES_ACTION'
    };
  }

  async retrieveIntent(providerIntentId: string): Promise<{ status: string; amount_minor: number | null }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.cfg.timeoutMs);
    try {
      const res = await fetch(
        `${this.cfg.stripeBaseUrl}/v1/payment_intents/${encodeURIComponent(providerIntentId)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${this.cfg.stripeSecretKey}`
          },
          signal: controller.signal
        }
      );
      const text = await res.text();
      let json: Record<string, unknown> = {};
      try {
        json = JSON.parse(text) as Record<string, unknown>;
      } catch {
        throw new PaymentError('PROVIDER_UNAVAILABLE', `Stripe returned non-JSON HTTP ${res.status}`, res.status >= 500);
      }
      if (!res.ok) {
        const errObj = json.error as Record<string, unknown> | undefined;
        const msg = errObj && typeof errObj.message === 'string' ? errObj.message : `Stripe error HTTP ${res.status}`;
        throw new PaymentError(res.status >= 500 || res.status === 429 ? 'PROVIDER_UNAVAILABLE' : 'PROVIDER_REJECTED', msg, res.status >= 500 || res.status === 429);
      }
      return {
        status: typeof json.status === 'string' ? json.status : 'unknown',
        amount_minor: typeof json.amount === 'number' && Number.isSafeInteger(json.amount) ? json.amount : null
      };
    } catch (e) {
      if (e instanceof PaymentError) throw e;
      throw new PaymentError('PROVIDER_UNAVAILABLE', 'Stripe network request failed or timed out', true);
    } finally {
      clearTimeout(timer);
    }
  }

  async cancelIntent(providerIntentId: string, idempotencyKey: string): Promise<{ canceled: boolean }> {
    const res = await this.postForm(
      `/v1/payment_intents/${encodeURIComponent(providerIntentId)}/cancel`,
      '',
      `pi-cancel:${idempotencyKey}`
    );
    return { canceled: res.status === 'canceled' };
  }

  async createRefund(input: ProviderRefundInput): Promise<ProviderRefundOutput> {
    const body = buildStripeRefundForm(input);
    const res = await this.postForm('/v1/refunds', body, `re-create:${input.idempotency_key}`);
    const id = typeof res.id === 'string' ? res.id : '';
    if (!id.startsWith('re_')) {
      throw new PaymentError('PROVIDER_UNAVAILABLE', 'Stripe response missing Refund id');
    }
    return {
      provider_refund_id: id,
      amount_minor: typeof res.amount === 'number' ? res.amount : input.amount_minor,
      status: 'SUCCEEDED'
    };
  }
}

/**
 * Deterministic offline payment provider for local dev and CI when `V2_STRIPE_SECRET_KEY` is not set.
 */
export class MockPaymentProvider implements PaymentGatewayProvider {
  readonly kind = 'MOCK' as const;

  async createIntent(input: ProviderCreateInput): Promise<ProviderCreateOutput> {
    const digest = createHash('sha256')
      .update(`${input.order_id}:${input.checkout_ref}:${input.idempotency_key}`)
      .digest('hex')
      .slice(0, 24);
    const id = `pi_mock_${digest}`;
    return {
      provider: 'MOCK',
      provider_intent_id: id,
      client_secret: `${id}_secret_${digest.slice(0, 12)}`,
      status: 'REQUIRES_ACTION'
    };
  }

  async cancelIntent(): Promise<{ canceled: boolean }> {
    return { canceled: true };
  }

  async createRefund(input: ProviderRefundInput): Promise<ProviderRefundOutput> {
    const digest = createHash('sha256')
      .update(`${input.provider_intent_id}:${input.amount_minor}:${input.idempotency_key}`)
      .digest('hex')
      .slice(0, 24);
    return {
      provider_refund_id: `re_mock_${digest}`,
      amount_minor: input.amount_minor,
      status: 'SUCCEEDED'
    };
  }
}
