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
