CREATE TABLE IF NOT EXISTS autorizacoes_acesso (
 id TEXT PRIMARY KEY NOT NULL,
 usuario_id TEXT NOT NULL REFERENCES usuarios(id),
 igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 status TEXT NOT NULL DEFAULT 'PENDENTE' CHECK(status IN ('PENDENTE','APROVADO','RECUSADO')),
 solicitado_em TEXT NOT NULL,
 decidido_em TEXT,
 decidido_por TEXT REFERENCES usuarios(id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_autorizacao_pendente_usuario ON autorizacoes_acesso(usuario_id) WHERE status='PENDENTE';
CREATE INDEX IF NOT EXISTS idx_autorizacao_igreja_status ON autorizacoes_acesso(igreja_id,status,solicitado_em);
CREATE INDEX IF NOT EXISTS idx_autorizacao_usuario_data ON autorizacoes_acesso(usuario_id,solicitado_em);
