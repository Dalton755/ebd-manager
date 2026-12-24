-- EBD Manager: Avaliações, Missão 07 (inteligência pedagógica, ranking e relatórios).
-- Não destrutiva: somente ADD COLUMN com valor padrão e CREATE INDEX IF NOT EXISTS. Nenhum dado é alterado ou removido.
-- Fonte única: worker/assessment-schema.mjs (o Worker aplica as mesmas estruturas sob demanda quando faltarem).
ALTER TABLE avaliacao_configuracoes ADD COLUMN ranking_habilitado INTEGER NOT NULL DEFAULT 1 CHECK(ranking_habilitado IN (0,1));
ALTER TABLE avaliacao_configuracoes ADD COLUMN ranking_posicoes INTEGER NOT NULL DEFAULT 10 CHECK(ranking_posicoes BETWEEN 3 AND 100);
CREATE INDEX IF NOT EXISTS idx_avaliacao_resultados_status ON avaliacao_resultados(igreja_id,status,avaliacao_id);
CREATE INDEX IF NOT EXISTS idx_avaliacao_resultados_pessoa ON avaliacao_resultados(igreja_id,pessoa_id,status);
CREATE INDEX IF NOT EXISTS idx_avaliacao_tentativas_avaliacao ON avaliacao_tentativas(igreja_id,avaliacao_id,status,pessoa_id);
CREATE INDEX IF NOT EXISTS idx_avaliacao_correcao_itens_tentativa ON avaliacao_correcao_itens(igreja_id,tentativa_id);
