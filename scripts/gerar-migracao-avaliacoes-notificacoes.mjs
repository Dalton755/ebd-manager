// Regenera d1/migrations/0021_avaliacoes_notificacoes.sql a partir de worker/assessment-schema.mjs.
import {writeFileSync} from "node:fs";
import {ASSESSMENT_COLUMN_STATEMENTS_M08, ASSESSMENT_AUTOMATION_SCHEMA, NOTIFICATION_SUPPORT_SCHEMA, ASSESSMENT_CLASS_BACKFILL} from "../worker/assessment-schema.mjs";
const header = "-- EBD Manager: Avaliações, Missão 08 (notificações, automações e histórico de classes).\n"
 + "-- Não destrutiva: ADD COLUMN com padrão, CREATE TABLE/INDEX IF NOT EXISTS e preenchimento de colunas novas ainda nulas.\n"
 + "-- Nenhum dado existente é alterado ou removido. As colunas p256dh/auth de push_dispositivos são garantidas pelo Worker\n"
 + "-- (verificação PRAGMA), porque o banco de produção já as possui e um ADD COLUMN repetido falharia.\n"
 + "-- Fonte única: worker/assessment-schema.mjs.\n";
writeFileSync(new URL("../d1/migrations/0021_avaliacoes_notificacoes.sql", import.meta.url), header + [...ASSESSMENT_COLUMN_STATEMENTS_M08, ...ASSESSMENT_AUTOMATION_SCHEMA, ...NOTIFICATION_SUPPORT_SCHEMA, ...ASSESSMENT_CLASS_BACKFILL].join(";\n") + ";\n");
