// Only the platform contribution migrations; never migrates church tables.
const migration11 = [
  "CREATE TABLE IF NOT EXISTS platform_contributions (\n id TEXT PRIMARY KEY NOT NULL,\n pessoa_id TEXT NOT NULL REFERENCES pessoas(id),\n amount_cents INTEGER NOT NULL CHECK(amount_cents >= 500),\n frequency TEXT NOT NULL CHECK(frequency IN ('ONCE','MONTHLY')),\n billing_type TEXT NOT NULL CHECK(billing_type IN ('PIX','BOLETO')),\n status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','CONFIRMED','OVERDUE','CANCELED','REFUNDED','FAILED')),\n provider_customer_id TEXT,\n provider_subscription_id TEXT,\n created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))\n)",
  "CREATE TABLE IF NOT EXISTS platform_contribution_payments (\n provider_payment_id TEXT PRIMARY KEY NOT NULL,\n contribution_id TEXT NOT NULL REFERENCES platform_contributions(id),\n amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),\n status TEXT NOT NULL CHECK(status IN ('PENDING','CONFIRMED','OVERDUE','CANCELED','REFUNDED','FAILED')),\n paid_at TEXT,\n updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))\n)",
  "CREATE TABLE IF NOT EXISTS platform_contribution_events (\n provider_event_id TEXT PRIMARY KEY NOT NULL,\n provider_payment_id TEXT NOT NULL,\n event_type TEXT NOT NULL,\n received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))\n)",
  "CREATE INDEX IF NOT EXISTS idx_platform_contributions_person ON platform_contributions(pessoa_id,created_at)",
  "CREATE INDEX IF NOT EXISTS idx_platform_contribution_payments ON platform_contribution_payments(contribution_id,status)",
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_platform_contributions_subscription ON platform_contributions(provider_subscription_id) WHERE provider_subscription_id IS NOT NULL"
];
const migration12 = [
  "ALTER TABLE platform_contributions ADD COLUMN request_key TEXT",
  "ALTER TABLE platform_contributions ADD COLUMN creation_state TEXT NOT NULL DEFAULT 'NEW'",
  "ALTER TABLE platform_contributions ADD COLUMN subscription_status TEXT",
  "ALTER TABLE platform_contributions ADD COLUMN last_reconciled_at TEXT",
  "CREATE UNIQUE INDEX idx_contribution_request ON platform_contributions(pessoa_id,request_key)",
  "ALTER TABLE platform_contribution_payments ADD COLUMN provider_status TEXT",
  "ALTER TABLE platform_contribution_payments ADD COLUMN net_cents INTEGER",
  "ALTER TABLE platform_contribution_payments ADD COLUMN refunded_cents INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE platform_contribution_payments ADD COLUMN due_date TEXT",
  "ALTER TABLE platform_contribution_payments ADD COLUMN invoice_url TEXT",
  "ALTER TABLE platform_contribution_payments ADD COLUMN boleto_url TEXT",
  "ALTER TABLE platform_contribution_payments ADD COLUMN observed_at INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE platform_contribution_events ADD COLUMN processed_at TEXT",
  "ALTER TABLE platform_contribution_events ADD COLUMN contribution_id TEXT",
  "CREATE TABLE platform_contribution_customers (\n pessoa_id TEXT PRIMARY KEY REFERENCES pessoas(id),\n provider_customer_id TEXT UNIQUE,\n creation_state TEXT NOT NULL DEFAULT 'NEW'\n)",
  "CREATE TABLE platform_finance_locks (id TEXT PRIMARY KEY, token TEXT NOT NULL, expires_at INTEGER NOT NULL)",
  "CREATE INDEX idx_contribution_reconcile ON platform_contributions(last_reconciled_at)",
  "CREATE INDEX idx_contribution_paid ON platform_contribution_payments(paid_at,provider_status)"
];
const verified=new WeakSet();
async function complete(db){
 const cols=await db.prepare('PRAGMA table_info(platform_contributions)').all();
 const payments=await db.prepare('PRAGMA table_info(platform_contribution_payments)').all();
 const events=await db.prepare('PRAGMA table_info(platform_contribution_events)').all();
 const tables=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('platform_contribution_customers','platform_finance_locks')").all();
 return ['request_key','creation_state','subscription_status','last_reconciled_at'].every(n=>cols.results.some(c=>c.name===n))&&['provider_status','net_cents','refunded_cents','due_date','invoice_url','boleto_url','observed_at'].every(n=>payments.results.some(c=>c.name===n))&&['processed_at','contribution_id'].every(n=>events.results.some(c=>c.name===n))&&tables.results.length===2;
}
export async function ensureContributionSchema(env){
 const db=env.DB;if(!db)throw new Error('contributions_database_unavailable');if(verified.has(db))return;
 if(!await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='pessoas'").first())throw new Error('existing_application_schema_required');
 await db.batch(migration11.map(s=>db.prepare(s)));
 const cols=await db.prepare('PRAGMA table_info(platform_contributions)').all();
 if(!cols.results.some(c=>c.name==='creation_state')){
  try{await db.batch(migration12.map(s=>db.prepare(s)));}
  catch(e){ // A concurrent request may have completed the same atomic D1 batch.
   if(!await complete(db))throw e;
  }
 }
 if(!await complete(db))throw new Error('contributions_schema_incomplete');
 // Same schema used by Wrangler. Record only the two migrations verified here.
 await db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT UNIQUE,applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)'),
  db.prepare('INSERT OR IGNORE INTO d1_migrations(name) VALUES (?)').bind('0011_contributions.sql'),
  db.prepare('INSERT OR IGNORE INTO d1_migrations(name) VALUES (?)').bind('0012_contribution_operations.sql')
 ]);
 verified.add(db);
}
