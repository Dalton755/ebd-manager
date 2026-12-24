// Regenera d1/migrations/0020_avaliacoes_analises.sql a partir de worker/assessment-schema.mjs.
import {writeFileSync} from "node:fs";
import {ASSESSMENT_COLUMN_STATEMENTS_M07, ASSESSMENT_ANALYTICS_INDEXES} from "../worker/assessment-schema.mjs";
const header = "-- EBD Manager: Avaliações, Missão 07 (inteligência pedagógica, ranking e relatórios).\n-- Não destrutiva: somente ADD COLUMN com valor padrão e CREATE INDEX IF NOT EXISTS. Nenhum dado é alterado ou removido.\n-- Fonte única: worker/assessment-schema.mjs (o Worker aplica as mesmas estruturas sob demanda quando faltarem).\n";
writeFileSync(new URL("../d1/migrations/0020_avaliacoes_analises.sql", import.meta.url), header + [...ASSESSMENT_COLUMN_STATEMENTS_M07, ...ASSESSMENT_ANALYTICS_INDEXES].join(";\n") + ";\n");
