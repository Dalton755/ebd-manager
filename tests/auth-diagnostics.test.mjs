import test from "node:test";
import assert from "node:assert/strict";
import {createD1} from "./helpers/d1-sqlite.mjs";
import {auth, authDiagnostics, authFailureReason} from "../worker/auth-preview.mjs";

const ORIGIN = "https://ebd-manager-d1-preview.rochadalton00.workers.dev";

test("diagnóstico de login aponta esquema completo sem expor secrets", async () => {
 const {db, DB} = createD1(["0001_core.sql"]);
 try {
  const d = await authDiagnostics(new Request(ORIGIN + "/api/health"), {DB, GOOGLE_CLIENT_ID: "segredo-id", GOOGLE_CLIENT_SECRET: "segredo"});
  assert.equal(d.schema_ready, true, JSON.stringify(d));
  assert.equal(d.google_client_secret_configured, true);
  assert.equal(JSON.stringify(d).includes("segredo"), false);
 } finally { db.close(); }
});

test("diagnóstico detecta tabelas de login ausentes e a rota informa a etapa", async () => {
 const {db, DB} = createD1(["0001_core.sql"]);
 try {
  db.exec("DROP TABLE sessoes");
  const d = await authDiagnostics(new Request(ORIGIN + "/api/health"), {DB});
  assert.equal(d.tables.sessoes, false);
  assert.equal(d.schema_ready, false);
  const token = "a".repeat(43);
  const res = await auth(new Request(ORIGIN + "/api/auth/session", {headers: {Cookie: "__Host-ebd_session=" + token}}), {DB});
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), {error: "auth_unavailable", stage: "session_lookup", reason: "missing_table:sessoes"});
 } finally { db.close(); }
});

test("classificação de falhas não repete a mensagem original", () => {
 assert.equal(authFailureReason(new Error("token=abc123 secret")), "unexpected");
 assert.equal(authFailureReason(new Error("D1_ERROR: no such column: senha_temporaria")), "missing_column:senha_temporaria");
});

test("bootstrap de homologação cria um banco novo completo e registra as migrations", async () => {
 const {DatabaseSync} = await import("node:sqlite");
 const {readFileSync, readdirSync} = await import("node:fs");
 const db = new DatabaseSync(":memory:");
 try {
  db.exec("PRAGMA foreign_keys=ON");
  db.exec(readFileSync(new URL("../d1/hml/bootstrap-homologacao.sql", import.meta.url), "utf8"));
  const DB = {prepare: sql => ({bind: () => ({}), all: async () => ({results: db.prepare(sql).all()})})};
  const d = await authDiagnostics(new Request(ORIGIN + "/api/health"), {DB});
  assert.equal(d.schema_ready, true, JSON.stringify(d));
  const files = readdirSync(new URL("../d1/migrations/", import.meta.url)).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort();
  assert.deepEqual(db.prepare("SELECT name FROM d1_migrations ORDER BY name").all().map(r => r.name), files, "regenere com node scripts/gerar-bootstrap-homologacao.mjs");
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name LIKE 'avaliac%'").get().n, 21, "12 tabelas da Missão 01 + avaliacao_importacoes (Missão 03) + avaliacao_versoes e avaliacao_participantes (Missão 04) + avaliacao_correcao_itens, avaliacao_correcao_historico e avaliacao_anulacoes (Missão 06) + avaliacao_notificacoes_fila, avaliacao_notificacao_preferencias e avaliacao_publico_historico (Missão 08)");
 } finally { db.close(); }
});

test("origem do login vem de APP_ORIGIN quando válida", async () => {
 const {originOf} = await import("../worker/auth-preview.mjs");
 assert.equal(originOf({APP_ORIGIN: "https://ebd-manager-avaliacoes-hml.conta.workers.dev"}), "https://ebd-manager-avaliacoes-hml.conta.workers.dev");
 assert.equal(originOf({APP_ORIGIN: "http://inseguro.example"}), ORIGIN);
 assert.equal(originOf({APP_ORIGIN: "https://x.example/caminho"}), ORIGIN);
 assert.equal(originOf({}), ORIGIN);
});
