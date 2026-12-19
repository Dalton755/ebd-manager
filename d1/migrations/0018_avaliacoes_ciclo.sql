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
