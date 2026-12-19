// Ambiente de teste compartilhado pelas suítes da API de avaliações (D1 simulado com node:sqlite).
import {createD1} from "./d1-sqlite.mjs";
import {assessments} from "../../worker/assessments-preview.mjs";
import {resetAssessmentSchemaCache} from "../../worker/assessment-schema.mjs";

export const ORIGIN = "https://ebd-manager-d1-preview.rochadalton00.workers.dev";
export const uuid = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
export const IG_A = uuid(1), IG_B = uuid(2), C1 = uuid(11), C2 = uuid(12), CB = uuid(13), TRI = uuid(21), AULA2 = uuid(31);
const b64url = bytes => Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const digest = async s => b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));
const PEOPLE = {
 adminA: [IG_A, "ADMIN", null], superA: [IG_A, "SUPERINTENDENTE", null], prof1: [IG_A, "PROFESSOR", C1],
 prof2: [IG_A, "PROFESSOR", null], aluno1: [IG_A, "ALUNO", C1], aluno2: [IG_A, "ALUNO", C2],
 pastorA: [IG_A, "PASTOR", null], adminB: [IG_B, "ADMIN", null], alunoB: [IG_B, "ALUNO", CB]
};

export async function setup(extraEnv = {}) {
 resetAssessmentSchemaCache();
 const {db, DB} = createD1(["0001_core.sql", "0004_lessons.sql"]);
 db.exec(`INSERT INTO igrejas(id,nome) VALUES ('${IG_A}','Igreja A'),('${IG_B}','Igreja B');
 INSERT INTO classes(id,igreja_id,nome,codigo_acesso) VALUES ('${C1}','${IG_A}','Adultos','10000001'),('${C2}','${IG_A}','Jovens','10000002'),('${CB}','${IG_B}','Classe B','10000003');
 INSERT INTO trimestres(id,igreja_id,numero,ano,ativo) VALUES ('${TRI}','${IG_A}',4,2026,1);`);
 const tokens = {}, ids = {};
 let n = 100;
 for (const [name, [church, perfil, classe]] of Object.entries(PEOPLE)) {
  const u = "u-" + name, p = uuid(++n), token = (name + "x".repeat(43)).slice(0, 43);
  db.prepare("INSERT INTO usuarios(id,email,nome,ativo) VALUES (?,?,?,1)").run(u, name + "@t", name);
  db.prepare("INSERT INTO sessoes(id,usuario_id,token_hash,expira_em) VALUES (?,?,?,?)").run("s-" + name, u, await digest(token), "2999-01-01T00:00:00.000Z");
  db.prepare("INSERT INTO pessoas(id,user_id,igreja_id,classe_id,nome,email,perfil,status) VALUES (?,?,?,?,?,?,?,'ATIVO')").run(p, u, church, classe, name, name + "@t", perfil);
  tokens[name] = token; ids[name] = p;
 }
 db.prepare("INSERT INTO aulas(id,trimestre_id,classe_id,numero,titulo,data,professor_id) VALUES (?,?,?,1,'Aula','2026-12-20',?)").run(AULA2, TRI, C2, ids.prof2);
 const env = {DB, ...extraEnv};
 // Requisição sem conversão para JSON (arquivos binários e respostas que não são JSON).
 const raw = async (who, method, path, body, headers = {}) => {
  const h = new Headers(headers);
  if (who) h.set("Cookie", [h.get("Cookie"), "__Host-ebd_session=" + tokens[who]].filter(Boolean).join("; "));
  if (method !== "GET" && !h.has("Origin")) h.set("Origin", ORIGIN);
  return assessments(new Request(ORIGIN + path, {method, headers: h, body}), env);
 };
 const call = async (who, method, path, body, headers = {}) => {
  const h = new Headers(headers);
  if (who) h.set("Cookie", "__Host-ebd_session=" + tokens[who]);
  if (method !== "GET" && !h.has("Origin")) h.set("Origin", ORIGIN);
  if (body !== undefined) h.set("Content-Type", "application/json");
  const res = await assessments(new Request(ORIGIN + path, {method, headers: h, body: body === undefined ? undefined : JSON.stringify(body)}), env);
  return {status: res.status, body: await res.json()};
 };
 return {db, DB, env, call, raw, ids};
}

export const newAssessment = (extra = {}) => ({titulo: "Avaliação do 4º trimestre", classes: [C1], duracao_minutos: 40, ...extra});
