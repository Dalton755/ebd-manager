-- SOMENTE HOMOLOGAÇÃO (Missão 08.2.1 da Igreja ADVE). Não é migration e nunca roda em produção.
-- As tabelas usuarios/sessoes existem no banco de produção desde antes das migrations versionadas (0002 e 0003 já as
-- referenciam). Para um banco de homologação novo, este arquivo as cria com as colunas usadas pelo código
-- (worker/auth-preview.mjs e worker/access-preview.mjs). Idempotente.
CREATE TABLE IF NOT EXISTS usuarios (
  id TEXT PRIMARY KEY NOT NULL,
  google_id TEXT UNIQUE,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  nome TEXT NOT NULL,
  foto_url TEXT,
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0,1)),
  ultimo_acesso TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS sessoes (
  id TEXT PRIMARY KEY NOT NULL,
  usuario_id TEXT NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expira_em TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_sessoes_usuario ON sessoes(usuario_id);
