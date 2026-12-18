// Integração do serviço bíblico existente (worker/bible-preview.mjs) com API.Bible simulada:
// traduções ARC/ARA/NAA, cache D1 compartilhado, chamadas únicas, referências inválidas e indisponibilidade.
import test from "node:test";
import assert from "node:assert/strict";
import {createD1} from "./helpers/d1-sqlite.mjs";
import {bible} from "../worker/bible-preview.mjs";
import {ensureAssessmentSchema, resetAssessmentSchemaCache} from "../worker/assessment-schema.mjs";

const ORIGIN = "https://ebd-manager-avaliacoes-hml.example.workers.dev";
const IDS = {ARC: "3129f41d6c0103b0-01", ARA: "afc24de218ef6e38-01", NAA: "1368c5774fbd64c0-01"};
const KEY = "chave-de-teste-123";
const b64url = bytes => Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const digest = async s => b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));

// API.Bible simulada: conta as chamadas e permite simular falhas.
function fakeApi() {
 const state = {calls: [], mode: "ok", delay: 0};
 const fetchImpl = async (url, init) => {
  const u = new URL(url);
  state.calls.push(u.pathname);
  assert.equal(init.headers["api-key"], KEY, "a chave vai apenas no cabeçalho");
  if (state.delay) await new Promise(r => setTimeout(r, state.delay));
  if (state.mode === "down") throw new TypeError("fetch failed: network");
  if (state.mode === "429") return new Response("{}", {status: 429});
  if (u.pathname === "/v1/bibles") return Response.json({data: Object.values(IDS).map(id => ({id, language: {id: "por"}, name: "Bíblia " + id}))});
  const m = u.pathname.match(/^\/v1\/bibles\/([^/]+)\/verses\/GEN\.(\d+)\.(\d+)$/);
  if (!m || Number(m[3]) > 22) return new Response("{}", {status: 404});
  const [, bibleId, c, v] = m;
  const edition = Object.keys(IDS).find(k => IDS[k] === bibleId);
  return Response.json({
   data: {bibleId, copyright: "© Sociedade Bíblica do Brasil (" + edition + ")", content: [{type: "tag", name: "para", items: [
    {type: "tag", name: "verse", attrs: {number: v}, items: [{type: "text", text: v}]},
    {type: "text", text: "Faze para ti uma arca (" + edition + ")", attrs: {verseId: "GEN." + c + "." + v}}
   ]}]},
   meta: {fumsToken: "fums-" + edition}
  });
 };
 return {state, fetchImpl};
}

async function setup({key = KEY} = {}) {
 resetAssessmentSchemaCache();
 const {db, DB} = createD1(["0001_core.sql", "0004_lessons.sql", "0006_bible_cache.sql", "0007_bible_metrics.sql"]);
 db.exec("INSERT INTO igrejas(id,nome) VALUES ('ig-a','Igreja A'),('ig-b','Igreja B')");
 db.exec("INSERT INTO classes(id,igreja_id,nome,codigo_acesso) VALUES ('cl-a','ig-a','Adultos','30000001')");
 const tokens = {};
 for (const [name, church, perfil] of [["prof", "ig-a", "PROFESSOR"], ["aluno", "ig-a", "ALUNO"], ["outro", "ig-b", "ADMIN"], ["admin", "ig-a", "ADMIN"]]) {
  const token = (name + "z".repeat(43)).slice(0, 43);
  db.prepare("INSERT INTO usuarios(id,email,nome,ativo) VALUES (?,?,?,1)").run("u-" + name, name + "@t", name);
  db.prepare("INSERT INTO sessoes(id,usuario_id,token_hash,expira_em) VALUES (?,?,?,?)").run("s-" + name, "u-" + name, await digest(token), "2999-01-01T00:00:00.000Z");
  db.prepare("INSERT INTO pessoas(id,user_id,igreja_id,classe_id,nome,email,perfil,status) VALUES (?,?,?,?,?,?,?,'ATIVO')").run("p-" + name, "u-" + name, church, perfil === "ALUNO" ? "cl-a" : null, name, name + "@t", perfil);
  tokens[name] = token;
 }
 const env = {DB, ...(key ? {BIBLE_API_KEY: key} : {})};
 const passage = async (who, body) => {
  const res = await bible(new Request(ORIGIN + "/api/bible/passage", {method: "POST", headers: {Cookie: "__Host-ebd_session=" + tokens[who], Origin: ORIGIN, "Content-Type": "application/json"}, body: JSON.stringify(body)}), env);
  return {status: res.status, body: await res.json()};
 };
 return {db, DB, env, passage};
}

const GN614 = v => ({versao: v, livroCodigo: "GN", capitulo: 6, versiculoInicio: 14, versiculoFim: 14});
const originalFetch = globalThis.fetch;
const withApi = async fn => {
 const api = fakeApi();
 globalThis.fetch = api.fetchImpl;
 try { await fn(api.state); } finally { globalThis.fetch = originalFetch; }
};

test("Gênesis 6:14 nas traduções ARC, ARA e NAA", () => withApi(async api => {
 const {db, passage} = await setup();
 try {
  for (const v of ["ARC", "ARA", "NAA"]) {
   const r = await passage("prof", GN614(v));
   assert.equal(r.status, 200, JSON.stringify(r.body));
   assert.equal(r.body.versao, v);
   assert.deepEqual(r.body.versos.map(x => x.numero), [14]);
   assert.match(r.body.versos[0].texto, new RegExp("\\(" + v + "\\)"));
   assert.match(r.body.credito, /Sociedade Bíblica/);
   assert.equal(r.body.source, "api");
  }
  assert.equal(api.calls.filter(p => p === "/v1/bibles").length, 1, "catálogo consultado uma vez e guardado");
  assert.equal(api.calls.filter(p => p.includes("/verses/")).length, 3);
  assert.equal(db.prepare("SELECT count(*) n FROM biblia_cache").get().n, 4, "catálogo + 3 passagens no D1");
  const ttl = db.prepare("SELECT max(expira_em) e FROM biblia_cache WHERE chave LIKE '%/passages/%'").get().e - Date.now();
  assert.ok(ttl > 13.9 * 86400000 && ttl <= 14 * 86400000, "TTL de 14 dias preservado");
  assert.ok(!JSON.stringify(db.prepare("SELECT chave FROM biblia_cache").all()).includes(KEY), "a chave não é gravada no cache");
 } finally { db.close(); }
}));

test("repetição e outro usuário reaproveitam o cache sem nova chamada", () => withApi(async api => {
 const {db, passage} = await setup();
 try {
  assert.equal((await passage("prof", GN614("ARC"))).body.source, "api");
  const before = api.calls.length;
  const again = await passage("prof", GN614("ARC"));
  assert.equal(again.status, 200);
  assert.equal(again.body.source, "d1");
  const otherUser = await passage("aluno", GN614("ARC"));
  assert.equal(otherUser.body.source, "d1", "outro usuário do mesmo ambiente");
  const otherChurch = await passage("outro", GN614("ARC"));
  assert.equal(otherChurch.body.source, "d1", "passagem licenciada é compartilhada no ambiente");
  assert.equal(api.calls.length, before, "nenhuma chamada extra à API.Bible");
  const usage = db.prepare("SELECT origem,sum(consultas) n FROM biblia_uso_diario GROUP BY origem").all();
  assert.deepEqual(Object.fromEntries(usage.map(r => [r.origem, r.n])), {api: 1, d1: 3}, "métrica de uso registra a origem de cada leitura");
  assert.equal(db.prepare("SELECT sum(chamadas) n FROM biblia_api_diario WHERE tipo='passagem'").get().n, 1, "consumo de chamadas de passagem: 1");
 } finally { db.close(); }
}));

test("consultas simultâneas da mesma passagem geram uma única chamada", () => withApi(async api => {
 const {db, passage} = await setup();
 try {
  await passage("prof", GN614("ARA")); // aquece o catálogo
  api.calls.length = 0;
  api.delay = 30;
  const results = await Promise.all([passage("prof", GN614("NAA")), passage("aluno", GN614("NAA")), passage("outro", GN614("NAA"))]);
  assert.ok(results.every(r => r.status === 200 && r.body.versos[0].numero === 14));
  assert.equal(api.calls.filter(p => p.includes("/verses/")).length, 1);
 } finally { db.close(); }
}));

test("referências inválidas são recusadas sem chamar a API", () => withApi(async api => {
 const {db, passage} = await setup();
 try {
  for (const body of [
   {...GN614("ARC"), livroCodigo: "XX"}, {...GN614("KJV")}, {...GN614("ARC"), capitulo: 0}, {...GN614("ARC"), capitulo: 151},
   {...GN614("ARC"), versiculoInicio: 5, versiculoFim: 2}, {...GN614("ARC"), versiculoFim: 201}, {versao: "ARC"}
  ]) assert.equal((await passage("prof", body)).status, 400, JSON.stringify(body));
  assert.equal(api.calls.length, 0);
  const missing = await passage("prof", {...GN614("ARC"), versiculoInicio: 99, versiculoFim: 99});
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error, "Versículo não encontrado nesta edição.");
  assert.equal(db.prepare("SELECT count(*) n FROM biblia_cache WHERE chave LIKE '%.99-99'").get().n, 0, "falha não é guardada no cache");
 } finally { db.close(); }
}));

test("indisponibilidade da API, limite e chave ausente retornam mensagem amigável", () => withApi(async api => {
 const {db, passage} = await setup();
 try {
  api.mode = "down";
  const down = await passage("prof", GN614("ARC"));
  assert.equal(down.status, 503);
  assert.equal(down.body.error, "Não foi possível consultar o texto bíblico.");
  assert.equal(db.prepare("SELECT count(*) n FROM biblia_cache").get().n, 0);
  api.mode = "429";
  assert.equal((await passage("prof", GN614("ARC"))).body.error, "Limite de consultas da API.Bible atingido.");
  api.mode = "ok";
  const back = await passage("prof", GN614("ARC"));
  assert.equal(back.status, 200, "volta a funcionar quando a API se recupera");
  // Já guardada: continua disponível mesmo com a API fora do ar
  api.mode = "down";
  assert.equal((await passage("aluno", GN614("ARC"))).body.source, "d1");
 } finally { db.close(); }
 const noKey = await setup({key: null});
 try {
  const r = await noKey.passage("prof", GN614("ARC"));
  assert.equal(r.status, 503);
  assert.equal(r.body.error, "API.Bible não configurada.");
 } finally { noKey.db.close(); }
}));

test("aluno em avaliação com leitor bloqueado não consulta passagens", () => withApi(async () => {
 const {db, DB, passage} = await setup();
 try {
  await ensureAssessmentSchema({DB});
  const now = new Date().toISOString();
  db.prepare("INSERT INTO avaliacoes(id,igreja_id,titulo,status,permite_biblia,criado_por,atualizado_por,created_at,updated_at) VALUES ('av1','ig-a','Prova sem Bíblia','LIBERADA',0,'p-prof','p-prof',?,?)").run(now, now);
  db.prepare("INSERT INTO avaliacoes(id,igreja_id,titulo,status,permite_biblia,criado_por,atualizado_por,created_at,updated_at) VALUES ('av2','ig-a','Prova com Bíblia','LIBERADA',1,'p-prof','p-prof',?,?)").run(now, now);
  db.prepare("INSERT INTO avaliacao_tentativas(id,igreja_id,avaliacao_id,pessoa_id,numero,status,iniciada_em,created_at,updated_at) VALUES ('t2','ig-a','av2','p-aluno',1,'EM_ANDAMENTO',?,?,?)").run(now, now, now);
  assert.equal((await passage("aluno", GN614("ARC"))).status, 200, "avaliação que permite a Bíblia");
  db.prepare("INSERT INTO avaliacao_tentativas(id,igreja_id,avaliacao_id,pessoa_id,numero,status,iniciada_em,created_at,updated_at) VALUES ('t1','ig-a','av1','p-aluno',1,'EM_ANDAMENTO',?,?,?)").run(now, now, now);
  const blocked = await passage("aluno", GN614("ARC"));
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.code, "biblia_bloqueada_avaliacao");
  assert.equal((await passage("prof", GN614("ARC"))).status, 200, "professor não é afetado");
  db.prepare("UPDATE avaliacao_tentativas SET status='ENVIADA',finalizada_em=? WHERE id='t1'").run(now);
  assert.equal((await passage("aluno", GN614("ARC"))).status, 200, "liberado ao finalizar a tentativa");
 } finally { db.close(); resetAssessmentSchemaCache(); }
}));
