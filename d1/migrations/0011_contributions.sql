-- Platform contributions, isolated from church finances.
CREATE TABLE IF NOT EXISTS platform_contributions (
 id TEXT PRIMARY KEY NOT NULL,
 pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
 amount_cents INTEGER NOT NULL CHECK(amount_cents >= 500),
 frequency TEXT NOT NULL CHECK(frequency IN ('ONCE','MONTHLY')),
 billing_type TEXT NOT NULL CHECK(billing_type IN ('PIX','BOLETO')),
 status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','CONFIRMED','OVERDUE','CANCELED','REFUNDED','FAILED')),
 provider_customer_id TEXT,
 provider_subscription_id TEXT,
 created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS platform_contribution_payments (
 provider_payment_id TEXT PRIMARY KEY NOT NULL,
 contribution_id TEXT NOT NULL REFERENCES platform_contributions(id),
 amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
 status TEXT NOT NULL CHECK(status IN ('PENDING','CONFIRMED','OVERDUE','CANCELED','REFUNDED','FAILED')),
 paid_at TEXT,
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS platform_contribution_events (
 provider_event_id TEXT PRIMARY KEY NOT NULL,
 provider_payment_id TEXT NOT NULL,
 event_type TEXT NOT NULL,
 received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_platform_contributions_person ON platform_contributions(pessoa_id,created_at);
CREATE INDEX IF NOT EXISTS idx_platform_contribution_payments ON platform_contribution_payments(contribution_id,status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_platform_contributions_subscription ON platform_contributions(provider_subscription_id) WHERE provider_subscription_id IS NOT NULL;
