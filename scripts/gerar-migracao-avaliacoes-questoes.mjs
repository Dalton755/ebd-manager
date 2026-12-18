// Regenera d1/migrations/0016_avaliacoes_questoes.sql a partir de worker/assessment-schema.mjs.
import {writeFileSync} from "node:fs";
import {ASSESSMENT_COLUMN_STATEMENTS, ASSESSMENT_INDEXES_M02} from "../worker/assessment-schema.mjs";
const header = "-- EBD Manager: Avaliações, Missão 02 (editor de questões e banco de questões).\n-- Não destrutiva: somente ADD COLUMN com valor padrão e CREATE INDEX IF NOT EXISTS. Nenhum dado é alterado ou removido.\n-- Fonte única: worker/assessment-schema.mjs (o Worker aplica as mesmas colunas sob demanda quando faltarem).\n";
writeFileSync(new URL("../d1/migrations/0016_avaliacoes_questoes.sql", import.meta.url), header + [...ASSESSMENT_COLUMN_STATEMENTS, ...ASSESSMENT_INDEXES_M02].join(";\n") + ";\n");
