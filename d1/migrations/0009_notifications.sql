CREATE TABLE IF NOT EXISTS notificacoes (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
 tipo TEXT NOT NULL,
 titulo TEXT NOT NULL,
 mensagem TEXT NOT NULL,
 aula_id TEXT,
 url TEXT NOT NULL DEFAULT '/inicio',
 lida INTEGER NOT NULL DEFAULT 0 CHECK(lida IN (0,1)),
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notificacoes_pessoa ON notificacoes(igreja_id,pessoa_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notificacoes_nao_lidas ON notificacoes(igreja_id,pessoa_id,lida);
