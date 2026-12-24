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
