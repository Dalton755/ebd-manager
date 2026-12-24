-- EBD Manager: Avaliações, Missão 08 (notificações, automações e histórico de classes).
-- Não destrutiva: ADD COLUMN com padrão, CREATE TABLE/INDEX IF NOT EXISTS e preenchimento de colunas novas ainda nulas.
-- Nenhum dado existente é alterado ou removido. As colunas p256dh/auth de push_dispositivos são garantidas pelo Worker
-- (verificação PRAGMA), porque o banco de produção já as possui e um ADD COLUMN repetido falharia.
-- Fonte única: worker/assessment-schema.mjs.
ALTER TABLE avaliacao_configuracoes ADD COLUMN lembrete_24h INTEGER NOT NULL DEFAULT 1 CHECK(lembrete_24h IN (0,1));
ALTER TABLE avaliacao_configuracoes ADD COLUMN lembrete_2h INTEGER NOT NULL DEFAULT 1 CHECK(lembrete_2h IN (0,1));
ALTER TABLE avaliacao_configuracoes ADD COLUMN lembrete_30min INTEGER NOT NULL DEFAULT 1 CHECK(lembrete_30min IN (0,1));
ALTER TABLE avaliacao_configuracoes ADD COLUMN ranking_desempate_tempo INTEGER NOT NULL DEFAULT 0 CHECK(ranking_desempate_tempo IN (0,1));
ALTER TABLE avaliacao_configuracoes ADD COLUMN exportacao_professores INTEGER NOT NULL DEFAULT 0 CHECK(exportacao_professores IN (0,1));
ALTER TABLE avaliacao_tentativas ADD COLUMN classe_id TEXT;
ALTER TABLE avaliacao_tentativas ADD COLUMN classe_origem TEXT CHECK(classe_origem IS NULL OR classe_origem IN ('REGISTRADA','EVIDENCIA_CLASSE_UNICA','EVIDENCIA_PRESENCA','INDETERMINADA'));
CREATE TABLE IF NOT EXISTS avaliacao_notificacoes_fila (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 pessoa_id TEXT NOT NULL,
 tipo TEXT NOT NULL,
 categoria TEXT NOT NULL CHECK(categoria IN ('AVALIACOES','LEMBRETES','RESULTADOS','ALTERACOES','CORRECOES','RESUMOS','TESTE')),
 entidade_tipo TEXT,
 entidade_id TEXT,
 titulo TEXT NOT NULL CHECK(length(titulo)<=120),
 mensagem TEXT NOT NULL CHECK(length(mensagem)<=600),
 url TEXT NOT NULL DEFAULT '/avaliacoes',
 detalhes_json TEXT NOT NULL DEFAULT '{}',
 agendada_para TEXT NOT NULL,
 expira_em TEXT,
 status TEXT NOT NULL DEFAULT 'PENDENTE' CHECK(status IN ('PENDENTE','PROCESSANDO','ENVIADA','FALHA','CANCELADA','IGNORADA')),
 tentativas INTEGER NOT NULL DEFAULT 0 CHECK(tentativas>=0),
 max_tentativas INTEGER NOT NULL DEFAULT 5 CHECK(max_tentativas BETWEEN 1 AND 10),
 proxima_tentativa_em TEXT,
 processando_desde TEXT,
 lote_id TEXT,
 processada_em TEXT,
 motivo_falha TEXT,
 chave_idempotencia TEXT NOT NULL UNIQUE,
 canal_interno TEXT CHECK(canal_interno IS NULL OR canal_interno IN ('ENTREGUE','DESATIVADO')),
 canal_push TEXT CHECK(canal_push IS NULL OR canal_push IN ('ACEITO','SEM_DISPOSITIVO','DESATIVADO','RECUSADO','FALHA','NAO_CONFIGURADO')),
 notificacao_id TEXT,
 push_aceito_em TEXT,
 recebida_em TEXT,
 aberta_em TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_av_fila_processamento ON avaliacao_notificacoes_fila(status,agendada_para);
CREATE INDEX IF NOT EXISTS idx_av_fila_igreja ON avaliacao_notificacoes_fila(igreja_id,status,created_at);
CREATE INDEX IF NOT EXISTS idx_av_fila_pessoa ON avaliacao_notificacoes_fila(igreja_id,pessoa_id,created_at);
CREATE INDEX IF NOT EXISTS idx_av_fila_notificacao ON avaliacao_notificacoes_fila(notificacao_id);
CREATE TABLE IF NOT EXISTS avaliacao_notificacao_preferencias (
 igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 pessoa_id TEXT NOT NULL,
 avaliacoes INTEGER NOT NULL DEFAULT 1 CHECK(avaliacoes IN (0,1)),
 lembretes INTEGER NOT NULL DEFAULT 1 CHECK(lembretes IN (0,1)),
 resultados INTEGER NOT NULL DEFAULT 1 CHECK(resultados IN (0,1)),
 correcoes INTEGER NOT NULL DEFAULT 1 CHECK(correcoes IN (0,1)),
 entregas INTEGER NOT NULL DEFAULT 1 CHECK(entregas IN (0,1)),
 resumo_diario INTEGER NOT NULL DEFAULT 1 CHECK(resumo_diario IN (0,1)),
 resumo_semanal INTEGER NOT NULL DEFAULT 1 CHECK(resumo_semanal IN (0,1)),
 horario_preferencial TEXT NOT NULL DEFAULT '07:00' CHECK(length(horario_preferencial)=5),
 silencio_inicio TEXT CHECK(silencio_inicio IS NULL OR length(silencio_inicio)=5),
 silencio_fim TEXT CHECK(silencio_fim IS NULL OR length(silencio_fim)=5),
 push INTEGER NOT NULL DEFAULT 1 CHECK(push IN (0,1)),
 interna INTEGER NOT NULL DEFAULT 1 CHECK(interna IN (0,1)),
 push_recusado_em TEXT,
 updated_at TEXT NOT NULL,
 PRIMARY KEY (igreja_id,pessoa_id)
);
CREATE TABLE IF NOT EXISTS avaliacao_publico_historico (
 igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 avaliacao_id TEXT NOT NULL,
 pessoa_id TEXT NOT NULL,
 classe_id TEXT,
 registrado_em TEXT NOT NULL,
 PRIMARY KEY (avaliacao_id,pessoa_id)
);
CREATE INDEX IF NOT EXISTS idx_av_publico_historico_igreja ON avaliacao_publico_historico(igreja_id,avaliacao_id);
CREATE TABLE IF NOT EXISTS automacao_execucoes (
 id TEXT PRIMARY KEY NOT NULL,
 origem TEXT NOT NULL CHECK(origem IN ('CRON','MANUAL','TESTE')),
 agendada_para TEXT,
 iniciada_em TEXT NOT NULL,
 concluida_em TEXT,
 duracao_ms INTEGER,
 atraso_ms INTEGER,
 status TEXT NOT NULL DEFAULT 'EXECUTANDO' CHECK(status IN ('EXECUTANDO','CONCLUIDA','PARCIAL','ERRO','IGNORADA')),
 resumo_json TEXT NOT NULL DEFAULT '{}',
 erro TEXT
);
CREATE INDEX IF NOT EXISTS idx_automacao_execucoes_inicio ON automacao_execucoes(iniciada_em);
CREATE TABLE IF NOT EXISTS automacao_travas (
 nome TEXT PRIMARY KEY NOT NULL,
 dono TEXT,
 expira_em TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS automacao_estado (
 chave TEXT PRIMARY KEY NOT NULL,
 valor TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_avaliacao_eventos_tipo ON avaliacao_eventos(tipo,created_at);
CREATE INDEX IF NOT EXISTS idx_avaliacao_resultados_publicacao ON avaliacao_resultados(publicado_em);
CREATE INDEX IF NOT EXISTS idx_avaliacoes_encerramento ON avaliacoes(status,encerra_em);
CREATE INDEX IF NOT EXISTS idx_avaliacao_tentativas_status_correcao ON avaliacao_tentativas(status,correcao_status);
CREATE TABLE IF NOT EXISTS notificacoes_preferencias (
  igreja_id TEXT NOT NULL REFERENCES igrejas(id),
  pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
  tipo TEXT NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1 CHECK(ativo IN (0,1)),
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (igreja_id,pessoa_id,tipo)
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
CREATE TABLE IF NOT EXISTS notificacoes_campanha_destinatarios (
  campanha_id TEXT NOT NULL,
  pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
  notificacao_id TEXT NOT NULL UNIQUE,
  PRIMARY KEY (campanha_id,pessoa_id)
);
CREATE INDEX IF NOT EXISTS idx_push_envios_igreja ON notificacoes_push_envios(igreja_id,criado_em);
UPDATE avaliacao_tentativas SET classe_id=(SELECT ac.classe_id FROM avaliacao_classes ac WHERE ac.avaliacao_id=avaliacao_tentativas.avaliacao_id AND ac.igreja_id=avaliacao_tentativas.igreja_id),classe_origem='EVIDENCIA_CLASSE_UNICA' WHERE classe_origem IS NULL AND (SELECT count(*) FROM avaliacao_classes ac WHERE ac.avaliacao_id=avaliacao_tentativas.avaliacao_id AND ac.igreja_id=avaliacao_tentativas.igreja_id)=1;
UPDATE avaliacao_tentativas SET classe_id=(SELECT min(au.classe_id) FROM presencas pr JOIN aulas au ON au.id=pr.aula_id WHERE pr.pessoa_id=avaliacao_tentativas.pessoa_id AND pr.igreja_id=avaliacao_tentativas.igreja_id AND pr.status_validacao<>'REJEITADO' AND pr.data BETWEEN date(avaliacao_tentativas.iniciada_em,'-7 days') AND date(avaliacao_tentativas.iniciada_em,'+7 days') AND au.classe_id IN (SELECT ac.classe_id FROM avaliacao_classes ac WHERE ac.avaliacao_id=avaliacao_tentativas.avaliacao_id AND ac.igreja_id=avaliacao_tentativas.igreja_id)),classe_origem='EVIDENCIA_PRESENCA' WHERE classe_origem IS NULL AND (SELECT count(DISTINCT au.classe_id) FROM presencas pr JOIN aulas au ON au.id=pr.aula_id WHERE pr.pessoa_id=avaliacao_tentativas.pessoa_id AND pr.igreja_id=avaliacao_tentativas.igreja_id AND pr.status_validacao<>'REJEITADO' AND pr.data BETWEEN date(avaliacao_tentativas.iniciada_em,'-7 days') AND date(avaliacao_tentativas.iniciada_em,'+7 days') AND au.classe_id IN (SELECT ac.classe_id FROM avaliacao_classes ac WHERE ac.avaliacao_id=avaliacao_tentativas.avaliacao_id AND ac.igreja_id=avaliacao_tentativas.igreja_id))=1;
UPDATE avaliacao_tentativas SET classe_origem='INDETERMINADA' WHERE classe_origem IS NULL;
