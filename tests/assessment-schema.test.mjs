import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createD1} from "./helpers/d1-sqlite.mjs";
import {ASSESSMENT_SCHEMA, ASSESSMENT_TABLES, ensureAssessmentSchema, resetAssessmentSchemaCache} from "../worker/assessment-schema.mjs";

const BASE = ["0001_core.sql", "0004_lessons.sql"];
const schemaOf = db => db.prepare("SELECT type,name,sql FROM sqlite_master WHERE name LIKE '%avaliac%' ORDER BY name").all();

test("migração versionada 0014 é idêntica ao esquema aplicado pelo Worker", () => {
 const file = readFileSync(new URL("../d1/migrations/0014_avaliacoes.sql", import.meta.url), "utf8");
 for (const statement of ASSESSMENT_SCHEMA) assert.ok(file.includes(statement), "instrução ausente na migração: " + statement.slice(0, 60));
 for (const statement of ASSESSMENT_SCHEMA) assert.match(statement, /^CREATE (TABLE|UNIQUE INDEX|INDEX) IF NOT EXISTS /, "a migração só pode criar estruturas");
 assert.doesNotMatch(file, /^\s*(DROP|DELETE|UPDATE|ALTER|INSERT|REPLACE)\b/im, "a migração não pode ser destrutiva");
 const a = createD1([...BASE, "0014_avaliacoes.sql"]);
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
  db.exec(readFileSync(new URL("../d1/migrations/0014_avaliacoes.sql", import.meta.url), "utf8"));
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_eventos").get().n, 1);
  assert.equal(db.prepare("SELECT count(*) n FROM igrejas").get().n, 1);
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
 } finally { db.close(); resetAssessmentSchemaCache(); }
});

test("restrições de integridade rejeitam dados inconsistentes", () => {
 const {db} = createD1([...BASE, "0014_avaliacoes.sql"]);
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
