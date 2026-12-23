import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createD1} from "./helpers/d1-sqlite.mjs";
import {ASSESSMENT_SCHEMA, ASSESSMENT_TABLES, ensureAssessmentSchema, resetAssessmentSchemaCache} from "../worker/assessment-schema.mjs";

const BASE = ["0001_core.sql", "0004_lessons.sql"];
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
 const a = createD1([...BASE, "0015_avaliacoes.sql", "0016_avaliacoes_questoes.sql", "0017_avaliacoes_importacoes.sql", "0018_avaliacoes_ciclo.sql"]);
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
 const a = createD1([...BASE, ...all, "0017_avaliacoes_importacoes.sql", "0018_avaliacoes_ciclo.sql"]);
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
 const c = createD1([...BASE, ...prev, "0018_avaliacoes_ciclo.sql"]);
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
