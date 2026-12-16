-- Integração opcional EBD Manager ↔ Igreja ADVE (Missão 08.2 da Igreja ADVE).
-- Só guarda o vínculo consentido (pessoa ↔ identificador opaco enviado à ADVE) e os nonces anti-replay.
-- Nenhum dado da ADVE é armazenado aqui. O Worker também cria estas tabelas se faltarem (idempotente).
CREATE TABLE IF NOT EXISTS adve_vinculos (
  pessoa_id TEXT PRIMARY KEY NOT NULL REFERENCES pessoas(id) ON DELETE CASCADE,
  subject TEXT NOT NULL UNIQUE,
  escopos TEXT NOT NULL,
  vinculado_em TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS adve_nonces (
  servico TEXT NOT NULL,
  nonce TEXT NOT NULL,
  expira INTEGER NOT NULL,
  PRIMARY KEY (servico, nonce)
);
CREATE INDEX IF NOT EXISTS idx_adve_nonces_expira ON adve_nonces(expira);
