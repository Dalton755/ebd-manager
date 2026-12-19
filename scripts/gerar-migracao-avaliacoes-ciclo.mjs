// Regenera d1/migrations/0018_avaliacoes_ciclo.sql a partir de worker/assessment-schema.mjs.
import {writeFileSync} from "node:fs";
import {ASSESSMENT_COLUMN_STATEMENTS_M04, ASSESSMENT_LIFECYCLE_SCHEMA} from "../worker/assessment-schema.mjs";
const header = "-- EBD Manager: Avaliações, Missão 04 (gerenciamento, liberação e agendamento).\n-- Não destrutiva: somente ADD COLUMN com valor padrão, CREATE TABLE/INDEX/TRIGGER IF NOT EXISTS. Nenhum dado é alterado ou removido.\n-- Fonte única: worker/assessment-schema.mjs (o Worker aplica as mesmas estruturas sob demanda quando faltarem).\n";
writeFileSync(new URL("../d1/migrations/0018_avaliacoes_ciclo.sql", import.meta.url), header + [...ASSESSMENT_COLUMN_STATEMENTS_M04, ...ASSESSMENT_LIFECYCLE_SCHEMA].join(";\n") + ";\n");
