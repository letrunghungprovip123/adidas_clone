-- Phase 8: Isolated V2 Payment & Refund schema (payment_db only)
BEGIN;

CREATE TABLE IF NOT EXISTS payment_intents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id BIGINT NOT NULL UNIQUE,
  checkout_ref VARCHAR(120) NOT NULL UNIQUE,
  customer_id BIGINT,
  provider VARCHAR(20) NOT NULL CHECK (provider IN ('STRIPE', 'MOCK', 'COD')),
  payment_method VARCHAR(20) NOT NULL CHECK (payment_method IN ('CARD', 'COD')),
  provider_intent_id VARCHAR(180) NOT NULL UNIQUE,
  client_secret VARCHAR(300),
  amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0 AND amount_minor <= 100000000000),
  refunded_minor BIGINT NOT NULL DEFAULT 0 CHECK (refunded_minor >= 0 AND refunded_minor <= amount_minor),
  currency CHAR(3) NOT NULL DEFAULT 'VND',
  status VARCHAR(32) NOT NULL CHECK (
    status IN ('REQUIRES_ACTION', 'SUCCEEDED', 'FAILED', 'CANCELED', 'PARTIALLY_REFUNDED', 'REFUNDED')
  ),
  idempotency_key VARCHAR(180) NOT NULL UNIQUE,
  request_hash CHAR(64) NOT NULL,
  last_error_code VARCHAR(100),
  last_error_message VARCHAR(500),
  version BIGINT NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  succeeded_at TIMESTAMPTZ,
  canceled_at TIMESTAMPTZ,
  refunded_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_payment_intents_order ON payment_intents (order_id);
CREATE INDEX IF NOT EXISTS idx_payment_intents_provider_id ON payment_intents (provider_intent_id);

CREATE TABLE IF NOT EXISTS payment_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_intent_id UUID NOT NULL REFERENCES payment_intents(id) ON DELETE RESTRICT,
  provider_event_id VARCHAR(180) NOT NULL UNIQUE,
  attempt_status VARCHAR(32) NOT NULL CHECK (attempt_status IN ('SUCCEEDED', 'FAILED', 'CANCELED')),
  amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0),
  failure_code VARCHAR(100),
  failure_message VARCHAR(500),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_payment_attempts_intent ON payment_attempts (payment_intent_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS payment_refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_intent_id UUID NOT NULL REFERENCES payment_intents(id) ON DELETE RESTRICT,
  order_id BIGINT NOT NULL,
  provider_refund_id VARCHAR(180) NOT NULL UNIQUE,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  currency CHAR(3) NOT NULL DEFAULT 'VND',
  reason VARCHAR(250) NOT NULL,
  status VARCHAR(24) NOT NULL CHECK (status IN ('SUCCEEDED', 'FAILED')),
  idempotency_key VARCHAR(180) NOT NULL UNIQUE,
  request_hash CHAR(64) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX IF NOT EXISTS idx_payment_refunds_intent ON payment_refunds (payment_intent_id);

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  event_id VARCHAR(180) PRIMARY KEY,
  provider VARCHAR(20) NOT NULL,
  event_type VARCHAR(100) NOT NULL,
  provider_intent_id VARCHAR(180),
  payload_hash CHAR(64) NOT NULL,
  outcome VARCHAR(40) NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS payment_operations (
  operation_key VARCHAR(220) PRIMARY KEY,
  request_hash CHAR(64) NOT NULL,
  result JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS payment_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  topic VARCHAR(120) NOT NULL,
  envelope JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  published_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_payment_outbox_pending
  ON payment_outbox (created_at, id)
  WHERE published_at IS NULL;

COMMIT;
