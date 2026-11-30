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
