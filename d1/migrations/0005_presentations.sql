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
