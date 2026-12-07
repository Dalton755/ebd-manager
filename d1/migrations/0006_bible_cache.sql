-- Shared, temporary licensed Scripture cache. Never a permanent Bible archive.
CREATE TABLE IF NOT EXISTS biblia_cache (
  chave TEXT PRIMARY KEY NOT NULL,
  conteudo TEXT NOT NULL,
  expira_em INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_biblia_cache_expiracao ON biblia_cache(expira_em);
