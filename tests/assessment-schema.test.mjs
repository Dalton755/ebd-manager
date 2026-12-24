import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createD1} from "./helpers/d1-sqlite.mjs";
import {ASSESSMENT_SCHEMA, ASSESSMENT_TABLES, ensureAssessmentSchema, resetAssessmentSchemaCache} from "../worker/assessment-schema.mjs";

const BASE = ["0001_core.sql", "0004_lessons.sql", "0008_attendance.sql"];
const schemaOf = db => db.prepare("SELECT type,name,sql FROM sqlite_master WHERE name LIKE '%avaliac%' ORDER BY name").all();

test("migração versionada 0015 é idêntica ao esquema aplicado pelo Worker", () => {
 const file = readFileSync(new URL("../d1/migrations/0015_avaliacoes.sql", import.meta.url), "utf8");
 for (const statement of ASSESSMENT_SCHEMA) assert.ok(file.replace(/\r\n/g, "\n").includes(statement.replace(/\r\n/g, "\n")), "instrução ausente na migração: " + statement.slice(0, 60));
 for (const statement of ASSESSMENT_SCHEMA) assert.match(statement, /^CREATE (TABLE|UNIQUE INDEX|INDEX) IF NOT EXISTS /, "a migração só pode criar estruturas");
 assert.doesNotMatch(file, /^\s*(DROP|DELETE|UPDATE|ALTER|INSERT|REPLACE)\b/im, "a migração não pode ser destrutiva");
 const a = createD1([...BASE, "0015_avaliacoes.sql"]);
 const b = createD1(BASE);
 for (const sql of ASSESSMENT_SCHEMA) b.db.exec(sql);
 assert.deepEqual(schemaOf(a.db), schemaOf(b.db));
 a.db.close(); b.db.close();
});

test("esquema sob demanda é idempotente, cria todas as tabelas e preserva dados existentes", async () => {
 const {db, DB} = createD1(BASE);
 try {
  db.exec("INSERT INTO igrejas(id,nome) VALUES ('ig','Igreja')");
  resetAssessmentSchemaCache();
  await ensureAssessmentSchema({DB});
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name);
  for (const t of ASSESSMENT_TABLES) assert.ok(tables.includes(t), "tabela ausente: " + t);
  db.exec("INSERT INTO avaliacao_eventos(id,igreja_id,tipo,created_at) VALUES ('e1','ig','TESTE','2026-12-18')");
  resetAssessmentSchemaCache();
  await ensureAssessmentSchema({DB});
  // Migração versionada aplicada depois da autoatualização também não falha.
  db.exec(readFileSync(new URL("../d1/migrations/0015_avaliacoes.sql", import.meta.url), "utf8"));
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_eventos").get().n, 1);
  assert.equal(db.prepare("SELECT count(*) n FROM igrejas").get().n, 1);
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
 } finally { db.close(); resetAssessmentSchemaCache(); }
});

test("restrições de integridade rejeitam dados inconsistentes", () => {
 const {db} = createD1([...BASE, "0015_avaliacoes.sql"]);
 try {
  db.exec("INSERT INTO igrejas(id,nome) VALUES ('ig','A'),('ig2','B')");
  db.exec("INSERT INTO pessoas(id,igreja_id,nome,email,perfil,status) VALUES ('p1','ig','Prof','p1@x','PROFESSOR','ATIVO'),('p2','ig2','Outro','p2@x','PROFESSOR','ATIVO')");
  const insert = (extra = {}) => {
   const row = {id: "a" + Math.random(), igreja_id: "ig", titulo: "Prova", criado_por: "p1", atualizado_por: "p1", created_at: "x", updated_at: "x", ...extra};
   const keys = Object.keys(row);
   db.prepare("INSERT INTO avaliacoes(" + keys.join(",") + ") VALUES (" + keys.map(() => "?").join(",") + ")").run(...Object.values(row));
  };
  insert();
  assert.throws(() => insert({criado_por: "p2", atualizado_por: "p2"}), /FOREIGN KEY/, "autor de outra igreja");
  assert.throws(() => insert({nota_minima: 20, pontuacao_maxima: 10}), /CHECK/);
  assert.throws(() => insert({status: "INVALIDO"}), /CHECK/);
  assert.throws(() => insert({modo_liberacao: "AGENDADA"}), /CHECK/, "agendada exige data");
  assert.throws(() => insert({libera_em: "2026-12-20T10:00:00.000Z", encerra_em: "2026-12-20T09:00:00.000Z"}), /CHECK/);
  insert({id: "a-ok", chave_idempotencia: "k1"});
  assert.throws(() => insert({chave_idempotencia: "k1"}), /UNIQUE/);
 } finally { db.close(); }
});

test("migração 0016 só adiciona colunas e índices, e equivale à autoatualização do Worker", async () => {
 const {ASSESSMENT_COLUMN_STATEMENTS, ASSESSMENT_INDEXES_M02} = await import("../worker/assessment-schema.mjs");
 const file = readFileSync(new URL("../d1/migrations/0016_avaliacoes_questoes.sql", import.meta.url), "utf8");
 for (const statement of [...ASSESSMENT_COLUMN_STATEMENTS, ...ASSESSMENT_INDEXES_M02]) assert.ok(file.replace(/\r\n/g, "\n").includes(statement.replace(/\r\n/g, "\n")), "instrução ausente: " + statement.slice(0, 60));
 assert.doesNotMatch(file, /^\s*(DROP|DELETE|UPDATE|INSERT|REPLACE)\b/im);
 assert.doesNotMatch(file, /DROP COLUMN|RENAME/i);
 const columns = db => ["avaliacoes", "avaliacao_questoes"].map(t => db.prepare("PRAGMA table_info(" + t + ")").all().map(c => [c.name, c.type, c.notnull, c.dflt_value]));
 const a = createD1([...BASE, "0015_avaliacoes.sql", "0016_avaliacoes_questoes.sql", "0017_avaliacoes_importacoes.sql", "0018_avaliacoes_ciclo.sql", "0019_avaliacoes_correcao.sql", "0020_avaliacoes_analises.sql", "0021_avaliacoes_notificacoes.sql"]);
 const b = createD1([...BASE, "0015_avaliacoes.sql"]);
 b.db.exec("INSERT INTO igrejas(id,nome) VALUES ('ig','Igreja')");
 b.db.exec("INSERT INTO pessoas(id,igreja_id,nome,email,perfil,status) VALUES ('p1','ig','Prof','p1@x','PROFESSOR','ATIVO')");
 b.db.exec("INSERT INTO avaliacoes(id,igreja_id,titulo,criado_por,atualizado_por,created_at,updated_at) VALUES ('a1','ig','Prova antiga','p1','p1','x','x')");
 resetAssessmentSchemaCache();
 await ensureAssessmentSchema({DB: b.DB});
 assert.deepEqual(columns(a.db), columns(b.db));
 assert.equal(b.db.prepare("SELECT distribuicao_pontos FROM avaliacoes WHERE id='a1'").get().distribuicao_pontos, "AUTOMATICA", "dados existentes preservados com valor padrão");
 resetAssessmentSchemaCache();
 await ensureAssessmentSchema({DB: b.DB}); // idempotente
 a.db.close(); b.db.close(); resetAssessmentSchemaCache();
});

test("migração 0017 só cria a tabela de importações e equivale à autoatualização do Worker", async () => {
 const {ASSESSMENT_IMPORT_SCHEMA} = await import("../worker/assessment-schema.mjs");
 const file = readFileSync(new URL("../d1/migrations/0017_avaliacoes_importacoes.sql", import.meta.url), "utf8");
 for (const statement of ASSESSMENT_IMPORT_SCHEMA) {
  assert.ok(file.replace(/\r\n/g, "\n").includes(statement.replace(/\r\n/g, "\n")), "instrução ausente: " + statement.slice(0, 60));
  assert.match(statement, /^CREATE (TABLE|INDEX) IF NOT EXISTS /);
 }
 assert.doesNotMatch(file, /^\s*(DROP|DELETE|UPDATE|ALTER|INSERT|REPLACE)\b/im);
 const all = ["0015_avaliacoes.sql", "0016_avaliacoes_questoes.sql"];
 const a = createD1([...BASE, ...all, "0017_avaliacoes_importacoes.sql", "0018_avaliacoes_ciclo.sql", "0019_avaliacoes_correcao.sql", "0020_avaliacoes_analises.sql", "0021_avaliacoes_notificacoes.sql"]);
 const b = createD1([...BASE, ...all]);
 resetAssessmentSchemaCache();
 await ensureAssessmentSchema({DB: b.DB});
 assert.deepEqual(schemaOf(a.db), schemaOf(b.db));
 a.db.exec("INSERT INTO igrejas(id,nome) VALUES ('ig','A'),('ig2','B')");
 a.db.exec("INSERT INTO pessoas(id,igreja_id,nome,email,perfil,status) VALUES ('p1','ig','Prof','p1@x','PROFESSOR','ATIVO'),('p2','ig2','Outro','p2@x','PROFESSOR','ATIVO')");
 const ins = (extra = {}) => {
  const row = {id: "i" + Math.random(), igreja_id: "ig", origem: "TEXTO", nome: "Prova", criado_por: "p1", created_at: "x", updated_at: "x", ...extra};
  const keys = Object.keys(row);
  a.db.prepare("INSERT INTO avaliacao_importacoes(" + keys.join(",") + ") VALUES (" + keys.map(() => "?").join(",") + ")").run(...Object.values(row));
 };
 ins({chave_idempotencia: "k"});
 assert.throws(() => ins({chave_idempotencia: "k"}), /UNIQUE/);
 assert.throws(() => ins({criado_por: "p2"}), /FOREIGN KEY/, "autor de outra igreja");
 assert.throws(() => ins({origem: "EXE"}), /CHECK/);
 assert.throws(() => ins({status: "OUTRO"}), /CHECK/);
 assert.throws(() => ins({documento_id: "doc-inexistente"}), /FOREIGN KEY/);
 a.db.close(); b.db.close(); resetAssessmentSchemaCache();
});

test("migração 0018 só adiciona colunas, tabelas, índices e gatilhos, preserva dados e equivale à autoatualização", async () => {
 const {ASSESSMENT_COLUMN_STATEMENTS_M04, ASSESSMENT_LIFECYCLE_SCHEMA} = await import("../worker/assessment-schema.mjs");
 const file = readFileSync(new URL("../d1/migrations/0018_avaliacoes_ciclo.sql", import.meta.url), "utf8");
 for (const statement of [...ASSESSMENT_COLUMN_STATEMENTS_M04, ...ASSESSMENT_LIFECYCLE_SCHEMA]) {
  assert.ok(file.replace(/\r\n/g, "\n").includes(statement.replace(/\r\n/g, "\n")), "instrução ausente: " + statement.slice(0, 60));
  assert.match(statement, /^(ALTER TABLE \w+ ADD COLUMN|CREATE (TABLE|INDEX|TRIGGER) IF NOT EXISTS) /);
 }
 assert.doesNotMatch(file, /^\s*(DROP|DELETE|UPDATE|INSERT|REPLACE)\b/im, "nada é removido ou reescrito");
 assert.doesNotMatch(file, /DROP COLUMN|RENAME/i);
 const prev = ["0015_avaliacoes.sql", "0016_avaliacoes_questoes.sql", "0017_avaliacoes_importacoes.sql"];
 const a = createD1([...BASE, ...prev]);
 a.db.exec("INSERT INTO igrejas(id,nome) VALUES ('ig','A')");
 a.db.exec("INSERT INTO pessoas(id,igreja_id,nome,email,perfil,status) VALUES ('p1','ig','Prof','p1@x','PROFESSOR','ATIVO')");
 a.db.exec("INSERT INTO avaliacoes(id,igreja_id,titulo,status,criado_por,atualizado_por,created_at,updated_at) VALUES ('a1','ig','Prova antiga','ENCERRADA','p1','p1','x','x')");
 a.db.exec(file);
 const row = a.db.prepare("SELECT status,publico_modo,permite_voltar,exibir_nota,cancelada_em FROM avaliacoes WHERE id='a1'").get();
 assert.deepEqual({...row}, {status: "ENCERRADA", publico_modo: "CLASSES", permite_voltar: 1, exibir_nota: 1, cancelada_em: null}, "dados existentes preservados com valores padrão");
 const b = createD1([...BASE, ...prev]);
 resetAssessmentSchemaCache();
 await ensureAssessmentSchema({DB: b.DB});
 const c = createD1([...BASE, ...prev, "0018_avaliacoes_ciclo.sql", "0019_avaliacoes_correcao.sql", "0020_avaliacoes_analises.sql", "0021_avaliacoes_notificacoes.sql"]);
 assert.deepEqual(schemaOf(c.db), schemaOf(b.db));
 const cols = db => ["avaliacoes", "avaliacao_tentativas", "avaliacao_configuracoes"].map(t => db.prepare("PRAGMA table_info(" + t + ")").all().map(x => [x.name, x.type, x.notnull, x.dflt_value]));
 assert.deepEqual(cols(c.db), cols(b.db));
 // Versões publicadas são imutáveis no próprio banco.
 a.db.exec("INSERT INTO avaliacao_versoes(id,igreja_id,avaliacao_id,numero,configuracao_json,questoes_json,total_questoes,pontuacao_total,hash,publicada_por,created_at) VALUES ('v1','ig','a1',1,'{}','[]',1,10,'" + "0".repeat(64) + "','p1','x')");
 assert.throws(() => a.db.exec("UPDATE avaliacao_versoes SET questoes_json='[1]' WHERE id='v1'"), /imutavel/);
 assert.throws(() => a.db.exec("DELETE FROM avaliacao_versoes WHERE id='v1'"), /imutavel/);
 assert.throws(() => a.db.exec("INSERT INTO avaliacao_participantes(avaliacao_id,igreja_id,pessoa_id,tipo,created_at) VALUES ('a1','ig','p1','OUTRO','x')"), /CHECK/);
 assert.throws(() => a.db.exec("UPDATE avaliacoes SET publico_modo='NINGUEM' WHERE id='a1'"), /CHECK/);
 resetAssessmentSchemaCache();
 await ensureAssessmentSchema({DB: b.DB}); // idempotente
 a.db.close(); b.db.close(); c.db.close(); resetAssessmentSchemaCache();
});

test("migração 0019 só adiciona colunas, tabelas, índices e gatilhos, preserva dados e protege respostas, histórico e anulações", async () => {
 const {ASSESSMENT_COLUMN_STATEMENTS_M06, ASSESSMENT_GRADING_SCHEMA} = await import("../worker/assessment-schema.mjs");
 const file = readFileSync(new URL("../d1/migrations/0019_avaliacoes_correcao.sql", import.meta.url), "utf8");
 for (const statement of [...ASSESSMENT_COLUMN_STATEMENTS_M06, ...ASSESSMENT_GRADING_SCHEMA]) {
  assert.ok(file.replace(/\r\n/g, "\n").includes(statement.replace(/\r\n/g, "\n")), "instrução ausente: " + statement.slice(0, 60));
  assert.match(statement, /^(ALTER TABLE \w+ ADD COLUMN|CREATE (TABLE|INDEX|TRIGGER) IF NOT EXISTS) /);
 }
 assert.doesNotMatch(file, /^\s*(DROP|DELETE|UPDATE|INSERT|REPLACE)\b/im, "nada é removido ou reescrito");
 assert.doesNotMatch(file, /DROP COLUMN|RENAME/i);
 const prev = ["0015_avaliacoes.sql", "0016_avaliacoes_questoes.sql", "0017_avaliacoes_importacoes.sql", "0018_avaliacoes_ciclo.sql"];
 const a = createD1([...BASE, ...prev]);
 a.db.exec("INSERT INTO igrejas(id,nome) VALUES ('ig','A')");
 a.db.exec("INSERT INTO pessoas(id,igreja_id,nome,email,perfil,status) VALUES ('p1','ig','Prof','p1@x','PROFESSOR','ATIVO'),('s1','ig','Aluno','s1@x','ALUNO','ATIVO')");
 a.db.exec("INSERT INTO avaliacoes(id,igreja_id,titulo,status,criado_por,atualizado_por,created_at,updated_at,exibicao_resultado) VALUES ('a1','ig','Prova antiga','ENCERRADA','p1','p1','x','x','MANUAL')");
 a.db.exec("INSERT INTO avaliacao_questoes(id,igreja_id,avaliacao_id,tipo,enunciado,criado_por,created_at,updated_at) VALUES ('q1','ig','a1','DISCURSIVA','Explique','p1','x','x')");
 a.db.exec("INSERT INTO avaliacao_tentativas(id,igreja_id,avaliacao_id,pessoa_id,numero,status,iniciada_em,finalizada_em,created_at,updated_at) VALUES ('t1','ig','a1','s1',1,'EM_ANDAMENTO','2026-01-01T00:00:00Z',NULL,'x','x')");
 a.db.exec("INSERT INTO avaliacao_respostas(id,igreja_id,tentativa_id,questao_id,resposta_json,salva_em) VALUES ('r1','ig','t1','q1','\"texto original\"','x')");
 a.db.exec("UPDATE avaliacao_tentativas SET status='ENVIADA',finalizada_em='2026-01-01T00:10:00Z' WHERE id='t1'");
 a.db.exec(file);
 const row = a.db.prepare("SELECT status,politica_nota,divulgacao_modo,exibir_respostas_aluno,exibir_explicacoes,exibir_referencias,exibir_situacao,exibicao_resultado FROM avaliacoes WHERE id='a1'").get();
 assert.deepEqual({...row}, {status: "ENCERRADA", politica_nota: "MAIOR", divulgacao_modo: null, exibir_respostas_aluno: 1, exibir_explicacoes: 0, exibir_referencias: 1, exibir_situacao: 1, exibicao_resultado: "MANUAL"}, "dados existentes preservados com valores padrão");
 assert.equal(a.db.prepare("SELECT correcao_status FROM avaliacao_tentativas WHERE id='t1'").get().correcao_status, null, "tentativas antigas aguardam a correção automática");
 // Respostas entregues são imutáveis no próprio banco.
 assert.throws(() => a.db.exec("UPDATE avaliacao_respostas SET resposta_json='\"alterada\"' WHERE id='r1'"), /imutavel/);
 assert.throws(() => a.db.exec("DELETE FROM avaliacao_respostas WHERE id='r1'"), /imutavel/);
 assert.throws(() => a.db.exec("INSERT INTO avaliacao_respostas(id,igreja_id,tentativa_id,questao_id,salva_em) VALUES ('r2','ig','t1','q1','x')"), /imutavel|UNIQUE/);
 assert.equal(a.db.prepare("SELECT resposta_json FROM avaliacao_respostas WHERE id='r1'").get().resposta_json, '"texto original"');
 // Itens de correção respeitam limites; histórico e anulações não podem ser alterados nem apagados.
 const item = (id, extra) => a.db.exec("INSERT INTO avaliacao_correcao_itens(id,igreja_id,avaliacao_id,tentativa_id,pessoa_id,questao_id,numero,tipo,maximo_cent,pontuacao_cent,situacao,origem,created_at,updated_at) VALUES ('" + id + "','ig','a1','t1','s1','q1',1,'DISCURSIVA',500," + extra + ",'AUTOMATICA','x','x')");
 assert.throws(() => item("i0", "600,'CORRETA'"), /CHECK/, "acima do máximo");
 assert.throws(() => item("i0", "-1,'INCORRETA'"), /CHECK/, "negativa");
 assert.throws(() => item("i0", "NULL,'CORRETA'"), /CHECK/, "sem nota fora de pendência");
 item("i1", "NULL,'PENDENTE'");
 a.db.exec("INSERT INTO avaliacao_correcao_historico(id,igreja_id,avaliacao_id,tentativa_id,questao_id,tipo,created_at) VALUES ('h1','ig','a1','t1','q1','AUTOMATICA','x')");
 assert.throws(() => a.db.exec("UPDATE avaliacao_correcao_historico SET tipo='MANUAL' WHERE id='h1'"), /imutavel/);
 assert.throws(() => a.db.exec("DELETE FROM avaliacao_correcao_historico WHERE id='h1'"), /imutavel/);
 a.db.exec("INSERT INTO avaliacao_anulacoes(id,igreja_id,avaliacao_id,versao_publicada_id,questao_id,politica,justificativa,autor_id,created_at) VALUES ('n1','ig','a1','v1','q1','DESCONSIDERAR','Enunciado ambíguo','p1','x')");
 assert.throws(() => a.db.exec("INSERT INTO avaliacao_anulacoes(id,igreja_id,avaliacao_id,versao_publicada_id,questao_id,politica,justificativa,autor_id,created_at) VALUES ('n2','ig','a1','v1','q1','DESCONSIDERAR','Enunciado ambíguo','p1','x')"), /UNIQUE/);
 assert.throws(() => a.db.exec("UPDATE avaliacao_anulacoes SET politica='PONTUACAO_INTEGRAL' WHERE id='n1'"), /imutavel/);
 assert.throws(() => a.db.exec("DELETE FROM avaliacao_anulacoes WHERE id='n1'"), /imutavel/);
 assert.throws(() => a.db.exec("INSERT INTO avaliacao_anulacoes(id,igreja_id,avaliacao_id,versao_publicada_id,questao_id,politica,justificativa,autor_id,created_at) VALUES ('n3','ig','a1','v1','q9','APAGAR','Enunciado ambíguo','p1','x')"), /CHECK/);
 // Equivalência com a autoatualização do Worker.
 const b = createD1([...BASE, ...prev]);
 resetAssessmentSchemaCache();
 await ensureAssessmentSchema({DB: b.DB});
 const c = createD1([...BASE, ...prev, "0019_avaliacoes_correcao.sql", "0020_avaliacoes_analises.sql", "0021_avaliacoes_notificacoes.sql"]);
 assert.deepEqual(schemaOf(c.db), schemaOf(b.db));
 const cols = db => ["avaliacoes", "avaliacao_tentativas", "avaliacao_resultados"].map(t => db.prepare("PRAGMA table_info(" + t + ")").all().map(x => [x.name, x.type, x.notnull, x.dflt_value]));
 assert.deepEqual(cols(c.db), cols(b.db));
 resetAssessmentSchemaCache();
 await ensureAssessmentSchema({DB: b.DB}); // idempotente
 a.db.close(); b.db.close(); c.db.close(); resetAssessmentSchemaCache();
});

test("migração 0020 só adiciona colunas com padrão e índices, preserva dados e equivale à autoatualização", async () => {
 const {ASSESSMENT_COLUMN_STATEMENTS_M07, ASSESSMENT_ANALYTICS_INDEXES} = await import("../worker/assessment-schema.mjs");
 const file = readFileSync(new URL("../d1/migrations/0020_avaliacoes_analises.sql", import.meta.url), "utf8");
 for (const statement of [...ASSESSMENT_COLUMN_STATEMENTS_M07, ...ASSESSMENT_ANALYTICS_INDEXES]) {
  assert.ok(file.replace(/\r\n/g, "\n").includes(statement), "instrução ausente: " + statement.slice(0, 60));
  assert.match(statement, /^(ALTER TABLE \w+ ADD COLUMN \w+ [^;]*DEFAULT|CREATE INDEX IF NOT EXISTS) /);
 }
 assert.doesNotMatch(file, /^\s*(DROP|DELETE|UPDATE|INSERT|REPLACE|CREATE TABLE)\b/im, "nada é removido, reescrito ou criado além de índices");
 const prev = ["0015_avaliacoes.sql", "0016_avaliacoes_questoes.sql", "0017_avaliacoes_importacoes.sql", "0018_avaliacoes_ciclo.sql", "0019_avaliacoes_correcao.sql"];
 const a = createD1([...BASE, ...prev]);
 a.db.exec("INSERT INTO igrejas(id,nome) VALUES ('ig','A')");
 a.db.exec("INSERT INTO avaliacao_configuracoes(igreja_id,ranking_visivel_alunos,updated_at) VALUES ('ig','TOP_ANONIMO','x')");
 a.db.exec(file);
 assert.deepEqual({...a.db.prepare("SELECT ranking_visivel_alunos,ranking_habilitado,ranking_posicoes,fuso_horario FROM avaliacao_configuracoes WHERE igreja_id='ig'").get()}, {ranking_visivel_alunos: "TOP_ANONIMO", ranking_habilitado: 1, ranking_posicoes: 10, fuso_horario: "America/Sao_Paulo"});
 assert.throws(() => a.db.exec("UPDATE avaliacao_configuracoes SET ranking_posicoes=2"), /CHECK/);
 assert.throws(() => a.db.exec("UPDATE avaliacao_configuracoes SET ranking_habilitado=3"), /CHECK/);
 const b = createD1([...BASE, ...prev]);
 resetAssessmentSchemaCache();
 await ensureAssessmentSchema({DB: b.DB});
 const c = createD1([...BASE, ...prev, "0020_avaliacoes_analises.sql", "0021_avaliacoes_notificacoes.sql"]);
 assert.deepEqual(schemaOf(c.db), schemaOf(b.db));
 resetAssessmentSchemaCache();
 await ensureAssessmentSchema({DB: b.DB});
 a.db.close(); b.db.close(); c.db.close(); resetAssessmentSchemaCache();
});

test("migração 0021 só adiciona colunas com padrão, tabelas e índices novos, preserva dados e preenche a classe histórica só com evidência", async () => {
 const {ASSESSMENT_COLUMN_STATEMENTS_M08, ASSESSMENT_AUTOMATION_SCHEMA, NOTIFICATION_SUPPORT_SCHEMA, ASSESSMENT_CLASS_BACKFILL} = await import("../worker/assessment-schema.mjs");
 const file = readFileSync(new URL("../d1/migrations/0021_avaliacoes_notificacoes.sql", import.meta.url), "utf8").replace(/\r\n/g, "\n");
 for (const statement of [...ASSESSMENT_COLUMN_STATEMENTS_M08, ...ASSESSMENT_AUTOMATION_SCHEMA, ...NOTIFICATION_SUPPORT_SCHEMA, ...ASSESSMENT_CLASS_BACKFILL]) assert.ok(file.includes(statement), "instrução ausente: " + statement.slice(0, 60));
 for (const s of ASSESSMENT_COLUMN_STATEMENTS_M08) assert.match(s, /^ALTER TABLE \w+ ADD COLUMN \w+ /);
 for (const s of [...ASSESSMENT_AUTOMATION_SCHEMA, ...NOTIFICATION_SUPPORT_SCHEMA]) assert.match(s, /^CREATE (TABLE|INDEX) IF NOT EXISTS /);
 for (const s of ASSESSMENT_CLASS_BACKFILL) assert.match(s, /WHERE classe_origem IS NULL/, "só preenche colunas novas ainda vazias");
 assert.doesNotMatch(file, /^\s*(DROP|DELETE|REPLACE|INSERT)\b/im, "nada é removido nem inserido");
 const prev = ["0015_avaliacoes.sql", "0016_avaliacoes_questoes.sql", "0017_avaliacoes_importacoes.sql", "0018_avaliacoes_ciclo.sql", "0019_avaliacoes_correcao.sql", "0020_avaliacoes_analises.sql"];
 const a = createD1([...BASE, ...prev]);
 a.db.exec("PRAGMA foreign_keys=OFF; INSERT INTO igrejas(id,nome) VALUES ('ig','A'); INSERT INTO classes(id,igreja_id,nome,codigo_acesso) VALUES ('c1','ig','C1','11111111'),('c2','ig','C2','22222222'),('c3','ig','C3','33333333');"
  + "INSERT INTO pessoas(id,igreja_id,classe_id,nome,email,perfil) VALUES ('s1','ig','c3','S1','s1@x','ALUNO'),('s2','ig','c1','S2','s2@x','ALUNO'),('s3','ig','c1','S3','s3@x','ALUNO');"
  + "INSERT INTO avaliacao_configuracoes(igreja_id,ranking_visivel_alunos,ranking_habilitado,updated_at) VALUES ('ig','COMPLETO',1,'x');"
  + "INSERT INTO avaliacoes(id,igreja_id,titulo,status,criado_por,atualizado_por,created_at,updated_at) VALUES ('u','ig','Única','ENCERRADA','x','x','x','x'),('m','ig','Duas classes','ENCERRADA','x','x','x','x');"
  + "INSERT INTO avaliacao_classes(avaliacao_id,igreja_id,classe_id,created_at) VALUES ('u','ig','c1','x'),('m','ig','c1','x'),('m','ig','c2','x');"
  + "INSERT INTO trimestres(id,igreja_id,numero,ano) VALUES ('t','ig',1,2026); INSERT INTO aulas(id,trimestre_id,classe_id,numero,titulo,data) VALUES ('au','t','c2',1,'Aula','2026-03-01');"
  + "INSERT INTO presencas(id,igreja_id,pessoa_id,aula_id,data,tipo_registro) VALUES ('pr','ig','s2','au','2026-03-01','CHAMADA');"
  + "INSERT INTO avaliacao_tentativas(id,igreja_id,avaliacao_id,pessoa_id,numero,status,iniciada_em,created_at,updated_at) VALUES ('t1','ig','u','s1',1,'ENVIADA','2026-03-02T10:00:00.000Z','x','x'),('t2','ig','m','s2',1,'ENVIADA','2026-03-03T10:00:00.000Z','x','x'),('t3','ig','m','s3',1,'ENVIADA','2026-03-03T10:00:00.000Z','x','x');");
 a.db.exec(file);
 const rows = Object.fromEntries(a.db.prepare("SELECT id,classe_id,classe_origem FROM avaliacao_tentativas").all().map(r => [r.id, [r.classe_id, r.classe_origem]]));
 assert.deepEqual(rows.t1, ["c1", "EVIDENCIA_CLASSE_UNICA"], "única classe: classe da avaliação, mesmo com o aluno transferido depois");
 assert.deepEqual(rows.t2, ["c2", "EVIDENCIA_PRESENCA"], "presença em aula de uma das classes perto da tentativa");
 assert.deepEqual(rows.t3, [null, "INDETERMINADA"], "sem evidência: não inventa o vínculo");
 assert.deepEqual({...a.db.prepare("SELECT ranking_habilitado,ranking_visivel_alunos,ranking_desempate_tempo,exportacao_professores,lembrete_24h FROM avaliacao_configuracoes").get()}, {ranking_habilitado: 1, ranking_visivel_alunos: "COMPLETO", ranking_desempate_tempo: 0, exportacao_professores: 0, lembrete_24h: 1}, "configuração existente preservada");
 assert.throws(() => a.db.exec("INSERT INTO avaliacao_notificacoes_fila(id,igreja_id,pessoa_id,tipo,categoria,titulo,mensagem,agendada_para,status,chave_idempotencia,created_at,updated_at) VALUES ('f','ig','s1','AV_NOVA','AVALIACOES','t','m','x','ENVIANDO','k','x','x')"), /CHECK/);
 a.db.exec("INSERT INTO avaliacao_notificacoes_fila(id,igreja_id,pessoa_id,tipo,categoria,titulo,mensagem,agendada_para,chave_idempotencia,created_at,updated_at) VALUES ('f','ig','s1','AV_NOVA','AVALIACOES','t','m','x','k','x','x')");
 assert.throws(() => a.db.exec("INSERT INTO avaliacao_notificacoes_fila(id,igreja_id,pessoa_id,tipo,categoria,titulo,mensagem,agendada_para,chave_idempotencia,created_at,updated_at) VALUES ('g','ig','s1','AV_NOVA','AVALIACOES','t','m','x','k','x','x')"), /UNIQUE/, "chave de idempotência única");
 for (const sql of ASSESSMENT_CLASS_BACKFILL) a.db.exec(sql); // reaplicar o preenchimento não altera nada
 assert.deepEqual(a.db.prepare("SELECT id,classe_id,classe_origem FROM avaliacao_tentativas ORDER BY id").all().map(r => [r.classe_id, r.classe_origem]), [["c1", "EVIDENCIA_CLASSE_UNICA"], ["c2", "EVIDENCIA_PRESENCA"], [null, "INDETERMINADA"]]);
 a.db.close();
});
