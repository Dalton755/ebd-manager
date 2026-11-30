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
