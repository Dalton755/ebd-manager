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
