// Adaptador mínimo da API do Cloudflare D1 sobre node:sqlite, para testes de integração locais.
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";

class Statement {
 constructor(db, sql, args = []) { this.db = db; this.sql = sql; this.args = args; }
 bind(...args) {
  if (args.some(a => a === undefined)) throw new Error("D1_TYPE_ERROR: undefined não é suportado");
  return new Statement(this.db, this.sql, args);
 }
 async first() { return this.db.prepare(this.sql).get(...this.args) ?? null; }
 async all() { return {results: this.db.prepare(this.sql).all(...this.args), success: true}; }
 async run() { const r = this.db.prepare(this.sql).run(...this.args); return {success: true, meta: {changes: Number(r.changes)}}; }
 exec() {
  const s = this.db.prepare(this.sql);
  if (/^\s*(SELECT|PRAGMA|WITH)/i.test(this.sql) || /RETURNING/i.test(this.sql)) return {results: s.all(...this.args), success: true, meta: {changes: 0}};
  const r = s.run(...this.args);
  return {results: [], success: true, meta: {changes: Number(r.changes)}};
 }
}

export function createD1(migrations = []) {
 const db = new DatabaseSync(":memory:");
 db.exec("PRAGMA foreign_keys=ON");
 db.exec(`CREATE TABLE usuarios(id TEXT PRIMARY KEY, google_id TEXT UNIQUE, email TEXT UNIQUE, nome TEXT, foto_url TEXT, ativo INTEGER NOT NULL DEFAULT 1, ultimo_acesso TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE sessoes(id TEXT PRIMARY KEY, usuario_id TEXT NOT NULL REFERENCES usuarios(id), token_hash TEXT NOT NULL UNIQUE, expira_em TEXT NOT NULL);`);
 for (const file of migrations) db.exec(readFileSync(new URL("../../d1/migrations/" + file, import.meta.url), "utf8"));
 const DB = {
  prepare: sql => new Statement(db, sql),
  async batch(statements) {
   db.exec("BEGIN");
   try { const out = statements.map(s => s.exec()); db.exec("COMMIT"); return out; }
   catch (e) { db.exec("ROLLBACK"); throw e; }
  }
 };
 return {db, DB};
}
