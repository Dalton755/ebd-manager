// Esquema do módulo de Avaliações (Cloudflare D1).
// Idempotente e não destrutivo: apenas CREATE ... IF NOT EXISTS.
// A mesma definição está versionada em d1/migrations/0015_avaliacoes.sql
// (tests/assessment-schema.test.mjs garante que ambas permaneçam idênticas).
// O Worker aplica estas instruções sob demanda porque a publicação via
// Workers Builds não executa `wrangler d1 migrations apply`.

export const ASSESSMENT_TABLES = [
 "avaliacoes","avaliacao_classes","avaliacao_documentos","avaliacao_questoes",
 "avaliacao_alternativas","avaliacao_tentativas","avaliacao_respostas",
 "avaliacao_correcoes","avaliacao_resultados","avaliacao_eventos",
 "avaliacao_notificacoes_enviadas","avaliacao_configuracoes"
];

export const ASSESSMENT_SCHEMA = [
`CREATE TABLE IF NOT EXISTS avaliacoes (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 congregacao_id TEXT REFERENCES congregacoes(id),
 trimestre_id TEXT,
 aula_id TEXT REFERENCES aulas(id),
 titulo TEXT NOT NULL CHECK(length(titulo) BETWEEN 3 AND 200),
 descricao TEXT NOT NULL DEFAULT '' CHECK(length(descricao)<=5000),
 instrucoes TEXT NOT NULL DEFAULT '' CHECK(length(instrucoes)<=5000),
 status TEXT NOT NULL DEFAULT 'RASCUNHO' CHECK(status IN ('RASCUNHO','AGENDADA','LIBERADA','ENCERRADA','ARQUIVADA')),
 modo_liberacao TEXT NOT NULL DEFAULT 'MANUAL' CHECK(modo_liberacao IN ('MANUAL','AGENDADA')),
 libera_em TEXT,
 encerra_em TEXT,
 duracao_minutos INTEGER CHECK(duracao_minutos IS NULL OR duracao_minutos BETWEEN 1 AND 600),
 tentativas_max INTEGER NOT NULL DEFAULT 1 CHECK(tentativas_max BETWEEN 1 AND 10),
 pontuacao_maxima REAL NOT NULL DEFAULT 10 CHECK(pontuacao_maxima>0 AND pontuacao_maxima<=1000),
 nota_minima REAL NOT NULL DEFAULT 6 CHECK(nota_minima>=0),
 embaralhar_questoes INTEGER NOT NULL DEFAULT 0 CHECK(embaralhar_questoes IN (0,1)),
 embaralhar_alternativas INTEGER NOT NULL DEFAULT 0 CHECK(embaralhar_alternativas IN (0,1)),
 exibicao_resultado TEXT NOT NULL DEFAULT 'APOS_ENCERRAMENTO' CHECK(exibicao_resultado IN ('IMEDIATA','APOS_ENCERRAMENTO','MANUAL')),
 resultado_publicado_em TEXT,
 permite_biblia INTEGER NOT NULL DEFAULT 1 CHECK(permite_biblia IN (0,1)),
 liberada_em TEXT,
 encerrada_em TEXT,
 criado_por TEXT NOT NULL,
 atualizado_por TEXT NOT NULL,
 chave_idempotencia TEXT,
 operacao_id TEXT,
 versao INTEGER NOT NULL DEFAULT 1 CHECK(versao>=1),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(igreja_id,id),
 CHECK(nota_minima<=pontuacao_maxima),
 CHECK(encerra_em IS NULL OR libera_em IS NULL OR encerra_em>libera_em),
 CHECK(modo_liberacao='MANUAL' OR libera_em IS NOT NULL),
 FOREIGN KEY (igreja_id,criado_por) REFERENCES pessoas(igreja_id,id),
 FOREIGN KEY (igreja_id,atualizado_por) REFERENCES pessoas(igreja_id,id),
 FOREIGN KEY (igreja_id,trimestre_id) REFERENCES trimestres(igreja_id,id)
)`,
`CREATE UNIQUE INDEX IF NOT EXISTS idx_avaliacoes_idempotencia ON avaliacoes(igreja_id,criado_por,chave_idempotencia) WHERE chave_idempotencia IS NOT NULL`,
`CREATE INDEX IF NOT EXISTS idx_avaliacoes_igreja_status ON avaliacoes(igreja_id,status,updated_at)`,
`CREATE INDEX IF NOT EXISTS idx_avaliacoes_agenda ON avaliacoes(status,libera_em,encerra_em)`,
`CREATE INDEX IF NOT EXISTS idx_avaliacoes_trimestre ON avaliacoes(igreja_id,trimestre_id)`,
`CREATE TABLE IF NOT EXISTS avaliacao_classes (
 avaliacao_id TEXT NOT NULL,
 igreja_id TEXT NOT NULL,
 classe_id TEXT NOT NULL,
 created_at TEXT NOT NULL,
 PRIMARY KEY (avaliacao_id,classe_id),
 FOREIGN KEY (igreja_id,avaliacao_id) REFERENCES avaliacoes(igreja_id,id) ON DELETE CASCADE,
 FOREIGN KEY (igreja_id,classe_id) REFERENCES classes(igreja_id,id)
)`,
`CREATE INDEX IF NOT EXISTS idx_avaliacao_classes_classe ON avaliacao_classes(igreja_id,classe_id)`,
`CREATE TABLE IF NOT EXISTS avaliacao_documentos (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL,
 avaliacao_id TEXT,
 origem TEXT NOT NULL CHECK(origem IN ('PDF','DOCX','GOOGLE_DOCS')),
 r2_chave TEXT NOT NULL UNIQUE,
 nome_original TEXT NOT NULL CHECK(length(nome_original)<=255),
 tipo_mime TEXT NOT NULL,
 tamanho_bytes INTEGER NOT NULL CHECK(tamanho_bytes>0),
 sha256 TEXT NOT NULL,
 status_extracao TEXT NOT NULL DEFAULT 'PENDENTE' CHECK(status_extracao IN ('PENDENTE','CONCLUIDA','SEM_TEXTO','FALHOU')),
 texto_extraido TEXT,
 mensagem_extracao TEXT,
 enviado_por TEXT NOT NULL,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(igreja_id,id),
 FOREIGN KEY (igreja_id,avaliacao_id) REFERENCES avaliacoes(igreja_id,id),
 FOREIGN KEY (igreja_id,enviado_por) REFERENCES pessoas(igreja_id,id)
)`,
`CREATE INDEX IF NOT EXISTS idx_avaliacao_documentos_avaliacao ON avaliacao_documentos(igreja_id,avaliacao_id)`,
`CREATE TABLE IF NOT EXISTS avaliacao_questoes (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL,
 avaliacao_id TEXT,
 origem_questao_id TEXT,
 documento_id TEXT,
 tipo TEXT NOT NULL CHECK(tipo IN ('MULTIPLA_UMA','MULTIPLA_VARIAS','VERDADEIRO_FALSO','DISCURSIVA','LACUNAS')),
 enunciado TEXT NOT NULL CHECK(length(enunciado) BETWEEN 1 AND 10000),
 pontuacao REAL NOT NULL DEFAULT 1 CHECK(pontuacao>=0 AND pontuacao<=1000),
 referencia_biblica TEXT CHECK(referencia_biblica IS NULL OR length(referencia_biblica)<=200),
 explicacao TEXT CHECK(explicacao IS NULL OR length(explicacao)<=10000),
 resposta_esperada TEXT CHECK(resposta_esperada IS NULL OR length(resposta_esperada)<=10000),
 lacunas_json TEXT,
 ordem INTEGER NOT NULL DEFAULT 0,
 obrigatoria INTEGER NOT NULL DEFAULT 1 CHECK(obrigatoria IN (0,1)),
 no_banco INTEGER NOT NULL DEFAULT 1 CHECK(no_banco IN (0,1)),
 criado_por TEXT NOT NULL,
 versao INTEGER NOT NULL DEFAULT 1 CHECK(versao>=1),
 excluida_em TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(igreja_id,id),
 FOREIGN KEY (igreja_id,avaliacao_id) REFERENCES avaliacoes(igreja_id,id),
 FOREIGN KEY (igreja_id,documento_id) REFERENCES avaliacao_documentos(igreja_id,id),
 FOREIGN KEY (igreja_id,criado_por) REFERENCES pessoas(igreja_id,id)
)`,
`CREATE INDEX IF NOT EXISTS idx_avaliacao_questoes_avaliacao ON avaliacao_questoes(igreja_id,avaliacao_id,ordem)`,
`CREATE INDEX IF NOT EXISTS idx_avaliacao_questoes_banco ON avaliacao_questoes(igreja_id,no_banco,tipo)`,
`CREATE TABLE IF NOT EXISTS avaliacao_alternativas (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL,
 questao_id TEXT NOT NULL,
 texto TEXT NOT NULL CHECK(length(texto) BETWEEN 1 AND 2000),
 correta INTEGER NOT NULL DEFAULT 0 CHECK(correta IN (0,1)),
 ordem INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL,
 FOREIGN KEY (igreja_id,questao_id) REFERENCES avaliacao_questoes(igreja_id,id) ON DELETE CASCADE
)`,
`CREATE INDEX IF NOT EXISTS idx_avaliacao_alternativas_questao ON avaliacao_alternativas(questao_id,ordem)`,
`CREATE TABLE IF NOT EXISTS avaliacao_tentativas (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL,
 avaliacao_id TEXT NOT NULL,
 pessoa_id TEXT NOT NULL,
 numero INTEGER NOT NULL CHECK(numero>=1),
 status TEXT NOT NULL DEFAULT 'EM_ANDAMENTO' CHECK(status IN ('EM_ANDAMENTO','ENVIADA','EXPIRADA','PENDENTE_CORRECAO','CORRIGIDA','ANULADA')),
 iniciada_em TEXT NOT NULL,
 prazo_em TEXT,
 finalizada_em TEXT,
 finalizacao TEXT CHECK(finalizacao IS NULL OR finalizacao IN ('ALUNO','AUTOMATICA','RESPONSAVEL')),
 ordem_questoes_json TEXT NOT NULL DEFAULT '[]',
 pontuacao_obtida REAL,
 nota REAL,
 aprovado INTEGER CHECK(aprovado IS NULL OR aprovado IN (0,1)),
 versao INTEGER NOT NULL DEFAULT 1 CHECK(versao>=1),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(igreja_id,id),
 UNIQUE(avaliacao_id,pessoa_id,numero),
 CHECK(prazo_em IS NULL OR prazo_em>iniciada_em),
 FOREIGN KEY (igreja_id,avaliacao_id) REFERENCES avaliacoes(igreja_id,id),
 FOREIGN KEY (igreja_id,pessoa_id) REFERENCES pessoas(igreja_id,id)
)`,
`CREATE UNIQUE INDEX IF NOT EXISTS idx_avaliacao_tentativa_aberta ON avaliacao_tentativas(avaliacao_id,pessoa_id) WHERE status='EM_ANDAMENTO'`,
`CREATE INDEX IF NOT EXISTS idx_avaliacao_tentativas_prazo ON avaliacao_tentativas(status,prazo_em)`,
`CREATE INDEX IF NOT EXISTS idx_avaliacao_tentativas_pessoa ON avaliacao_tentativas(igreja_id,pessoa_id,created_at)`,
`CREATE TABLE IF NOT EXISTS avaliacao_respostas (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL,
 tentativa_id TEXT NOT NULL,
 questao_id TEXT NOT NULL,
 resposta_json TEXT NOT NULL DEFAULT 'null',
 marcada_revisao INTEGER NOT NULL DEFAULT 0 CHECK(marcada_revisao IN (0,1)),
 sequencia_cliente INTEGER NOT NULL DEFAULT 0,
 correta INTEGER CHECK(correta IS NULL OR correta IN (0,1)),
 pontuacao_automatica REAL,
 salva_em TEXT NOT NULL,
 UNIQUE(igreja_id,id),
 UNIQUE(tentativa_id,questao_id),
 FOREIGN KEY (igreja_id,tentativa_id) REFERENCES avaliacao_tentativas(igreja_id,id) ON DELETE CASCADE,
 FOREIGN KEY (igreja_id,questao_id) REFERENCES avaliacao_questoes(igreja_id,id)
)`,
`CREATE TABLE IF NOT EXISTS avaliacao_correcoes (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL,
 resposta_id TEXT NOT NULL UNIQUE,
 corretor_id TEXT NOT NULL,
 pontuacao REAL NOT NULL CHECK(pontuacao>=0),
 comentario TEXT CHECK(comentario IS NULL OR length(comentario)<=5000),
 versao INTEGER NOT NULL DEFAULT 1 CHECK(versao>=1),
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 FOREIGN KEY (igreja_id,resposta_id) REFERENCES avaliacao_respostas(igreja_id,id) ON DELETE CASCADE,
 FOREIGN KEY (igreja_id,corretor_id) REFERENCES pessoas(igreja_id,id)
)`,
`CREATE TABLE IF NOT EXISTS avaliacao_resultados (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL,
 avaliacao_id TEXT NOT NULL,
 pessoa_id TEXT NOT NULL,
 tentativa_id TEXT NOT NULL,
 pontuacao REAL,
 nota REAL,
 aprovado INTEGER CHECK(aprovado IS NULL OR aprovado IN (0,1)),
 status TEXT NOT NULL DEFAULT 'PENDENTE' CHECK(status IN ('PENDENTE','PARCIAL','FINAL')),
 tempo_segundos INTEGER,
 publicado_em TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 UNIQUE(avaliacao_id,pessoa_id),
 FOREIGN KEY (igreja_id,avaliacao_id) REFERENCES avaliacoes(igreja_id,id),
 FOREIGN KEY (igreja_id,pessoa_id) REFERENCES pessoas(igreja_id,id),
 FOREIGN KEY (igreja_id,tentativa_id) REFERENCES avaliacao_tentativas(igreja_id,id)
)`,
`CREATE INDEX IF NOT EXISTS idx_avaliacao_resultados_ranking ON avaliacao_resultados(igreja_id,avaliacao_id,nota DESC)`,
`CREATE TABLE IF NOT EXISTS avaliacao_eventos (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 avaliacao_id TEXT,
 pessoa_id TEXT,
 tipo TEXT NOT NULL,
 detalhes_json TEXT NOT NULL DEFAULT '{}',
 created_at TEXT NOT NULL
)`,
`CREATE INDEX IF NOT EXISTS idx_avaliacao_eventos_avaliacao ON avaliacao_eventos(igreja_id,avaliacao_id,created_at)`,
`CREATE TABLE IF NOT EXISTS avaliacao_notificacoes_enviadas (
 chave TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 avaliacao_id TEXT NOT NULL,
 tipo TEXT NOT NULL,
 created_at TEXT NOT NULL
)`,
`CREATE TABLE IF NOT EXISTS avaliacao_configuracoes (
 igreja_id TEXT PRIMARY KEY NOT NULL REFERENCES igrejas(id),
 ranking_visivel_alunos TEXT NOT NULL DEFAULT 'OCULTO' CHECK(ranking_visivel_alunos IN ('OCULTO','POSICAO_PROPRIA','TOP_ANONIMO','COMPLETO')),
 atualizado_por TEXT,
 updated_at TEXT NOT NULL
)`
];

// Missão 02: colunas novas em tabelas já aprovadas (somente ADD COLUMN, nada é removido).
// Versionadas em d1/migrations/0016_avaliacoes_questoes.sql.
export const ASSESSMENT_COLUMNS_M02 = [
 ["avaliacoes", "distribuicao_pontos", "TEXT NOT NULL DEFAULT 'AUTOMATICA' CHECK(distribuicao_pontos IN ('AUTOMATICA','MANUAL'))"],
 ["avaliacao_questoes", "categoria", "TEXT CHECK(categoria IS NULL OR length(categoria)<=80)"],
 ["avaliacao_questoes", "dificuldade", "TEXT CHECK(dificuldade IS NULL OR dificuldade IN ('FACIL','MEDIO','DIFICIL'))"],
 ["avaliacao_questoes", "correcao_modo", "TEXT NOT NULL DEFAULT 'INTEGRAL' CHECK(correcao_modo IN ('INTEGRAL','PROPORCIONAL'))"],
 ["avaliacao_questoes", "criterios_correcao", "TEXT CHECK(criterios_correcao IS NULL OR length(criterios_correcao)<=5000)"],
 ["avaliacao_questoes", "trimestre_id", "TEXT"],
 ["avaliacao_questoes", "arquivada_em", "TEXT"],
 ["avaliacao_questoes", "atualizado_por", "TEXT"],
 ["avaliacao_questoes", "operacao_id", "TEXT"]
];

// Missão 04: público, regras, divulgação e ciclo de vida (somente ADD COLUMN; versionadas em 0018_avaliacoes_ciclo.sql).
export const ASSESSMENT_COLUMNS_M04 = [
 ["avaliacoes", "publico_modo", "TEXT NOT NULL DEFAULT 'CLASSES' CHECK(publico_modo IN ('TODAS','CLASSES','ALUNOS'))"],
 ["avaliacoes", "permite_voltar", "INTEGER NOT NULL DEFAULT 1 CHECK(permite_voltar IN (0,1))"],
 ["avaliacoes", "permite_revisar", "INTEGER NOT NULL DEFAULT 1 CHECK(permite_revisar IN (0,1))"],
 ["avaliacoes", "exigir_todas", "INTEGER NOT NULL DEFAULT 0 CHECK(exigir_todas IN (0,1))"],
 ["avaliacoes", "exibir_nota", "INTEGER NOT NULL DEFAULT 1 CHECK(exibir_nota IN (0,1))"],
 ["avaliacoes", "exibir_respostas", "INTEGER NOT NULL DEFAULT 0 CHECK(exibir_respostas IN (0,1))"],
 ["avaliacoes", "exibir_comentarios", "INTEGER NOT NULL DEFAULT 1 CHECK(exibir_comentarios IN (0,1))"],
 ["avaliacoes", "exibir_ranking", "INTEGER NOT NULL DEFAULT 0 CHECK(exibir_ranking IN (0,1))"],
 ["avaliacoes", "publicada_em", "TEXT"],
 ["avaliacoes", "publicada_por", "TEXT"],
 ["avaliacoes", "cancelada_em", "TEXT"],
 ["avaliacoes", "cancelada_por", "TEXT"],
 ["avaliacoes", "motivo_cancelamento", "TEXT CHECK(motivo_cancelamento IS NULL OR length(motivo_cancelamento)<=500)"],
 ["avaliacoes", "encerramento_modo", "TEXT CHECK(encerramento_modo IS NULL OR encerramento_modo IN ('AUTOMATICO','MANUAL'))"],
 ["avaliacoes", "versao_publicada_id", "TEXT"],
 ["avaliacao_tentativas", "versao_publicada_id", "TEXT"],
 ["avaliacao_configuracoes", "fuso_horario", "TEXT NOT NULL DEFAULT 'America/Sao_Paulo' CHECK(length(fuso_horario) BETWEEN 3 AND 64)"]
];

// Missão 06: motor de correção, notas, divulgação e totais por tentativa e por aluno.
export const ASSESSMENT_COLUMNS_M06 = [
 ["avaliacoes", "politica_nota", "TEXT NOT NULL DEFAULT 'MAIOR' CHECK(politica_nota IN ('MAIOR','ULTIMA','MEDIA'))"],
 ["avaliacoes", "divulgacao_modo", "TEXT CHECK(divulgacao_modo IS NULL OR divulgacao_modo IN ('AUTOMATICA','MANUAL','AGENDADA'))"],
 ["avaliacoes", "divulgacao_em", "TEXT"],
 ["avaliacoes", "resultado_publicado_por", "TEXT"],
 ["avaliacoes", "exibir_respostas_aluno", "INTEGER NOT NULL DEFAULT 1 CHECK(exibir_respostas_aluno IN (0,1))"],
 ["avaliacoes", "exibir_explicacoes", "INTEGER NOT NULL DEFAULT 0 CHECK(exibir_explicacoes IN (0,1))"],
 ["avaliacoes", "exibir_referencias", "INTEGER NOT NULL DEFAULT 1 CHECK(exibir_referencias IN (0,1))"],
 ["avaliacoes", "exibir_situacao", "INTEGER NOT NULL DEFAULT 1 CHECK(exibir_situacao IN (0,1))"],
 ["avaliacao_tentativas", "correcao_status", "TEXT CHECK(correcao_status IS NULL OR correcao_status IN ('PENDENTE','CONCLUIDA'))"],
 ["avaliacao_tentativas", "corrigida_em", "TEXT"],
 ["avaliacao_tentativas", "pontuacao_maxima", "REAL"],
 ["avaliacao_tentativas", "percentual", "REAL"],
 ["avaliacao_tentativas", "acertos", "INTEGER"],
 ["avaliacao_tentativas", "erros", "INTEGER"],
 ["avaliacao_tentativas", "nao_respondidas", "INTEGER"],
 ["avaliacao_tentativas", "parciais", "INTEGER"],
 ["avaliacao_tentativas", "pendentes", "INTEGER"],
 ["avaliacao_tentativas", "anuladas", "INTEGER"],
 ["avaliacao_resultados", "pontuacao_maxima", "REAL"],
 ["avaliacao_resultados", "percentual", "REAL"],
 ["avaliacao_resultados", "politica_nota", "TEXT"],
 ["avaliacao_resultados", "tentativas", "INTEGER"]
];

// Missão 07: configuração do ranking (a visibilidade para alunos reaproveita ranking_visivel_alunos).
export const ASSESSMENT_COLUMNS_M07 = [
 ["avaliacao_configuracoes", "ranking_habilitado", "INTEGER NOT NULL DEFAULT 1 CHECK(ranking_habilitado IN (0,1))"],
 ["avaliacao_configuracoes", "ranking_posicoes", "INTEGER NOT NULL DEFAULT 10 CHECK(ranking_posicoes BETWEEN 3 AND 100)"]
];

// Missão 08: lembretes por igreja, ranking (desempate por tempo opcional), exportação por professores
// e a classe em que o aluno realizou cada tentativa (histórico preservado após transferências).
export const ASSESSMENT_COLUMNS_M08 = [
 ["avaliacao_configuracoes", "lembrete_24h", "INTEGER NOT NULL DEFAULT 1 CHECK(lembrete_24h IN (0,1))"],
 ["avaliacao_configuracoes", "lembrete_2h", "INTEGER NOT NULL DEFAULT 1 CHECK(lembrete_2h IN (0,1))"],
 ["avaliacao_configuracoes", "lembrete_30min", "INTEGER NOT NULL DEFAULT 1 CHECK(lembrete_30min IN (0,1))"],
 ["avaliacao_configuracoes", "ranking_desempate_tempo", "INTEGER NOT NULL DEFAULT 0 CHECK(ranking_desempate_tempo IN (0,1))"],
 ["avaliacao_configuracoes", "exportacao_professores", "INTEGER NOT NULL DEFAULT 0 CHECK(exportacao_professores IN (0,1))"],
 ["avaliacao_tentativas", "classe_id", "TEXT"],
 ["avaliacao_tentativas", "classe_origem", "TEXT CHECK(classe_origem IS NULL OR classe_origem IN ('REGISTRADA','EVIDENCIA_CLASSE_UNICA','EVIDENCIA_PRESENCA','INDETERMINADA'))"]
];

export const ASSESSMENT_COLUMNS = [...ASSESSMENT_COLUMNS_M02, ...ASSESSMENT_COLUMNS_M04, ...ASSESSMENT_COLUMNS_M06, ...ASSESSMENT_COLUMNS_M07, ...ASSESSMENT_COLUMNS_M08];
const addColumn = ([table, column, definition]) => "ALTER TABLE " + table + " ADD COLUMN " + column + " " + definition;
export const ASSESSMENT_COLUMN_STATEMENTS = ASSESSMENT_COLUMNS_M02.map(addColumn);
export const ASSESSMENT_COLUMN_STATEMENTS_M04 = ASSESSMENT_COLUMNS_M04.map(addColumn);
export const ASSESSMENT_COLUMN_STATEMENTS_M06 = ASSESSMENT_COLUMNS_M06.map(addColumn);
export const ASSESSMENT_COLUMN_STATEMENTS_M07 = ASSESSMENT_COLUMNS_M07.map(addColumn);
export const ASSESSMENT_COLUMN_STATEMENTS_M08 = ASSESSMENT_COLUMNS_M08.map(addColumn);

export const ASSESSMENT_INDEXES_M02 = [
 "CREATE INDEX IF NOT EXISTS idx_avaliacao_questoes_banco_lista ON avaliacao_questoes(igreja_id,no_banco,arquivada_em,updated_at)",
 "CREATE INDEX IF NOT EXISTS idx_avaliacao_questoes_origem ON avaliacao_questoes(igreja_id,origem_questao_id)"
];

// Missão 03: histórico de importações de documentos (PDF, DOCX, Google Docs ou texto colado).
// Os arquivos ficam em avaliacao_documentos (já existente) e no R2; aqui fica o processo de importação.
// Versionada em d1/migrations/0017_avaliacoes_importacoes.sql.
export const ASSESSMENT_IMPORT_SCHEMA = [
`CREATE TABLE IF NOT EXISTS avaliacao_importacoes (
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
)`,
"CREATE INDEX IF NOT EXISTS idx_avaliacao_importacoes_lista ON avaliacao_importacoes(igreja_id,created_at)",
"CREATE INDEX IF NOT EXISTS idx_avaliacao_importacoes_autor ON avaliacao_importacoes(igreja_id,criado_por,created_at)",
"CREATE INDEX IF NOT EXISTS idx_avaliacao_documentos_sha ON avaliacao_documentos(igreja_id,sha256)"
];

// Missão 04: versões publicadas (imutáveis) e participantes individuais.
// A situação CANCELADA não exige reconstruir a tabela avaliacoes (o CHECK de status da Missão 01 não a prevê):
// a avaliação cancelada fica com status 'ENCERRADA' e cancelada_em preenchido, o que já impede novas tentativas.
// Versionada em d1/migrations/0018_avaliacoes_ciclo.sql.
export const ASSESSMENT_LIFECYCLE_SCHEMA = [
`CREATE TABLE IF NOT EXISTS avaliacao_versoes (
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
)`,
"CREATE INDEX IF NOT EXISTS idx_avaliacao_versoes_avaliacao ON avaliacao_versoes(igreja_id,avaliacao_id,numero)",
"CREATE TRIGGER IF NOT EXISTS trg_avaliacao_versoes_sem_update BEFORE UPDATE ON avaliacao_versoes BEGIN SELECT RAISE(ABORT,'avaliacao_versoes e imutavel'); END",
"CREATE TRIGGER IF NOT EXISTS trg_avaliacao_versoes_sem_delete BEFORE DELETE ON avaliacao_versoes BEGIN SELECT RAISE(ABORT,'avaliacao_versoes e imutavel'); END",
`CREATE TABLE IF NOT EXISTS avaliacao_participantes (
 avaliacao_id TEXT NOT NULL,
 igreja_id TEXT NOT NULL,
 pessoa_id TEXT NOT NULL,
 tipo TEXT NOT NULL CHECK(tipo IN ('INCLUIDO','EXCLUIDO')),
 created_at TEXT NOT NULL,
 PRIMARY KEY (avaliacao_id,pessoa_id),
 FOREIGN KEY (igreja_id,avaliacao_id) REFERENCES avaliacoes(igreja_id,id),
 FOREIGN KEY (igreja_id,pessoa_id) REFERENCES pessoas(igreja_id,id)
)`,
"CREATE INDEX IF NOT EXISTS idx_avaliacao_participantes_pessoa ON avaliacao_participantes(igreja_id,pessoa_id)",
"CREATE INDEX IF NOT EXISTS idx_avaliacoes_publicacao ON avaliacoes(igreja_id,status,libera_em)"
];

// Missão 06: correção por questão de cada tentativa, histórico imutável de correções e anulações.
// As respostas entregues ficam imutáveis no próprio banco (gatilhos). O gabarito publicado nunca é alterado:
// anulações são registradas à parte e aplicadas sobre os itens de correção.
// Versionada em d1/migrations/0019_avaliacoes_correcao.sql.
export const ASSESSMENT_GRADING_SCHEMA = [
`CREATE TABLE IF NOT EXISTS avaliacao_correcao_itens (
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
)`,
"CREATE INDEX IF NOT EXISTS idx_avaliacao_correcao_itens_avaliacao ON avaliacao_correcao_itens(igreja_id,avaliacao_id,situacao)",
"CREATE INDEX IF NOT EXISTS idx_avaliacao_correcao_itens_questao ON avaliacao_correcao_itens(igreja_id,avaliacao_id,questao_id)",
`CREATE TABLE IF NOT EXISTS avaliacao_correcao_historico (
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
)`,
"CREATE INDEX IF NOT EXISTS idx_avaliacao_correcao_historico_tentativa ON avaliacao_correcao_historico(igreja_id,tentativa_id,created_at)",
"CREATE TRIGGER IF NOT EXISTS trg_avaliacao_correcao_historico_sem_update BEFORE UPDATE ON avaliacao_correcao_historico BEGIN SELECT RAISE(ABORT,'historico de correcao e imutavel'); END",
"CREATE TRIGGER IF NOT EXISTS trg_avaliacao_correcao_historico_sem_delete BEFORE DELETE ON avaliacao_correcao_historico BEGIN SELECT RAISE(ABORT,'historico de correcao e imutavel'); END",
`CREATE TABLE IF NOT EXISTS avaliacao_anulacoes (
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
)`,
"CREATE TRIGGER IF NOT EXISTS trg_avaliacao_anulacoes_sem_update BEFORE UPDATE ON avaliacao_anulacoes BEGIN SELECT RAISE(ABORT,'anulacao e imutavel'); END",
"CREATE TRIGGER IF NOT EXISTS trg_avaliacao_anulacoes_sem_delete BEFORE DELETE ON avaliacao_anulacoes BEGIN SELECT RAISE(ABORT,'anulacao e imutavel'); END",
"CREATE TRIGGER IF NOT EXISTS trg_avaliacao_respostas_entregues_sem_insert BEFORE INSERT ON avaliacao_respostas WHEN EXISTS (SELECT 1 FROM avaliacao_tentativas t WHERE t.id=NEW.tentativa_id AND t.status<>'EM_ANDAMENTO') BEGIN SELECT RAISE(ABORT,'resposta entregue e imutavel'); END",
"CREATE TRIGGER IF NOT EXISTS trg_avaliacao_respostas_entregues_sem_update BEFORE UPDATE ON avaliacao_respostas WHEN EXISTS (SELECT 1 FROM avaliacao_tentativas t WHERE t.id=OLD.tentativa_id AND t.status<>'EM_ANDAMENTO') BEGIN SELECT RAISE(ABORT,'resposta entregue e imutavel'); END",
"CREATE TRIGGER IF NOT EXISTS trg_avaliacao_respostas_entregues_sem_delete BEFORE DELETE ON avaliacao_respostas WHEN EXISTS (SELECT 1 FROM avaliacao_tentativas t WHERE t.id=OLD.tentativa_id AND t.status<>'EM_ANDAMENTO') BEGIN SELECT RAISE(ABORT,'resposta entregue e imutavel'); END",
"CREATE INDEX IF NOT EXISTS idx_avaliacao_tentativas_correcao ON avaliacao_tentativas(igreja_id,status,correcao_status)"
];

// Missão 07: índices para as agregações de inteligência pedagógica (indicadores, ranking, análise de questões e central paginada).
export const ASSESSMENT_ANALYTICS_INDEXES = [
 "CREATE INDEX IF NOT EXISTS idx_avaliacao_resultados_status ON avaliacao_resultados(igreja_id,status,avaliacao_id)",
 "CREATE INDEX IF NOT EXISTS idx_avaliacao_resultados_pessoa ON avaliacao_resultados(igreja_id,pessoa_id,status)",
 "CREATE INDEX IF NOT EXISTS idx_avaliacao_tentativas_avaliacao ON avaliacao_tentativas(igreja_id,avaliacao_id,status,pessoa_id)",
 "CREATE INDEX IF NOT EXISTS idx_avaliacao_correcao_itens_tentativa ON avaliacao_correcao_itens(igreja_id,tentativa_id)"
];

// Missão 08: fila persistente de notificações, preferências, público na data do encerramento,
// execuções do motor de automações e trava contra execuções concorrentes.
// Versionada em d1/migrations/0021_avaliacoes_notificacoes.sql.
export const ASSESSMENT_AUTOMATION_SCHEMA = [
`CREATE TABLE IF NOT EXISTS avaliacao_notificacoes_fila (
 id TEXT PRIMARY KEY NOT NULL,
 igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 pessoa_id TEXT NOT NULL,
 tipo TEXT NOT NULL,
 categoria TEXT NOT NULL CHECK(categoria IN ('AVALIACOES','LEMBRETES','RESULTADOS','ALTERACOES','CORRECOES','RESUMOS','TESTE')),
 entidade_tipo TEXT,
 entidade_id TEXT,
 titulo TEXT NOT NULL CHECK(length(titulo)<=120),
 mensagem TEXT NOT NULL CHECK(length(mensagem)<=600),
 url TEXT NOT NULL DEFAULT '/avaliacoes',
 detalhes_json TEXT NOT NULL DEFAULT '{}',
 agendada_para TEXT NOT NULL,
 expira_em TEXT,
 status TEXT NOT NULL DEFAULT 'PENDENTE' CHECK(status IN ('PENDENTE','PROCESSANDO','ENVIADA','FALHA','CANCELADA','IGNORADA')),
 tentativas INTEGER NOT NULL DEFAULT 0 CHECK(tentativas>=0),
 max_tentativas INTEGER NOT NULL DEFAULT 5 CHECK(max_tentativas BETWEEN 1 AND 10),
 proxima_tentativa_em TEXT,
 processando_desde TEXT,
 lote_id TEXT,
 processada_em TEXT,
 motivo_falha TEXT,
 chave_idempotencia TEXT NOT NULL UNIQUE,
 canal_interno TEXT CHECK(canal_interno IS NULL OR canal_interno IN ('ENTREGUE','DESATIVADO')),
 canal_push TEXT CHECK(canal_push IS NULL OR canal_push IN ('ACEITO','SEM_DISPOSITIVO','DESATIVADO','RECUSADO','FALHA','NAO_CONFIGURADO')),
 notificacao_id TEXT,
 push_aceito_em TEXT,
 recebida_em TEXT,
 aberta_em TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
)`,
"CREATE INDEX IF NOT EXISTS idx_av_fila_processamento ON avaliacao_notificacoes_fila(status,agendada_para)",
"CREATE INDEX IF NOT EXISTS idx_av_fila_igreja ON avaliacao_notificacoes_fila(igreja_id,status,created_at)",
"CREATE INDEX IF NOT EXISTS idx_av_fila_pessoa ON avaliacao_notificacoes_fila(igreja_id,pessoa_id,created_at)",
"CREATE INDEX IF NOT EXISTS idx_av_fila_notificacao ON avaliacao_notificacoes_fila(notificacao_id)",
`CREATE TABLE IF NOT EXISTS avaliacao_notificacao_preferencias (
 igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 pessoa_id TEXT NOT NULL,
 avaliacoes INTEGER NOT NULL DEFAULT 1 CHECK(avaliacoes IN (0,1)),
 lembretes INTEGER NOT NULL DEFAULT 1 CHECK(lembretes IN (0,1)),
 resultados INTEGER NOT NULL DEFAULT 1 CHECK(resultados IN (0,1)),
 correcoes INTEGER NOT NULL DEFAULT 1 CHECK(correcoes IN (0,1)),
 entregas INTEGER NOT NULL DEFAULT 1 CHECK(entregas IN (0,1)),
 resumo_diario INTEGER NOT NULL DEFAULT 1 CHECK(resumo_diario IN (0,1)),
 resumo_semanal INTEGER NOT NULL DEFAULT 1 CHECK(resumo_semanal IN (0,1)),
 horario_preferencial TEXT NOT NULL DEFAULT '07:00' CHECK(length(horario_preferencial)=5),
 silencio_inicio TEXT CHECK(silencio_inicio IS NULL OR length(silencio_inicio)=5),
 silencio_fim TEXT CHECK(silencio_fim IS NULL OR length(silencio_fim)=5),
 push INTEGER NOT NULL DEFAULT 1 CHECK(push IN (0,1)),
 interna INTEGER NOT NULL DEFAULT 1 CHECK(interna IN (0,1)),
 push_recusado_em TEXT,
 updated_at TEXT NOT NULL,
 PRIMARY KEY (igreja_id,pessoa_id)
)`,
`CREATE TABLE IF NOT EXISTS avaliacao_publico_historico (
 igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 avaliacao_id TEXT NOT NULL,
 pessoa_id TEXT NOT NULL,
 classe_id TEXT,
 registrado_em TEXT NOT NULL,
 PRIMARY KEY (avaliacao_id,pessoa_id)
)`,
"CREATE INDEX IF NOT EXISTS idx_av_publico_historico_igreja ON avaliacao_publico_historico(igreja_id,avaliacao_id)",
`CREATE TABLE IF NOT EXISTS automacao_execucoes (
 id TEXT PRIMARY KEY NOT NULL,
 origem TEXT NOT NULL CHECK(origem IN ('CRON','MANUAL','TESTE')),
 agendada_para TEXT,
 iniciada_em TEXT NOT NULL,
 concluida_em TEXT,
 duracao_ms INTEGER,
 atraso_ms INTEGER,
 status TEXT NOT NULL DEFAULT 'EXECUTANDO' CHECK(status IN ('EXECUTANDO','CONCLUIDA','PARCIAL','ERRO','IGNORADA')),
 resumo_json TEXT NOT NULL DEFAULT '{}',
 erro TEXT
)`,
"CREATE INDEX IF NOT EXISTS idx_automacao_execucoes_inicio ON automacao_execucoes(iniciada_em)",
`CREATE TABLE IF NOT EXISTS automacao_travas (
 nome TEXT PRIMARY KEY NOT NULL,
 dono TEXT,
 expira_em TEXT NOT NULL
)`,
`CREATE TABLE IF NOT EXISTS automacao_estado (
 chave TEXT PRIMARY KEY NOT NULL,
 valor TEXT NOT NULL,
 updated_at TEXT NOT NULL
)`,
"CREATE INDEX IF NOT EXISTS idx_avaliacao_eventos_tipo ON avaliacao_eventos(tipo,created_at)",
"CREATE INDEX IF NOT EXISTS idx_avaliacao_resultados_publicacao ON avaliacao_resultados(publicado_em)",
"CREATE INDEX IF NOT EXISTS idx_avaliacoes_encerramento ON avaliacoes(status,encerra_em)",
"CREATE INDEX IF NOT EXISTS idx_avaliacao_tentativas_status_correcao ON avaliacao_tentativas(status,correcao_status)"
];

// Estruturas de notificação já usadas pelo Push existente (push-preview.mjs e campaigns-preview.mjs), que no banco
// de produção foram criadas fora das migrations. CREATE IF NOT EXISTS com a mesma definição: não altera bancos que já as têm.
export const NOTIFICATION_SUPPORT_SCHEMA = [
`CREATE TABLE IF NOT EXISTS notificacoes_preferencias (
  igreja_id TEXT NOT NULL REFERENCES igrejas(id),
  pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
  tipo TEXT NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1 CHECK(ativo IN (0,1)),
  atualizado_em TEXT NOT NULL,
  PRIMARY KEY (igreja_id,pessoa_id,tipo)
)`,
`CREATE TABLE IF NOT EXISTS notificacoes_push_envios (
  id TEXT PRIMARY KEY NOT NULL,
  igreja_id TEXT NOT NULL REFERENCES igrejas(id),
  pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
  notificacao_id TEXT NOT NULL,
  campanha_id TEXT,
  dispositivo_hash TEXT,
  status TEXT NOT NULL,
  codigo_http INTEGER,
  criado_em TEXT NOT NULL
)`,
`CREATE TABLE IF NOT EXISTS notificacoes_campanha_destinatarios (
  campanha_id TEXT NOT NULL,
  pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
  notificacao_id TEXT NOT NULL UNIQUE,
  PRIMARY KEY (campanha_id,pessoa_id)
)`,
"CREATE INDEX IF NOT EXISTS idx_push_envios_igreja ON notificacoes_push_envios(igreja_id,criado_em)"
];

// Classe em que cada tentativa antiga foi realizada, somente com evidência confiável (não inventa vínculos):
// 1) avaliação aplicada a uma única classe: a regra de elegibilidade exigia que o aluno estivesse nela ao iniciar;
// 2) presença validada ou pendente em aula de exatamente uma das classes da avaliação, até 7 dias da tentativa.
// O restante fica marcado como INDETERMINADA. Só preenche linhas com classe_origem nula (idempotente).
export const ASSESSMENT_CLASS_BACKFILL = [
"UPDATE avaliacao_tentativas SET classe_id=(SELECT ac.classe_id FROM avaliacao_classes ac WHERE ac.avaliacao_id=avaliacao_tentativas.avaliacao_id AND ac.igreja_id=avaliacao_tentativas.igreja_id),classe_origem='EVIDENCIA_CLASSE_UNICA' WHERE classe_origem IS NULL AND (SELECT count(*) FROM avaliacao_classes ac WHERE ac.avaliacao_id=avaliacao_tentativas.avaliacao_id AND ac.igreja_id=avaliacao_tentativas.igreja_id)=1",
"UPDATE avaliacao_tentativas SET classe_id=(SELECT min(au.classe_id) FROM presencas pr JOIN aulas au ON au.id=pr.aula_id WHERE pr.pessoa_id=avaliacao_tentativas.pessoa_id AND pr.igreja_id=avaliacao_tentativas.igreja_id AND pr.status_validacao<>'REJEITADO' AND pr.data BETWEEN date(avaliacao_tentativas.iniciada_em,'-7 days') AND date(avaliacao_tentativas.iniciada_em,'+7 days') AND au.classe_id IN (SELECT ac.classe_id FROM avaliacao_classes ac WHERE ac.avaliacao_id=avaliacao_tentativas.avaliacao_id AND ac.igreja_id=avaliacao_tentativas.igreja_id)),classe_origem='EVIDENCIA_PRESENCA' WHERE classe_origem IS NULL AND (SELECT count(DISTINCT au.classe_id) FROM presencas pr JOIN aulas au ON au.id=pr.aula_id WHERE pr.pessoa_id=avaliacao_tentativas.pessoa_id AND pr.igreja_id=avaliacao_tentativas.igreja_id AND pr.status_validacao<>'REJEITADO' AND pr.data BETWEEN date(avaliacao_tentativas.iniciada_em,'-7 days') AND date(avaliacao_tentativas.iniciada_em,'+7 days') AND au.classe_id IN (SELECT ac.classe_id FROM avaliacao_classes ac WHERE ac.avaliacao_id=avaliacao_tentativas.avaliacao_id AND ac.igreja_id=avaliacao_tentativas.igreja_id))=1",
"UPDATE avaliacao_tentativas SET classe_origem='INDETERMINADA' WHERE classe_origem IS NULL"
];

let ready = false;

async function ensureColumns(env) {
 const tables = [...new Set(ASSESSMENT_COLUMNS.map(([table]) => table))];
 const existing = new Map();
 for (const table of tables) {
  const info = await env.DB.prepare("PRAGMA table_info(" + table + ")").all();
  existing.set(table, new Set((info.results || []).map(c => c.name)));
 }
 for (const [table, column, definition] of ASSESSMENT_COLUMNS) {
  if (existing.get(table).has(column)) continue;
  try { await env.DB.prepare("ALTER TABLE " + table + " ADD COLUMN " + column + " " + definition).run(); }
  catch (e) { if (!/duplicate column/i.test(String(e?.message))) throw e; } // outra instância já adicionou
 }
 await env.DB.batch([...ASSESSMENT_INDEXES_M02, ...ASSESSMENT_IMPORT_SCHEMA, ...ASSESSMENT_LIFECYCLE_SCHEMA, ...ASSESSMENT_GRADING_SCHEMA, ...ASSESSMENT_ANALYTICS_INDEXES, ...ASSESSMENT_AUTOMATION_SCHEMA, ...NOTIFICATION_SUPPORT_SCHEMA].map(sql => env.DB.prepare(sql)));
}

export async function ensureAssessmentSchema(env) {
 if (ready) return;
 const placeholders = ASSESSMENT_TABLES.map(() => "?").join(",");
 const found = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN (" + placeholders + ")").bind(...ASSESSMENT_TABLES).all();
 if ((found.results || []).length !== ASSESSMENT_TABLES.length) {
  await env.DB.batch(ASSESSMENT_SCHEMA.map(sql => env.DB.prepare(sql)));
 }
 await ensureColumns(env);
 ready = true;
}

export function resetAssessmentSchemaCache() { ready = false; }
