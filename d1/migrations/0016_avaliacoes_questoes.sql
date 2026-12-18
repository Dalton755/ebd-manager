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
