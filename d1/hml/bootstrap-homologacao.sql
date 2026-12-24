-- SOMENTE HOMOLOGAÇÃO: banco D1 novo e vazio. Gerado por scripts/gerar-bootstrap-homologacao.mjs.
-- SOMENTE HOMOLOGAÇÃO. Não é migration versionada e nunca deve rodar em produção.
-- As tabelas usuarios/sessoes existem no banco de produção desde antes das migrations (0002 e 0003 já as referenciam).
-- Para um banco de homologação novo, este arquivo as cria com as colunas usadas por worker/auth-preview.mjs. Idempotente.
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

-- >>> 0001_core.sql
-- EBD Manager: núcleo inicial de homologação D1.
-- Identificadores UUID serão fornecidos pela API; nenhuma conta ou dado é inserido.
CREATE TABLE IF NOT EXISTS igrejas (
  id TEXT PRIMARY KEY NOT NULL,
  nome TEXT NOT NULL,
  sigla TEXT, cnpj TEXT, telefone TEXT, email TEXT, logo_url TEXT,
  ativa INTEGER NOT NULL DEFAULT 1 CHECK (ativa IN (0,1)),
  modo_demo INTEGER NOT NULL DEFAULT 0 CHECK (modo_demo IN (0,1)),
  demo_expira_em TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS congregacoes (
  id TEXT PRIMARY KEY NOT NULL,
  igreja_id TEXT NOT NULL REFERENCES igrejas(id),
  nome TEXT NOT NULL, codigo TEXT, sigla TEXT, telefone TEXT, email TEXT,
  endereco TEXT, cidade TEXT, estado TEXT, cep TEXT,
  latitude REAL, longitude REAL, raio_checkin INTEGER NOT NULL DEFAULT 100,
  logo_url TEXT, ativa INTEGER NOT NULL DEFAULT 1 CHECK (ativa IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS classes (
  id TEXT PRIMARY KEY NOT NULL,
  igreja_id TEXT NOT NULL REFERENCES igrejas(id),
  nome TEXT NOT NULL, descricao TEXT, idade_minima INTEGER, idade_maxima INTEGER, cor TEXT,
  codigo_acesso TEXT NOT NULL UNIQUE CHECK (length(codigo_acesso)=8 AND codigo_acesso NOT GLOB '*[^0-9]*'),
  ativa INTEGER NOT NULL DEFAULT 1 CHECK (ativa IN (0,1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (igreja_id,id)
);
CREATE TABLE IF NOT EXISTS pessoas (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT UNIQUE,
  igreja_id TEXT REFERENCES igrejas(id),
  classe_id TEXT,
  nome TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  telefone TEXT,
  perfil TEXT NOT NULL DEFAULT 'PENDENTE' CHECK (perfil IN ('PENDENTE','ADMIN','PASTOR','SUPERINTENDENTE','SECRETARIO','PROFESSOR','ALUNO')),
  status TEXT NOT NULL DEFAULT 'PENDENTE' CHECK (status IN ('PENDENTE','ATIVO','INATIVO','BLOQUEADO')),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0,1)),
  senha_temporaria INTEGER NOT NULL DEFAULT 0 CHECK (senha_temporaria IN (0,1)),
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE (igreja_id,id),
  CHECK (classe_id IS NULL OR igreja_id IS NOT NULL),
  FOREIGN KEY (igreja_id,classe_id) REFERENCES classes(igreja_id,id)
);
CREATE TABLE IF NOT EXISTS classe_alunos (
  id TEXT PRIMARY KEY NOT NULL,
  igreja_id TEXT NOT NULL REFERENCES igrejas(id),
  classe_id TEXT NOT NULL,
  pessoa_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  FOREIGN KEY (igreja_id,classe_id) REFERENCES classes(igreja_id,id) ON DELETE CASCADE,
  FOREIGN KEY (igreja_id,pessoa_id) REFERENCES pessoas(igreja_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_congregacoes_igreja ON congregacoes(igreja_id);
CREATE INDEX IF NOT EXISTS idx_classes_igreja ON classes(igreja_id,ativa);
CREATE INDEX IF NOT EXISTS idx_pessoas_igreja ON pessoas(igreja_id,ativo);
CREATE INDEX IF NOT EXISTS idx_pessoas_classe ON pessoas(classe_id);
CREATE INDEX IF NOT EXISTS idx_classe_alunos_classe ON classe_alunos(classe_id);

-- >>> 0002_join_rate_limit.sql
CREATE TABLE IF NOT EXISTS tentativas_classe (
  usuario_id TEXT PRIMARY KEY NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  janela INTEGER NOT NULL,
  total INTEGER NOT NULL DEFAULT 1 CHECK(total BETWEEN 1 AND 10)
);

-- >>> 0003_access_approvals.sql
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

-- >>> 0004_lessons.sql
CREATE TABLE IF NOT EXISTS trimestres (
 id TEXT PRIMARY KEY NOT NULL, igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 numero INTEGER NOT NULL CHECK(numero BETWEEN 1 AND 4), ano INTEGER NOT NULL CHECK(ano>=2000),
 tema TEXT NOT NULL DEFAULT '', ativo INTEGER NOT NULL DEFAULT 0 CHECK(ativo IN (0,1)),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(igreja_id,numero,ano), UNIQUE(igreja_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_trimestre_ativo ON trimestres(igreja_id) WHERE ativo=1;
CREATE TABLE IF NOT EXISTS trimestres_classes (
 id TEXT PRIMARY KEY NOT NULL, trimestre_id TEXT NOT NULL REFERENCES trimestres(id),
 classe_id TEXT NOT NULL REFERENCES classes(id), tema TEXT NOT NULL DEFAULT '',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(trimestre_id,classe_id)
);
CREATE TABLE IF NOT EXISTS aulas (
 id TEXT PRIMARY KEY NOT NULL, trimestre_id TEXT NOT NULL REFERENCES trimestres(id),
 classe_id TEXT NOT NULL REFERENCES classes(id), numero INTEGER NOT NULL CHECK(numero>=1),
 titulo TEXT NOT NULL, data TEXT NOT NULL, hora_inicio TEXT, hora_fim TEXT,
 professor_id TEXT REFERENCES pessoas(id), link_drive TEXT,
 imagem_path TEXT, imagem_nome TEXT, imagem_posicao_x REAL, imagem_posicao_y REAL, imagem_zoom REAL,
 cancelada INTEGER NOT NULL DEFAULT 0 CHECK(cancelada IN (0,1)), cancelada_em TEXT,
 cancelada_por TEXT REFERENCES pessoas(id), motivo_cancelamento TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_aulas_trimestre_classe ON aulas(trimestre_id,classe_id,numero);
CREATE INDEX IF NOT EXISTS idx_aulas_professor ON aulas(professor_id,data);

-- >>> 0005_presentations.sql
CREATE TABLE IF NOT EXISTS apresentacoes_aula (
 id TEXT PRIMARY KEY NOT NULL,
 aula_id TEXT NOT NULL UNIQUE REFERENCES aulas(id),
 arquivo_path TEXT NOT NULL UNIQUE,
 arquivo_nome TEXT NOT NULL,
 arquivo_tipo TEXT NOT NULL DEFAULT 'application/pdf',
 total_paginas INTEGER,
 enviado_por TEXT REFERENCES pessoas(id),
 versao_publicada_id TEXT,
 publicada_em TEXT,
 publicada_por TEXT REFERENCES pessoas(id),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- >>> 0006_bible_cache.sql
-- Shared, temporary licensed Scripture cache. Never a permanent Bible archive.
CREATE TABLE IF NOT EXISTS biblia_cache (
  chave TEXT PRIMARY KEY NOT NULL,
  conteudo TEXT NOT NULL,
  expira_em INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_biblia_cache_expiracao ON biblia_cache(expira_em);

-- >>> 0007_bible_metrics.sql
-- Aggregated usage only. No user identity or Bible text in analytics.
CREATE TABLE IF NOT EXISTS biblia_uso_diario (
 dia TEXT NOT NULL,
 igreja_id TEXT NOT NULL,
 versao TEXT NOT NULL,
 referencia TEXT NOT NULL,
 origem TEXT NOT NULL CHECK(origem IN ('d1','d1_interval','cache','api','erro')),
 consultas INTEGER NOT NULL DEFAULT 0,
 tempo_total_ms INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(dia,igreja_id,versao,referencia,origem)
);
CREATE INDEX IF NOT EXISTS idx_biblia_uso_igreja_dia ON biblia_uso_diario(igreja_id,dia);
CREATE TABLE IF NOT EXISTS biblia_api_diario (
 dia TEXT NOT NULL,
 tipo TEXT NOT NULL CHECK(tipo IN ('catalogo','passagem')),
 chamadas INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(dia,tipo)
);
CREATE TABLE IF NOT EXISTS biblia_metricas_config (
 id INTEGER PRIMARY KEY CHECK(id=1),
 inicio TEXT NOT NULL
);
INSERT OR IGNORE INTO biblia_metricas_config(id,inicio) VALUES(1,strftime('%Y-%m-%dT%H:%M:%fZ','now'));

-- >>> 0008_attendance.sql
CREATE TABLE IF NOT EXISTS presencas (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
 aula_id TEXT REFERENCES aulas(id),
 data TEXT NOT NULL,
 hora_checkin TEXT,
 tipo_registro TEXT NOT NULL CHECK(tipo_registro IN ('CHECKIN','CHAMADA')),
 registrado_por TEXT REFERENCES pessoas(id),
 localizacao_status TEXT CHECK(localizacao_status IN ('DENTRO','FORA')),
 distancia_metros REAL,
 latitude REAL,
 longitude REAL,
 precisao REAL,
 status_validacao TEXT NOT NULL DEFAULT 'PENDENTE' CHECK(status_validacao IN ('PENDENTE','VALIDADO','REJEITADO')),
 validado_por TEXT REFERENCES pessoas(id),
 validado_em TEXT,
 observacao_validacao TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_presenca_aula ON presencas(pessoa_id,aula_id) WHERE aula_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_presenca_legado ON presencas(pessoa_id,data) WHERE aula_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_presenca_igreja_data ON presencas(igreja_id,data);
CREATE INDEX IF NOT EXISTS idx_presenca_aula ON presencas(aula_id,igreja_id);
CREATE INDEX IF NOT EXISTS idx_presenca_pessoa ON presencas(pessoa_id,data);
CREATE TABLE IF NOT EXISTS configuracoes_checkin (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL UNIQUE REFERENCES igrejas(id),
 nome TEXT NOT NULL,
 latitude REAL NOT NULL CHECK(latitude BETWEEN -90 AND 90),
 longitude REAL NOT NULL CHECK(longitude BETWEEN -180 AND 180),
 raio_metros INTEGER NOT NULL CHECK(raio_metros>0),
 ativo INTEGER NOT NULL DEFAULT 1 CHECK(ativo IN(0,1))
);

-- >>> 0009_notifications.sql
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

-- >>> 0010_push.sql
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

-- >>> 0011_contributions.sql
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

-- >>> 0012_contribution_operations.sql
-- Additive migration: preserve the original ledger and all church finances.
ALTER TABLE platform_contributions ADD COLUMN request_key TEXT;
ALTER TABLE platform_contributions ADD COLUMN creation_state TEXT NOT NULL DEFAULT 'NEW';
ALTER TABLE platform_contributions ADD COLUMN subscription_status TEXT;
ALTER TABLE platform_contributions ADD COLUMN last_reconciled_at TEXT;
CREATE UNIQUE INDEX idx_contribution_request ON platform_contributions(pessoa_id,request_key);
ALTER TABLE platform_contribution_payments ADD COLUMN provider_status TEXT;
ALTER TABLE platform_contribution_payments ADD COLUMN net_cents INTEGER;
ALTER TABLE platform_contribution_payments ADD COLUMN refunded_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE platform_contribution_payments ADD COLUMN due_date TEXT;
ALTER TABLE platform_contribution_payments ADD COLUMN invoice_url TEXT;
ALTER TABLE platform_contribution_payments ADD COLUMN boleto_url TEXT;
ALTER TABLE platform_contribution_payments ADD COLUMN observed_at INTEGER NOT NULL DEFAULT 0;
ALTER TABLE platform_contribution_events ADD COLUMN processed_at TEXT;
ALTER TABLE platform_contribution_events ADD COLUMN contribution_id TEXT;
CREATE TABLE platform_contribution_customers (
 pessoa_id TEXT PRIMARY KEY REFERENCES pessoas(id),
 provider_customer_id TEXT UNIQUE,
 creation_state TEXT NOT NULL DEFAULT 'NEW'
);
CREATE TABLE platform_finance_locks (id TEXT PRIMARY KEY, token TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX idx_contribution_reconcile ON platform_contributions(last_reconciled_at);
CREATE INDEX idx_contribution_paid ON platform_contribution_payments(paid_at,provider_status);

-- >>> 0015_avaliacoes.sql
-- EBD Manager: módulo de Avaliações (Missão 01; numerada 0015 porque 0014 está reservada para a integração ADVE).
-- Não destrutiva: somente CREATE ... IF NOT EXISTS. Nenhum dado é alterado ou removido.
-- Fonte única: worker/assessment-schema.mjs (o Worker aplica o mesmo esquema sob demanda).
CREATE TABLE IF NOT EXISTS avaliacoes (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 congregacao_id TEXT REFERENCES congregacoes(id),
 trimestre_id TEXT,
 aula_id TEXT REFERENCES aulas(id),
 titulo TEXT NOT NULL CHECK(length(titulo) BETWEEN 3 AND 200),
 descricao TEXT NOT NULL DEFAULT '' CHECK(length(descricao)<=5000),
 instrucoes TEXT NOT NULL DEFAULT '' CHECK(length(instrucoes)<=5000),
 status TEXT NOT NULL DEFAULT 'RASCUNHO' CHECK(status IN ('RASCUNHO','AGENDADA','LIBERADA','ENCERRADA','ARQUIVADA')),
 modo_liberacao TEXT NOT NULL DEFAULT 'MANUAL' CHECK(modo_liberacao IN ('MANUAL','AGENDADA')),
 libera_em TEXT,
 encerra_em TEXT,
 duracao_minutos INTEGER CHECK(duracao_minutos IS NULL OR duracao_minutos BETWEEN 1 AND 600),
 tentativas_max INTEGER NOT NULL DEFAULT 1 CHECK(tentativas_max BETWEEN 1 AND 10),
 pontuacao_maxima REAL NOT NULL DEFAULT 10 CHECK(pontuacao_maxima>0 AND pontuacao_maxima<=1000),
 nota_minima REAL NOT NULL DEFAULT 6 CHECK(nota_minima>=0),
 embaralhar_questoes INTEGER NOT NULL DEFAULT 0 CHECK(embaralhar_questoes IN (0,1)),
 embaralhar_alternativas INTEGER NOT NULL DEFAULT 0 CHECK(embaralhar_alternativas IN (0,1)),
 exibicao_resultado TEXT NOT NULL DEFAULT 'APOS_ENCERRAMENTO' CHECK(exibicao_resultado IN ('IMEDIATA','APOS_ENCERRAMENTO','MANUAL')),
 resultado_publicado_em TEXT,
 permite_biblia INTEGER NOT NULL DEFAULT 1 CHECK(permite_biblia IN (0,1)),
 liberada_em TEXT,
 encerrada_em TEXT,
 criado_por TEXT NOT NULL,
 atualizado_por TEXT NOT NULL,
 chave_idempotencia TEXT,
 operacao_id TEXT,
 versao INTEGER NOT NULL DEFAULT 1 CHECK(versao>=1),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(igreja_id,id),
 CHECK(nota_minima<=pontuacao_maxima),
 CHECK(encerra_em IS NULL OR libera_em IS NULL OR encerra_em>libera_em),
 CHECK(modo_liberacao='MANUAL' OR libera_em IS NOT NULL),
 FOREIGN KEY (igreja_id,criado_por) REFERENCES pessoas(igreja_id,id),
 FOREIGN KEY (igreja_id,atualizado_por) REFERENCES pessoas(igreja_id,id),
 FOREIGN KEY (igreja_id,trimestre_id) REFERENCES trimestres(igreja_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_avaliacoes_idempotencia ON avaliacoes(igreja_id,criado_por,chave_idempotencia) WHERE chave_idempotencia IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_avaliacoes_igreja_status ON avaliacoes(igreja_id,status,updated_at);
CREATE INDEX IF NOT EXISTS idx_avaliacoes_agenda ON avaliacoes(status,libera_em,encerra_em);
CREATE INDEX IF NOT EXISTS idx_avaliacoes_trimestre ON avaliacoes(igreja_id,trimestre_id);
CREATE TABLE IF NOT EXISTS avaliacao_classes (
 avaliacao_id TEXT NOT NULL,
 igreja_id TEXT NOT NULL,
 classe_id TEXT NOT NULL,
 created_at TEXT NOT NULL,
 PRIMARY KEY (avaliacao_id,classe_id),
 FOREIGN KEY (igreja_id,avaliacao_id) REFERENCES avaliacoes(igreja_id,id) ON DELETE CASCADE,
 FOREIGN KEY (igreja_id,classe_id) REFERENCES classes(igreja_id,id)
);
CREATE INDEX IF NOT EXISTS idx_avaliacao_classes_classe ON avaliacao_classes(igreja_id,classe_id);
CREATE TABLE IF NOT EXISTS avaliacao_documentos (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL,
 avaliacao_id TEXT,
 origem TEXT NOT NULL CHECK(origem IN ('PDF','DOCX','GOOGLE_DOCS')),
 r2_chave TEXT NOT NULL UNIQUE,
 nome_original TEXT NOT NULL CHECK(length(nome_original)<=255),
 tipo_mime TEXT NOT NULL,
 tamanho_bytes INTEGER NOT NULL CHECK(tamanho_bytes>0),
 sha256 TEXT NOT NULL,
 status_extracao TEXT NOT NULL DEFAULT 'PENDENTE' CHECK(status_extracao IN ('PENDENTE','CONCLUIDA','SEM_TEXTO','FALHOU')),
 texto_extraido TEXT,
 mensagem_extracao TEXT,
 enviado_por TEXT NOT NULL,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(igreja_id,id),
 FOREIGN KEY (igreja_id,avaliacao_id) REFERENCES avaliacoes(igreja_id,id),
 FOREIGN KEY (igreja_id,enviado_por) REFERENCES pessoas(igreja_id,id)
);
CREATE INDEX IF NOT EXISTS idx_avaliacao_documentos_avaliacao ON avaliacao_documentos(igreja_id,avaliacao_id);
CREATE TABLE IF NOT EXISTS avaliacao_questoes (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL,
 avaliacao_id TEXT,
 origem_questao_id TEXT,
 documento_id TEXT,
 tipo TEXT NOT NULL CHECK(tipo IN ('MULTIPLA_UMA','MULTIPLA_VARIAS','VERDADEIRO_FALSO','DISCURSIVA','LACUNAS')),
 enunciado TEXT NOT NULL CHECK(length(enunciado) BETWEEN 1 AND 10000),
 pontuacao REAL NOT NULL DEFAULT 1 CHECK(pontuacao>=0 AND pontuacao<=1000),
 referencia_biblica TEXT CHECK(referencia_biblica IS NULL OR length(referencia_biblica)<=200),
 explicacao TEXT CHECK(explicacao IS NULL OR length(explicacao)<=10000),
 resposta_esperada TEXT CHECK(resposta_esperada IS NULL OR length(resposta_esperada)<=10000),
 lacunas_json TEXT,
 ordem INTEGER NOT NULL DEFAULT 0,
 obrigatoria INTEGER NOT NULL DEFAULT 1 CHECK(obrigatoria IN (0,1)),
 no_banco INTEGER NOT NULL DEFAULT 1 CHECK(no_banco IN (0,1)),
 criado_por TEXT NOT NULL,
 versao INTEGER NOT NULL DEFAULT 1 CHECK(versao>=1),
 excluida_em TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(igreja_id,id),
 FOREIGN KEY (igreja_id,avaliacao_id) REFERENCES avaliacoes(igreja_id,id),
 FOREIGN KEY (igreja_id,documento_id) REFERENCES avaliacao_documentos(igreja_id,id),
 FOREIGN KEY (igreja_id,criado_por) REFERENCES pessoas(igreja_id,id)
);
CREATE INDEX IF NOT EXISTS idx_avaliacao_questoes_avaliacao ON avaliacao_questoes(igreja_id,avaliacao_id,ordem);
CREATE INDEX IF NOT EXISTS idx_avaliacao_questoes_banco ON avaliacao_questoes(igreja_id,no_banco,tipo);
CREATE TABLE IF NOT EXISTS avaliacao_alternativas (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL,
 questao_id TEXT NOT NULL,
 texto TEXT NOT NULL CHECK(length(texto) BETWEEN 1 AND 2000),
 correta INTEGER NOT NULL DEFAULT 0 CHECK(correta IN (0,1)),
 ordem INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL,
 FOREIGN KEY (igreja_id,questao_id) REFERENCES avaliacao_questoes(igreja_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_avaliacao_alternativas_questao ON avaliacao_alternativas(questao_id,ordem);
CREATE TABLE IF NOT EXISTS avaliacao_tentativas (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL,
 avaliacao_id TEXT NOT NULL,
 pessoa_id TEXT NOT NULL,
 numero INTEGER NOT NULL CHECK(numero>=1),
 status TEXT NOT NULL DEFAULT 'EM_ANDAMENTO' CHECK(status IN ('EM_ANDAMENTO','ENVIADA','EXPIRADA','PENDENTE_CORRECAO','CORRIGIDA','ANULADA')),
 iniciada_em TEXT NOT NULL,
 prazo_em TEXT,
 finalizada_em TEXT,
 finalizacao TEXT CHECK(finalizacao IS NULL OR finalizacao IN ('ALUNO','AUTOMATICA','RESPONSAVEL')),
 ordem_questoes_json TEXT NOT NULL DEFAULT '[]',
 pontuacao_obtida REAL,
 nota REAL,
 aprovado INTEGER CHECK(aprovado IS NULL OR aprovado IN (0,1)),
 versao INTEGER NOT NULL DEFAULT 1 CHECK(versao>=1),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(igreja_id,id),
 UNIQUE(avaliacao_id,pessoa_id,numero),
 CHECK(prazo_em IS NULL OR prazo_em>iniciada_em),
 FOREIGN KEY (igreja_id,avaliacao_id) REFERENCES avaliacoes(igreja_id,id),
 FOREIGN KEY (igreja_id,pessoa_id) REFERENCES pessoas(igreja_id,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_avaliacao_tentativa_aberta ON avaliacao_tentativas(avaliacao_id,pessoa_id) WHERE status='EM_ANDAMENTO';
CREATE INDEX IF NOT EXISTS idx_avaliacao_tentativas_prazo ON avaliacao_tentativas(status,prazo_em);
CREATE INDEX IF NOT EXISTS idx_avaliacao_tentativas_pessoa ON avaliacao_tentativas(igreja_id,pessoa_id,created_at);
CREATE TABLE IF NOT EXISTS avaliacao_respostas (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL,
 tentativa_id TEXT NOT NULL,
 questao_id TEXT NOT NULL,
 resposta_json TEXT NOT NULL DEFAULT 'null',
 marcada_revisao INTEGER NOT NULL DEFAULT 0 CHECK(marcada_revisao IN (0,1)),
 sequencia_cliente INTEGER NOT NULL DEFAULT 0,
 correta INTEGER CHECK(correta IS NULL OR correta IN (0,1)),
 pontuacao_automatica REAL,
 salva_em TEXT NOT NULL,
 UNIQUE(igreja_id,id),
 UNIQUE(tentativa_id,questao_id),
 FOREIGN KEY (igreja_id,tentativa_id) REFERENCES avaliacao_tentativas(igreja_id,id) ON DELETE CASCADE,
 FOREIGN KEY (igreja_id,questao_id) REFERENCES avaliacao_questoes(igreja_id,id)
);
CREATE TABLE IF NOT EXISTS avaliacao_correcoes (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL,
 resposta_id TEXT NOT NULL UNIQUE,
 corretor_id TEXT NOT NULL,
 pontuacao REAL NOT NULL CHECK(pontuacao>=0),
 comentario TEXT CHECK(comentario IS NULL OR length(comentario)<=5000),
 versao INTEGER NOT NULL DEFAULT 1 CHECK(versao>=1),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 FOREIGN KEY (igreja_id,resposta_id) REFERENCES avaliacao_respostas(igreja_id,id) ON DELETE CASCADE,
 FOREIGN KEY (igreja_id,corretor_id) REFERENCES pessoas(igreja_id,id)
);
CREATE TABLE IF NOT EXISTS avaliacao_resultados (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL,
 avaliacao_id TEXT NOT NULL,
 pessoa_id TEXT NOT NULL,
 tentativa_id TEXT NOT NULL,
 pontuacao REAL,
 nota REAL,
 aprovado INTEGER CHECK(aprovado IS NULL OR aprovado IN (0,1)),
 status TEXT NOT NULL DEFAULT 'PENDENTE' CHECK(status IN ('PENDENTE','PARCIAL','FINAL')),
 tempo_segundos INTEGER,
 publicado_em TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(avaliacao_id,pessoa_id),
 FOREIGN KEY (igreja_id,avaliacao_id) REFERENCES avaliacoes(igreja_id,id),
 FOREIGN KEY (igreja_id,pessoa_id) REFERENCES pessoas(igreja_id,id),
 FOREIGN KEY (igreja_id,tentativa_id) REFERENCES avaliacao_tentativas(igreja_id,id)
);
CREATE INDEX IF NOT EXISTS idx_avaliacao_resultados_ranking ON avaliacao_resultados(igreja_id,avaliacao_id,nota DESC);
CREATE TABLE IF NOT EXISTS avaliacao_eventos (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 avaliacao_id TEXT,
 pessoa_id TEXT,
 tipo TEXT NOT NULL,
 detalhes_json TEXT NOT NULL DEFAULT '{}',
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_avaliacao_eventos_avaliacao ON avaliacao_eventos(igreja_id,avaliacao_id,created_at);
CREATE TABLE IF NOT EXISTS avaliacao_notificacoes_enviadas (
 chave TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 avaliacao_id TEXT NOT NULL,
 tipo TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS avaliacao_configuracoes (
 igreja_id TEXT PRIMARY KEY NOT NULL REFERENCES igrejas(id),
 ranking_visivel_alunos TEXT NOT NULL DEFAULT 'OCULTO' CHECK(ranking_visivel_alunos IN ('OCULTO','POSICAO_PROPRIA','TOP_ANONIMO','COMPLETO')),
 atualizado_por TEXT,
 updated_at TEXT NOT NULL
);

-- >>> 0016_avaliacoes_questoes.sql
-- EBD Manager: Avaliações, Missão 02 (editor de questões e banco de questões).
-- Não destrutiva: somente ADD COLUMN com valor padrão e CREATE INDEX IF NOT EXISTS. Nenhum dado é alterado ou removido.
-- Fonte única: worker/assessment-schema.mjs (o Worker aplica as mesmas colunas sob demanda quando faltarem).
ALTER TABLE avaliacoes ADD COLUMN distribuicao_pontos TEXT NOT NULL DEFAULT 'AUTOMATICA' CHECK(distribuicao_pontos IN ('AUTOMATICA','MANUAL'));
ALTER TABLE avaliacao_questoes ADD COLUMN categoria TEXT CHECK(categoria IS NULL OR length(categoria)<=80);
ALTER TABLE avaliacao_questoes ADD COLUMN dificuldade TEXT CHECK(dificuldade IS NULL OR dificuldade IN ('FACIL','MEDIO','DIFICIL'));
ALTER TABLE avaliacao_questoes ADD COLUMN correcao_modo TEXT NOT NULL DEFAULT 'INTEGRAL' CHECK(correcao_modo IN ('INTEGRAL','PROPORCIONAL'));
ALTER TABLE avaliacao_questoes ADD COLUMN criterios_correcao TEXT CHECK(criterios_correcao IS NULL OR length(criterios_correcao)<=5000);
ALTER TABLE avaliacao_questoes ADD COLUMN trimestre_id TEXT;
ALTER TABLE avaliacao_questoes ADD COLUMN arquivada_em TEXT;
ALTER TABLE avaliacao_questoes ADD COLUMN atualizado_por TEXT;
ALTER TABLE avaliacao_questoes ADD COLUMN operacao_id TEXT;
CREATE INDEX IF NOT EXISTS idx_avaliacao_questoes_banco_lista ON avaliacao_questoes(igreja_id,no_banco,arquivada_em,updated_at);
CREATE INDEX IF NOT EXISTS idx_avaliacao_questoes_origem ON avaliacao_questoes(igreja_id,origem_questao_id);

-- >>> 0017_avaliacoes_importacoes.sql
-- EBD Manager: Avaliações, Missão 03 (importação de documentos).
-- Não destrutiva: somente CREATE TABLE/INDEX IF NOT EXISTS. Nenhum dado é alterado ou removido.
-- Fonte única: worker/assessment-schema.mjs (o Worker cria a mesma tabela sob demanda quando faltar).
CREATE TABLE IF NOT EXISTS avaliacao_importacoes (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 documento_id TEXT,
 origem TEXT NOT NULL CHECK(origem IN ('PDF','DOCX','GOOGLE_DOCS','TEXTO')),
 nome TEXT NOT NULL CHECK(length(nome) BETWEEN 1 AND 255),
 link_origem TEXT CHECK(link_origem IS NULL OR length(link_origem)<=500),
 texto_extraido TEXT CHECK(texto_extraido IS NULL OR length(texto_extraido)<=200000),
 rascunho_json TEXT CHECK(rascunho_json IS NULL OR length(rascunho_json)<=600000),
 status TEXT NOT NULL DEFAULT 'RASCUNHO' CHECK(status IN ('RASCUNHO','CONCLUIDA','CANCELADA')),
 questoes_identificadas INTEGER NOT NULL DEFAULT 0 CHECK(questoes_identificadas BETWEEN 0 AND 1000),
 questoes_importadas INTEGER NOT NULL DEFAULT 0 CHECK(questoes_importadas BETWEEN 0 AND 1000),
 destino_tipo TEXT CHECK(destino_tipo IS NULL OR destino_tipo IN ('NOVA_AVALIACAO','AVALIACAO','BANCO')),
 avaliacao_id TEXT,
 chave_idempotencia TEXT CHECK(chave_idempotencia IS NULL OR length(chave_idempotencia)<=100),
 operacao_id TEXT,
 criado_por TEXT NOT NULL,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 concluida_em TEXT,
 UNIQUE(igreja_id,id),
 UNIQUE(igreja_id,criado_por,chave_idempotencia),
 FOREIGN KEY (igreja_id,documento_id) REFERENCES avaliacao_documentos(igreja_id,id),
 FOREIGN KEY (igreja_id,avaliacao_id) REFERENCES avaliacoes(igreja_id,id),
 FOREIGN KEY (igreja_id,criado_por) REFERENCES pessoas(igreja_id,id)
);
CREATE INDEX IF NOT EXISTS idx_avaliacao_importacoes_lista ON avaliacao_importacoes(igreja_id,created_at);
CREATE INDEX IF NOT EXISTS idx_avaliacao_importacoes_autor ON avaliacao_importacoes(igreja_id,criado_por,created_at);
CREATE INDEX IF NOT EXISTS idx_avaliacao_documentos_sha ON avaliacao_documentos(igreja_id,sha256);

-- >>> 0018_avaliacoes_ciclo.sql
-- EBD Manager: Avaliações, Missão 04 (gerenciamento, liberação e agendamento).
-- Não destrutiva: somente ADD COLUMN com valor padrão, CREATE TABLE/INDEX/TRIGGER IF NOT EXISTS. Nenhum dado é alterado ou removido.
-- Fonte única: worker/assessment-schema.mjs (o Worker aplica as mesmas estruturas sob demanda quando faltarem).
ALTER TABLE avaliacoes ADD COLUMN publico_modo TEXT NOT NULL DEFAULT 'CLASSES' CHECK(publico_modo IN ('TODAS','CLASSES','ALUNOS'));
ALTER TABLE avaliacoes ADD COLUMN permite_voltar INTEGER NOT NULL DEFAULT 1 CHECK(permite_voltar IN (0,1));
ALTER TABLE avaliacoes ADD COLUMN permite_revisar INTEGER NOT NULL DEFAULT 1 CHECK(permite_revisar IN (0,1));
ALTER TABLE avaliacoes ADD COLUMN exigir_todas INTEGER NOT NULL DEFAULT 0 CHECK(exigir_todas IN (0,1));
ALTER TABLE avaliacoes ADD COLUMN exibir_nota INTEGER NOT NULL DEFAULT 1 CHECK(exibir_nota IN (0,1));
ALTER TABLE avaliacoes ADD COLUMN exibir_respostas INTEGER NOT NULL DEFAULT 0 CHECK(exibir_respostas IN (0,1));
ALTER TABLE avaliacoes ADD COLUMN exibir_comentarios INTEGER NOT NULL DEFAULT 1 CHECK(exibir_comentarios IN (0,1));
ALTER TABLE avaliacoes ADD COLUMN exibir_ranking INTEGER NOT NULL DEFAULT 0 CHECK(exibir_ranking IN (0,1));
ALTER TABLE avaliacoes ADD COLUMN publicada_em TEXT;
ALTER TABLE avaliacoes ADD COLUMN publicada_por TEXT;
ALTER TABLE avaliacoes ADD COLUMN cancelada_em TEXT;
ALTER TABLE avaliacoes ADD COLUMN cancelada_por TEXT;
ALTER TABLE avaliacoes ADD COLUMN motivo_cancelamento TEXT CHECK(motivo_cancelamento IS NULL OR length(motivo_cancelamento)<=500);
ALTER TABLE avaliacoes ADD COLUMN encerramento_modo TEXT CHECK(encerramento_modo IS NULL OR encerramento_modo IN ('AUTOMATICO','MANUAL'));
ALTER TABLE avaliacoes ADD COLUMN versao_publicada_id TEXT;
ALTER TABLE avaliacao_tentativas ADD COLUMN versao_publicada_id TEXT;
ALTER TABLE avaliacao_configuracoes ADD COLUMN fuso_horario TEXT NOT NULL DEFAULT 'America/Sao_Paulo' CHECK(length(fuso_horario) BETWEEN 3 AND 64);
CREATE TABLE IF NOT EXISTS avaliacao_versoes (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL,
 avaliacao_id TEXT NOT NULL,
 numero INTEGER NOT NULL CHECK(numero>=1),
 configuracao_json TEXT NOT NULL,
 questoes_json TEXT NOT NULL,
 total_questoes INTEGER NOT NULL CHECK(total_questoes>=1),
 pontuacao_total REAL NOT NULL,
 hash TEXT NOT NULL CHECK(length(hash)=64),
 publicada_por TEXT NOT NULL,
 created_at TEXT NOT NULL,
 UNIQUE(igreja_id,id),
 UNIQUE(avaliacao_id,numero),
 FOREIGN KEY (igreja_id,avaliacao_id) REFERENCES avaliacoes(igreja_id,id),
 FOREIGN KEY (igreja_id,publicada_por) REFERENCES pessoas(igreja_id,id)
);
CREATE INDEX IF NOT EXISTS idx_avaliacao_versoes_avaliacao ON avaliacao_versoes(igreja_id,avaliacao_id,numero);
CREATE TRIGGER IF NOT EXISTS trg_avaliacao_versoes_sem_update BEFORE UPDATE ON avaliacao_versoes BEGIN SELECT RAISE(ABORT,'avaliacao_versoes e imutavel'); END;
CREATE TRIGGER IF NOT EXISTS trg_avaliacao_versoes_sem_delete BEFORE DELETE ON avaliacao_versoes BEGIN SELECT RAISE(ABORT,'avaliacao_versoes e imutavel'); END;
CREATE TABLE IF NOT EXISTS avaliacao_participantes (
 avaliacao_id TEXT NOT NULL,
 igreja_id TEXT NOT NULL,
 pessoa_id TEXT NOT NULL,
 tipo TEXT NOT NULL CHECK(tipo IN ('INCLUIDO','EXCLUIDO')),
 created_at TEXT NOT NULL,
 PRIMARY KEY (avaliacao_id,pessoa_id),
 FOREIGN KEY (igreja_id,avaliacao_id) REFERENCES avaliacoes(igreja_id,id),
 FOREIGN KEY (igreja_id,pessoa_id) REFERENCES pessoas(igreja_id,id)
);
CREATE INDEX IF NOT EXISTS idx_avaliacao_participantes_pessoa ON avaliacao_participantes(igreja_id,pessoa_id);
CREATE INDEX IF NOT EXISTS idx_avaliacoes_publicacao ON avaliacoes(igreja_id,status,libera_em);

-- >>> 0019_avaliacoes_correcao.sql
-- EBD Manager: Avaliações, Missão 06 (motor de correção, notas e resultados).
-- Não destrutiva: somente ADD COLUMN (nulas ou com valor padrão) e CREATE TABLE/INDEX/TRIGGER IF NOT EXISTS. Nenhum dado é alterado ou removido.
-- Fonte única: worker/assessment-schema.mjs (o Worker aplica as mesmas estruturas sob demanda quando faltarem).
ALTER TABLE avaliacoes ADD COLUMN politica_nota TEXT NOT NULL DEFAULT 'MAIOR' CHECK(politica_nota IN ('MAIOR','ULTIMA','MEDIA'));
ALTER TABLE avaliacoes ADD COLUMN divulgacao_modo TEXT CHECK(divulgacao_modo IS NULL OR divulgacao_modo IN ('AUTOMATICA','MANUAL','AGENDADA'));
ALTER TABLE avaliacoes ADD COLUMN divulgacao_em TEXT;
ALTER TABLE avaliacoes ADD COLUMN resultado_publicado_por TEXT;
ALTER TABLE avaliacoes ADD COLUMN exibir_respostas_aluno INTEGER NOT NULL DEFAULT 1 CHECK(exibir_respostas_aluno IN (0,1));
ALTER TABLE avaliacoes ADD COLUMN exibir_explicacoes INTEGER NOT NULL DEFAULT 0 CHECK(exibir_explicacoes IN (0,1));
ALTER TABLE avaliacoes ADD COLUMN exibir_referencias INTEGER NOT NULL DEFAULT 1 CHECK(exibir_referencias IN (0,1));
ALTER TABLE avaliacoes ADD COLUMN exibir_situacao INTEGER NOT NULL DEFAULT 1 CHECK(exibir_situacao IN (0,1));
ALTER TABLE avaliacao_tentativas ADD COLUMN correcao_status TEXT CHECK(correcao_status IS NULL OR correcao_status IN ('PENDENTE','CONCLUIDA'));
ALTER TABLE avaliacao_tentativas ADD COLUMN corrigida_em TEXT;
ALTER TABLE avaliacao_tentativas ADD COLUMN pontuacao_maxima REAL;
ALTER TABLE avaliacao_tentativas ADD COLUMN percentual REAL;
ALTER TABLE avaliacao_tentativas ADD COLUMN acertos INTEGER;
ALTER TABLE avaliacao_tentativas ADD COLUMN erros INTEGER;
ALTER TABLE avaliacao_tentativas ADD COLUMN nao_respondidas INTEGER;
ALTER TABLE avaliacao_tentativas ADD COLUMN parciais INTEGER;
ALTER TABLE avaliacao_tentativas ADD COLUMN pendentes INTEGER;
ALTER TABLE avaliacao_tentativas ADD COLUMN anuladas INTEGER;
ALTER TABLE avaliacao_resultados ADD COLUMN pontuacao_maxima REAL;
ALTER TABLE avaliacao_resultados ADD COLUMN percentual REAL;
ALTER TABLE avaliacao_resultados ADD COLUMN politica_nota TEXT;
ALTER TABLE avaliacao_resultados ADD COLUMN tentativas INTEGER;
CREATE TABLE IF NOT EXISTS avaliacao_correcao_itens (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL,
 avaliacao_id TEXT NOT NULL,
 tentativa_id TEXT NOT NULL,
 pessoa_id TEXT NOT NULL,
 questao_id TEXT NOT NULL,
 numero INTEGER NOT NULL CHECK(numero>=1),
 tipo TEXT NOT NULL,
 maximo_cent INTEGER NOT NULL CHECK(maximo_cent>=0),
 pontuacao_cent INTEGER CHECK(pontuacao_cent IS NULL OR (pontuacao_cent>=0 AND pontuacao_cent<=maximo_cent)),
 automatica_cent INTEGER CHECK(automatica_cent IS NULL OR (automatica_cent>=0 AND automatica_cent<=maximo_cent)),
 situacao TEXT NOT NULL CHECK(situacao IN ('CORRETA','INCORRETA','PARCIAL','EM_BRANCO','PENDENTE','ANULADA')),
 origem TEXT NOT NULL CHECK(origem IN ('AUTOMATICA','MANUAL','ANULACAO')),
 considerada INTEGER NOT NULL DEFAULT 1 CHECK(considerada IN (0,1)),
 feedback TEXT CHECK(feedback IS NULL OR length(feedback)<=5000),
 corretor_id TEXT,
 corrigida_em TEXT,
 anulacao_id TEXT,
 versao INTEGER NOT NULL DEFAULT 1 CHECK(versao>=1),
 operacao_id TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(igreja_id,id),
 UNIQUE(tentativa_id,questao_id),
 CHECK(situacao='PENDENTE' OR pontuacao_cent IS NOT NULL),
 FOREIGN KEY (igreja_id,avaliacao_id) REFERENCES avaliacoes(igreja_id,id),
 FOREIGN KEY (igreja_id,tentativa_id) REFERENCES avaliacao_tentativas(igreja_id,id),
 FOREIGN KEY (igreja_id,pessoa_id) REFERENCES pessoas(igreja_id,id)
);
CREATE INDEX IF NOT EXISTS idx_avaliacao_correcao_itens_avaliacao ON avaliacao_correcao_itens(igreja_id,avaliacao_id,situacao);
CREATE INDEX IF NOT EXISTS idx_avaliacao_correcao_itens_questao ON avaliacao_correcao_itens(igreja_id,avaliacao_id,questao_id);
CREATE TABLE IF NOT EXISTS avaliacao_correcao_historico (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL,
 avaliacao_id TEXT NOT NULL,
 tentativa_id TEXT NOT NULL,
 questao_id TEXT NOT NULL,
 tipo TEXT NOT NULL CHECK(tipo IN ('AUTOMATICA','MANUAL','REVISAO','FEEDBACK','ANULACAO')),
 pontuacao_anterior_cent INTEGER,
 pontuacao_nova_cent INTEGER,
 situacao_anterior TEXT,
 situacao_nova TEXT,
 feedback_anterior TEXT,
 feedback_novo TEXT,
 justificativa TEXT CHECK(justificativa IS NULL OR length(justificativa)<=1000),
 autor_id TEXT,
 created_at TEXT NOT NULL,
 FOREIGN KEY (igreja_id,tentativa_id) REFERENCES avaliacao_tentativas(igreja_id,id)
);
CREATE INDEX IF NOT EXISTS idx_avaliacao_correcao_historico_tentativa ON avaliacao_correcao_historico(igreja_id,tentativa_id,created_at);
CREATE TRIGGER IF NOT EXISTS trg_avaliacao_correcao_historico_sem_update BEFORE UPDATE ON avaliacao_correcao_historico BEGIN SELECT RAISE(ABORT,'historico de correcao e imutavel'); END;
CREATE TRIGGER IF NOT EXISTS trg_avaliacao_correcao_historico_sem_delete BEFORE DELETE ON avaliacao_correcao_historico BEGIN SELECT RAISE(ABORT,'historico de correcao e imutavel'); END;
CREATE TABLE IF NOT EXISTS avaliacao_anulacoes (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL,
 avaliacao_id TEXT NOT NULL,
 versao_publicada_id TEXT NOT NULL,
 questao_id TEXT NOT NULL,
 politica TEXT NOT NULL CHECK(politica IN ('PONTUACAO_INTEGRAL','DESCONSIDERAR')),
 justificativa TEXT NOT NULL CHECK(length(justificativa) BETWEEN 10 AND 1000),
 resumo_json TEXT NOT NULL DEFAULT '{}',
 autor_id TEXT NOT NULL,
 created_at TEXT NOT NULL,
 UNIQUE(igreja_id,id),
 UNIQUE(avaliacao_id,versao_publicada_id,questao_id),
 FOREIGN KEY (igreja_id,avaliacao_id) REFERENCES avaliacoes(igreja_id,id),
 FOREIGN KEY (igreja_id,autor_id) REFERENCES pessoas(igreja_id,id)
);
CREATE TRIGGER IF NOT EXISTS trg_avaliacao_anulacoes_sem_update BEFORE UPDATE ON avaliacao_anulacoes BEGIN SELECT RAISE(ABORT,'anulacao e imutavel'); END;
CREATE TRIGGER IF NOT EXISTS trg_avaliacao_anulacoes_sem_delete BEFORE DELETE ON avaliacao_anulacoes BEGIN SELECT RAISE(ABORT,'anulacao e imutavel'); END;
CREATE TRIGGER IF NOT EXISTS trg_avaliacao_respostas_entregues_sem_insert BEFORE INSERT ON avaliacao_respostas WHEN EXISTS (SELECT 1 FROM avaliacao_tentativas t WHERE t.id=NEW.tentativa_id AND t.status<>'EM_ANDAMENTO') BEGIN SELECT RAISE(ABORT,'resposta entregue e imutavel'); END;
CREATE TRIGGER IF NOT EXISTS trg_avaliacao_respostas_entregues_sem_update BEFORE UPDATE ON avaliacao_respostas WHEN EXISTS (SELECT 1 FROM avaliacao_tentativas t WHERE t.id=OLD.tentativa_id AND t.status<>'EM_ANDAMENTO') BEGIN SELECT RAISE(ABORT,'resposta entregue e imutavel'); END;
CREATE TRIGGER IF NOT EXISTS trg_avaliacao_respostas_entregues_sem_delete BEFORE DELETE ON avaliacao_respostas WHEN EXISTS (SELECT 1 FROM avaliacao_tentativas t WHERE t.id=OLD.tentativa_id AND t.status<>'EM_ANDAMENTO') BEGIN SELECT RAISE(ABORT,'resposta entregue e imutavel'); END;
CREATE INDEX IF NOT EXISTS idx_avaliacao_tentativas_correcao ON avaliacao_tentativas(igreja_id,status,correcao_status);

-- >>> 0020_avaliacoes_analises.sql
-- EBD Manager: Avaliações, Missão 07 (inteligência pedagógica, ranking e relatórios).
-- Não destrutiva: somente ADD COLUMN com valor padrão e CREATE INDEX IF NOT EXISTS. Nenhum dado é alterado ou removido.
-- Fonte única: worker/assessment-schema.mjs (o Worker aplica as mesmas estruturas sob demanda quando faltarem).
ALTER TABLE avaliacao_configuracoes ADD COLUMN ranking_habilitado INTEGER NOT NULL DEFAULT 1 CHECK(ranking_habilitado IN (0,1));
ALTER TABLE avaliacao_configuracoes ADD COLUMN ranking_posicoes INTEGER NOT NULL DEFAULT 10 CHECK(ranking_posicoes BETWEEN 3 AND 100);
CREATE INDEX IF NOT EXISTS idx_avaliacao_resultados_status ON avaliacao_resultados(igreja_id,status,avaliacao_id);
CREATE INDEX IF NOT EXISTS idx_avaliacao_resultados_pessoa ON avaliacao_resultados(igreja_id,pessoa_id,status);
CREATE INDEX IF NOT EXISTS idx_avaliacao_tentativas_avaliacao ON avaliacao_tentativas(igreja_id,avaliacao_id,status,pessoa_id);
CREATE INDEX IF NOT EXISTS idx_avaliacao_correcao_itens_tentativa ON avaliacao_correcao_itens(igreja_id,tentativa_id);

-- >>> 0021_avaliacoes_notificacoes.sql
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

CREATE TABLE IF NOT EXISTS d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);
INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0001_core.sql');
INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0002_join_rate_limit.sql');
INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0003_access_approvals.sql');
INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0004_lessons.sql');
INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0005_presentations.sql');
INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0006_bible_cache.sql');
INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0007_bible_metrics.sql');
INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0008_attendance.sql');
INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0009_notifications.sql');
INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0010_push.sql');
INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0011_contributions.sql');
INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0012_contribution_operations.sql');
INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0015_avaliacoes.sql');
INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0016_avaliacoes_questoes.sql');
INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0017_avaliacoes_importacoes.sql');
INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0018_avaliacoes_ciclo.sql');
INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0019_avaliacoes_correcao.sql');
INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0020_avaliacoes_analises.sql');
INSERT OR IGNORE INTO d1_migrations(name) VALUES ('0021_avaliacoes_notificacoes.sql');
