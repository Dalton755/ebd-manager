-- Complementos de notificações Push do EBD Manager.
-- Não altera/remover notificações existentes nem a chave VAPID.
-- Os campos p256dh/auth do cadastro legado são acrescentados pelo
-- verificador idempotente do Worker, somente se ainda estiverem ausentes.

CREATE TABLE IF NOT EXISTS notificacoes_preferencias (
  igreja_id TEXT NOT NULL REFERENCES igrejas(id),
  pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
  tipo TEXT NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1 CHECK(ativo IN (0,1)),
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (igreja_id,pessoa_id,tipo)
);
CREATE INDEX IF NOT EXISTS idx_notificacoes_preferencias_pessoa
  ON notificacoes_preferencias(igreja_id,pessoa_id);

CREATE TABLE IF NOT EXISTS notificacoes_configuracoes (
  igreja_id TEXT NOT NULL REFERENCES igrejas(id),
  tipo TEXT NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1 CHECK(ativo IN (0,1)),
  antecedencia_minutos INTEGER NOT NULL DEFAULT 30,
  titulo TEXT,
  mensagem TEXT,
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (igreja_id,tipo)
);

CREATE TABLE IF NOT EXISTS notificacoes_automaticas (
  id TEXT PRIMARY KEY NOT NULL,
  igreja_id TEXT NOT NULL REFERENCES igrejas(id),
  aula_id TEXT NOT NULL REFERENCES aulas(id),
  pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
  tipo TEXT NOT NULL,
  evento_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notificacoes_automaticas_evento
  ON notificacoes_automaticas(igreja_id,aula_id,pessoa_id,tipo);

CREATE TABLE IF NOT EXISTS notificacoes_campanhas (
  id TEXT PRIMARY KEY NOT NULL,
  igreja_id TEXT NOT NULL REFERENCES igrejas(id),
  criado_por TEXT NOT NULL REFERENCES pessoas(id),
  titulo TEXT NOT NULL,
  mensagem TEXT NOT NULL,
  publico_tipo TEXT NOT NULL,
  publico_filtro TEXT,
  agendado_em TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'AGENDADA',
  total_destinatarios INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL,
  enviado_em TEXT
);
CREATE INDEX IF NOT EXISTS idx_notificacoes_campanhas_pendentes
  ON notificacoes_campanhas(status,agendado_em);

CREATE TABLE IF NOT EXISTS notificacoes_campanha_destinatarios (
  campanha_id TEXT NOT NULL REFERENCES notificacoes_campanhas(id),
  pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
  notificacao_id TEXT NOT NULL UNIQUE,
  PRIMARY KEY (campanha_id,pessoa_id)
);

CREATE TABLE IF NOT EXISTS notificacoes_push_envios (
  id TEXT PRIMARY KEY NOT NULL,
  igreja_id TEXT NOT NULL REFERENCES igrejas(id),
  pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
  notificacao_id TEXT NOT NULL,
  campanha_id TEXT,
  dispositivo_hash TEXT,
  status TEXT NOT NULL,
  codigo_http INTEGER,
  criado_em TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notificacoes_push_envios_resultado
  ON notificacoes_push_envios(igreja_id,status,criado_em);
