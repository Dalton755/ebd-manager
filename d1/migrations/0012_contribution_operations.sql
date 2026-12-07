-- Additive migration: preserve the original ledger and all church finances.
ALTER TABLE platform_contributions ADD COLUMN request_key TEXT;
ALTER TABLE platform_contributions ADD COLUMN creation_state TEXT NOT NULL DEFAULT 'NEW';
ALTER TABLE platform_contributions ADD COLUMN subscription_status TEXT;
ALTER TABLE platform_contributions ADD COLUMN last_reconciled_at TEXT;
CREATE UNIQUE INDEX idx_contribution_request ON platform_contributions(pessoa_id,request_key);
ALTER TABLE platform_contribution_payments ADD COLUMN provider_status TEXT;
ALTER TABLE platform_contribution_payments ADD COLUMN net_cents INTEGER;
ALTER TABLE platform_contribution_payments ADD COLUMN refunded_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE platform_contribution_payments ADD COLUMN due_date TEXT;
ALTER TABLE platform_contribution_payments ADD COLUMN invoice_url TEXT;
ALTER TABLE platform_contribution_payments ADD COLUMN boleto_url TEXT;
ALTER TABLE platform_contribution_payments ADD COLUMN observed_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE platform_contribution_events ADD COLUMN processed_at TEXT;
ALTER TABLE platform_contribution_events ADD COLUMN contribution_id TEXT;
CREATE TABLE platform_contribution_customers (
 pessoa_id TEXT PRIMARY KEY REFERENCES pessoas(id),
 provider_customer_id TEXT UNIQUE,
 creation_state TEXT NOT NULL DEFAULT 'NEW'
);
CREATE TABLE platform_finance_locks (id TEXT PRIMARY KEY, token TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX idx_contribution_reconcile ON platform_contributions(last_reconciled_at);
CREATE INDEX idx_contribution_paid ON platform_contribution_payments(paid_at,provider_status);
