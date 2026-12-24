// Regenera d1/migrations/0019_avaliacoes_correcao.sql a partir de worker/assessment-schema.mjs.
import {writeFileSync} from "node:fs";
import {ASSESSMENT_COLUMN_STATEMENTS_M06, ASSESSMENT_GRADING_SCHEMA} from "../worker/assessment-schema.mjs";
const header = "-- EBD Manager: Avaliações, Missão 06 (motor de correção, notas e resultados).\n-- Não destrutiva: somente ADD COLUMN (nulas ou com valor padrão) e CREATE TABLE/INDEX/TRIGGER IF NOT EXISTS. Nenhum dado é alterado ou removido.\n-- Fonte única: worker/assessment-schema.mjs (o Worker aplica as mesmas estruturas sob demanda quando faltarem).\n";
writeFileSync(new URL("../d1/migrations/0019_avaliacoes_correcao.sql", import.meta.url), header + [...ASSESSMENT_COLUMN_STATEMENTS_M06, ...ASSESSMENT_GRADING_SCHEMA].join(";\n") + ";\n");
