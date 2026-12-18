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
