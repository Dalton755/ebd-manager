// Testes de integração e segurança da API /api/avaliacoes sobre um D1 simulado (node:sqlite).
import test from "node:test";
import assert from "node:assert/strict";
import {createD1} from "./helpers/d1-sqlite.mjs";
import {assessments} from "../worker/assessments-preview.mjs";
import {resetAssessmentSchemaCache} from "../worker/assessment-schema.mjs";

const ORIGIN = "https://ebd-manager-d1-preview.rochadalton00.workers.dev";
const uuid = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const IG_A = uuid(1), IG_B = uuid(2), C1 = uuid(11), C2 = uuid(12), CB = uuid(13), TRI = uuid(21), AULA2 = uuid(31);
const b64url = bytes => Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const digest = async s => b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));
const PEOPLE = {
 adminA: [IG_A, "ADMIN", null], superA: [IG_A, "SUPERINTENDENTE", null], prof1: [IG_A, "PROFESSOR", C1],
 prof2: [IG_A, "PROFESSOR", null], aluno1: [IG_A, "ALUNO", C1], aluno2: [IG_A, "ALUNO", C2],
 pastorA: [IG_A, "PASTOR", null], adminB: [IG_B, "ADMIN", null], alunoB: [IG_B, "ALUNO", CB]
};

async function setup() {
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
 const call = async (who, method, path, body, headers = {}) => {
  const h = new Headers(headers);
  if (who) h.set("Cookie", "__Host-ebd_session=" + tokens[who]);
  if (method !== "GET" && !h.has("Origin")) h.set("Origin", ORIGIN);
  if (body !== undefined) h.set("Content-Type", "application/json");
  const res = await assessments(new Request(ORIGIN + path, {method, headers: h, body: body === undefined ? undefined : JSON.stringify(body)}), {DB});
  return {status: res.status, body: await res.json()};
 };
 return {db, DB, call, ids};
}

const newAssessment = (extra = {}) => ({titulo: "Avaliação do 4º trimestre", classes: [C1], duracao_minutos: 40, ...extra});

test("autenticação, origem e perfis sem acesso são barrados", async () => {
 const {db, call} = await setup();
 try {
  assert.equal((await call(null, "GET", "/api/avaliacoes")).status, 401);
  assert.equal((await call("pastorA", "GET", "/api/avaliacoes")).status, 403);
  assert.equal((await call("prof1", "POST", "/api/avaliacoes", newAssessment(), {Origin: "https://malicioso.example"})).status, 403);
  assert.equal((await call("aluno1", "POST", "/api/avaliacoes", newAssessment())).status, 403);
 } finally { db.close(); }
});

test("escopo e menu retornados conforme o perfil", async () => {
 const {db, call} = await setup();
 try {
  const prof1 = (await call("prof1", "GET", "/api/avaliacoes/escopo")).body;
  assert.deepEqual(prof1.classes.map(c => c.id), [C1]);
  const prof2 = (await call("prof2", "GET", "/api/avaliacoes/escopo")).body;
  assert.deepEqual(prof2.classes.map(c => c.id), [C2], "professor escalado em aula da classe");
  const sup = (await call("superA", "GET", "/api/avaliacoes/escopo")).body;
  assert.equal(sup.classes.length, 2);
  assert.equal(sup.trimestres.length, 1);
  const aluno = (await call("aluno1", "GET", "/api/avaliacoes/escopo")).body;
  assert.equal(aluno.capacidades.criar, false);
  assert.deepEqual(aluno.menu.map(m => m.chave), ["disponiveis", "calendario", "andamento", "resultados", "notificacoes", "historico"]);
 } finally { db.close(); }
});

test("professor cria avaliação somente para suas classes, com auditoria", async () => {
 const {db, call} = await setup();
 try {
  const created = await call("prof1", "POST", "/api/avaliacoes", newAssessment({trimestre_id: TRI}));
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.status, "RASCUNHO");
  assert.equal(created.body.versao, 1);
  assert.equal(created.body.pode_editar, true);
  assert.deepEqual(created.body.classes, [{id: C1, nome: "Adultos"}]);
  assert.equal(db.prepare("SELECT tipo FROM avaliacao_eventos WHERE avaliacao_id=?").get(created.body.id).tipo, "CRIADA");
  assert.equal((await call("prof1", "POST", "/api/avaliacoes", newAssessment({classes: [C2]}))).status, 400, "classe de outro professor");
  assert.equal((await call("prof1", "POST", "/api/avaliacoes", newAssessment({classes: [CB]}))).status, 400, "classe de outra igreja");
  assert.equal((await call("prof1", "POST", "/api/avaliacoes", newAssessment({aula_id: AULA2}))).status, 400, "aula de outra classe");
  assert.equal((await call("prof1", "POST", "/api/avaliacoes", newAssessment({titulo: "x"}))).status, 400);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacoes").get().n, 1);
 } finally { db.close(); }
});

test("criação é idempotente com Idempotency-Key (envio duplicado)", async () => {
 const {db, call} = await setup();
 try {
  const headers = {"Idempotency-Key": "chave-duplicada-123"};
  const [a, b] = await Promise.all([call("prof1", "POST", "/api/avaliacoes", newAssessment(), headers), call("prof1", "POST", "/api/avaliacoes", newAssessment(), headers)]);
  assert.equal(a.body.id, b.body.id);
  assert.deepEqual([a.status, b.status].sort(), [200, 201]);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacoes").get().n, 1);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_classes").get().n, 1);
 } finally { db.close(); }
});

test("isolamento entre igrejas e restrição entre classes", async () => {
 const {db, call} = await setup();
 try {
  const {body} = await call("prof1", "POST", "/api/avaliacoes", newAssessment());
  assert.equal((await call("adminB", "GET", "/api/avaliacoes/" + body.id)).status, 404);
  assert.equal((await call("adminB", "GET", "/api/avaliacoes")).body.items.length, 0);
  assert.equal((await call("adminB", "PATCH", "/api/avaliacoes/" + body.id, {versao: 1, titulo: "Invasão"})).status, 404);
  assert.equal((await call("prof2", "GET", "/api/avaliacoes/" + body.id)).status, 404);
  assert.equal((await call("prof2", "GET", "/api/avaliacoes")).body.items.length, 0);
  assert.equal((await call("prof2", "PATCH", "/api/avaliacoes/" + body.id, {versao: 1, titulo: "Alterada"})).status, 404);
  assert.equal((await call("superA", "GET", "/api/avaliacoes")).body.items.length, 1);
  assert.equal((await call("adminA", "GET", "/api/avaliacoes/" + body.id)).body.pode_editar, true);
  assert.equal((await call("adminA", "GET", "/api/avaliacoes/eventos")).status, 404);
 } finally { db.close(); }
});

test("aluno vê apenas avaliações liberadas da própria classe, sem gabarito", async () => {
 const {db, call, ids} = await setup();
 try {
  const {body} = await call("prof1", "POST", "/api/avaliacoes", newAssessment());
  assert.equal((await call("aluno1", "GET", "/api/avaliacoes")).body.items.length, 0, "rascunho oculto");
  assert.equal((await call("aluno1", "GET", "/api/avaliacoes/" + body.id)).status, 404);
  db.prepare("UPDATE avaliacoes SET status='LIBERADA' WHERE id=?").run(body.id);
  db.prepare("INSERT INTO avaliacao_questoes(id,igreja_id,avaliacao_id,tipo,enunciado,resposta_esperada,explicacao,criado_por,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)").run("q1", IG_A, body.id, "MULTIPLA_UMA", "Quem construiu a arca?", "Noé", "Gênesis 6", ids.prof1, "x", "x");
  db.prepare("INSERT INTO avaliacao_alternativas(id,igreja_id,questao_id,texto,correta,created_at) VALUES ('alt1',?,'q1','Noé',1,'x')").run(IG_A);
  const list = await call("aluno1", "GET", "/api/avaliacoes");
  assert.equal(list.body.items.length, 1);
  const detail = await call("aluno1", "GET", "/api/avaliacoes/" + body.id);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.total_questoes, 1);
  assert.equal(detail.body.professor, "prof1");
  const raw = JSON.stringify([list.body, detail.body]);
  for (const leak of ["Noé", "Gênesis 6", "correta", "resposta_esperada", "criado_por", "versao"]) assert.equal(raw.includes(leak), false, "vazamento: " + leak);
  assert.equal((await call("aluno2", "GET", "/api/avaliacoes/" + body.id)).status, 404, "outra classe");
  assert.equal((await call("alunoB", "GET", "/api/avaliacoes/" + body.id)).status, 404, "outra igreja");
  assert.equal((await call("aluno1", "GET", "/api/avaliacoes/" + body.id + "/eventos")).status, 403);
  assert.equal((await call("aluno1", "PATCH", "/api/avaliacoes/" + body.id, {versao: 1})).status, 403);
  assert.equal((await call("aluno1", "GET", "/api/avaliacoes?status=RASCUNHO")).body.items.length, 0);
 } finally { db.close(); }
});

test("controle de concorrência e auditoria nas alterações", async () => {
 const {db, call} = await setup();
 try {
  const {body} = await call("prof1", "POST", "/api/avaliacoes", newAssessment());
  const stale = await call("prof1", "PATCH", "/api/avaliacoes/" + body.id, {versao: 7, titulo: "Nova"});
  assert.equal(stale.status, 409);
  assert.equal(stale.body.versao_atual, 1);
  assert.equal((await call("prof1", "PATCH", "/api/avaliacoes/" + body.id, {titulo: "Sem versão"})).status, 400);
  const [x, y] = await Promise.all([
   call("superA", "PATCH", "/api/avaliacoes/" + body.id, {versao: 1, titulo: "Versão do superintendente", classes: [C1, C2]}),
   call("adminA", "PATCH", "/api/avaliacoes/" + body.id, {versao: 1, titulo: "Versão do administrador"})
  ]);
  assert.deepEqual([x.status, y.status].sort(), [200, 409]);
  const row = db.prepare("SELECT titulo,versao FROM avaliacoes WHERE id=?").get(body.id);
  assert.equal(row.versao, 2);
  const classes = db.prepare("SELECT count(*) n FROM avaliacao_classes WHERE avaliacao_id=?").get(body.id).n;
  assert.equal(classes, row.titulo === "Versão do superintendente" ? 2 : 1, "classes coerentes com a alteração vencedora");
  const events = (await call("adminA", "GET", "/api/avaliacoes/" + body.id + "/eventos")).body.items.map(e => e.tipo);
  assert.deepEqual(events.sort(), ["ATUALIZADA", "CRIADA"]);
 } finally { db.close(); }
});

test("professor não altera avaliação ampliada para classe de outro professor; arquivamento", async () => {
 const {db, call} = await setup();
 try {
  const {body} = await call("prof1", "POST", "/api/avaliacoes", newAssessment());
  const sup = await call("superA", "PATCH", "/api/avaliacoes/" + body.id, {versao: 1, classes: [C1, C2]});
  assert.equal(sup.status, 200);
  const view = await call("prof1", "GET", "/api/avaliacoes/" + body.id);
  assert.equal(view.body.pode_editar, false);
  assert.equal((await call("prof1", "PATCH", "/api/avaliacoes/" + body.id, {versao: 2, titulo: "Tentativa"})).status, 403);
  assert.equal((await call("prof2", "GET", "/api/avaliacoes/" + body.id)).status, 200, "professor da classe adicionada consulta");
  db.prepare("UPDATE avaliacoes SET status='LIBERADA' WHERE id=?").run(body.id);
  assert.equal((await call("superA", "PATCH", "/api/avaliacoes/" + body.id, {versao: 2, titulo: "Depois de liberada"})).status, 409);
  assert.equal((await call("superA", "POST", "/api/avaliacoes/" + body.id + "/arquivar", {versao: 2})).status, 409, "liberada precisa ser encerrada");
  db.prepare("UPDATE avaliacoes SET status='ENCERRADA' WHERE id=?").run(body.id);
  const archived = await call("superA", "POST", "/api/avaliacoes/" + body.id + "/arquivar", {versao: 2});
  assert.equal(archived.status, 200);
  assert.equal(archived.body.status, "ARQUIVADA");
  assert.equal((await call("superA", "GET", "/api/avaliacoes")).body.items.length, 0, "arquivadas fora da lista padrão");
  assert.equal((await call("superA", "GET", "/api/avaliacoes?status=ARQUIVADA")).body.items.length, 1);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacoes").get().n, 1, "nada é apagado");
 } finally { db.close(); }
});

test("entradas maliciosas não quebram a API", async () => {
 const {db, call} = await setup();
 try {
  assert.equal((await call("adminA", "GET", "/api/avaliacoes/' OR 1=1 --")).status, 400);
  assert.equal((await call("adminA", "GET", "/api/avaliacoes?status=RASCUNHO'--")).status, 400);
  assert.equal((await call("adminA", "GET", "/api/avaliacoes?classe_id=x%27--")).status, 400);
  assert.equal((await call("adminA", "GET", "/api/avaliacoes?classe_id=" + "a".repeat(65))).status, 400);
  assert.equal((await call("adminA", "POST", "/api/avaliacoes", [1, 2])).status, 400);
  assert.equal((await call("adminA", "POST", "/api/avaliacoes", newAssessment(), {"Idempotency-Key": "curta"})).status, 400);
  const created = await call("adminA", "POST", "/api/avaliacoes", newAssessment({titulo: "<script>alert(1)</script>"}));
  assert.equal(created.status, 201);
  assert.equal(created.body.titulo, "<script>alert(1)</script>", "armazenado como texto; React escapa na renderização");
 } finally { db.close(); }
});

test("alteração concorrente entre a leitura e a gravação não aplica classes nem auditoria parciais", async () => {
 const {db, DB, call} = await setup();
 try {
  const {body} = await call("adminA", "POST", "/api/avaliacoes", newAssessment());
  const original = DB.batch;
  DB.batch = async statements => { db.prepare("UPDATE avaliacoes SET versao=versao+1 WHERE id=?").run(body.id); DB.batch = original; return original(statements); };
  const res = await call("adminA", "PATCH", "/api/avaliacoes/" + body.id, {versao: 1, titulo: "Perdeu a corrida", classes: [C2]});
  assert.equal(res.status, 409);
  assert.deepEqual(db.prepare("SELECT classe_id FROM avaliacao_classes WHERE avaliacao_id=?").all(body.id).map(r => r.classe_id), [C1]);
  assert.equal(db.prepare("SELECT titulo FROM avaliacoes WHERE id=?").get(body.id).titulo, "Avaliação do 4º trimestre");
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_eventos WHERE tipo='ATUALIZADA'").get().n, 0);
 } finally { db.close(); }
});
