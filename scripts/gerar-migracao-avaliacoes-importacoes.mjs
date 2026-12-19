// Regenera d1/migrations/0017_avaliacoes_importacoes.sql a partir de worker/assessment-schema.mjs.
import {writeFileSync} from "node:fs";
import {ASSESSMENT_IMPORT_SCHEMA} from "../worker/assessment-schema.mjs";
const header = "-- EBD Manager: Avaliações, Missão 03 (importação de documentos).\n-- Não destrutiva: somente CREATE TABLE/INDEX IF NOT EXISTS. Nenhum dado é alterado ou removido.\n-- Fonte única: worker/assessment-schema.mjs (o Worker cria a mesma tabela sob demanda quando faltar).\n";
writeFileSync(new URL("../d1/migrations/0017_avaliacoes_importacoes.sql", import.meta.url), header + ASSESSMENT_IMPORT_SCHEMA.join(";\n") + ";\n");
