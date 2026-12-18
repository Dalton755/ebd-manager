// Regenera d1/migrations/0015_avaliacoes.sql a partir de worker/assessment-schema.mjs.
import {writeFileSync} from "node:fs";
import {ASSESSMENT_SCHEMA} from "../worker/assessment-schema.mjs";
const header = "-- EBD Manager: módulo de Avaliações (Missão 01; numerada 0015 porque 0014 está reservada para a integração ADVE).\n-- Não destrutiva: somente CREATE ... IF NOT EXISTS. Nenhum dado é alterado ou removido.\n-- Fonte única: worker/assessment-schema.mjs (o Worker aplica o mesmo esquema sob demanda).\n";
writeFileSync(new URL("../d1/migrations/0015_avaliacoes.sql", import.meta.url), header + ASSESSMENT_SCHEMA.join(";\n") + ";\n");
