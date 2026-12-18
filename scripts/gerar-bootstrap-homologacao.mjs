// Gera d1/hml/bootstrap-homologacao.sql: esquema completo para um banco D1 de homologação NOVO e vazio.
// Ordem: tabelas de login + migrations versionadas + registro em d1_migrations (para que
// `wrangler d1 migrations apply` não repita as migrations depois). Não usar em produção.
import {readFileSync, readdirSync, writeFileSync} from "node:fs";
const root = new URL("../", import.meta.url);
const migrations = readdirSync(new URL("d1/migrations/", root)).filter(f => /^\d{4}_.*\.sql$/.test(f)).sort();
const parts = [
 "-- SOMENTE HOMOLOGAÇÃO: banco D1 novo e vazio. Gerado por scripts/gerar-bootstrap-homologacao.mjs.",
 readFileSync(new URL("d1/hml/0000_auth_bootstrap.sql", root), "utf8"),
 ...migrations.map(f => "-- >>> " + f + "\n" + readFileSync(new URL("d1/migrations/" + f, root), "utf8")),
 "CREATE TABLE IF NOT EXISTS d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);",
 ...migrations.map(f => "INSERT OR IGNORE INTO d1_migrations(name) VALUES ('" + f + "');")
];
writeFileSync(new URL("d1/hml/bootstrap-homologacao.sql", root), parts.join("\n") + "\n");
console.log("migrations incluídas:", migrations.join(", "));
