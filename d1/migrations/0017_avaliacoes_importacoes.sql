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
