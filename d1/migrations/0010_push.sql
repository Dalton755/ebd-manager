CREATE TABLE IF NOT EXISTS push_dispositivos (
 endpoint TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
 criado_em TEXT NOT NULL,
 ultimo_aviso_em TEXT NOT NULL,
 tentar_apos TEXT NOT NULL,
 falhas INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_push_pessoa ON push_dispositivos(igreja_id,pessoa_id);
CREATE INDEX IF NOT EXISTS idx_push_tentar ON push_dispositivos(tentar_apos);
