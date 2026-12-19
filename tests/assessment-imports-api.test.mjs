// Missão 03: API de importação de documentos (D1 simulado com node:sqlite e R2 em memória).
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {setup, newAssessment, IG_A, TRI} from "./helpers/assessment-fixture.mjs";
import {googleDocToText, googleDocId} from "../worker/google-docs-text.mjs";

const fixture = name => readFileSync(new URL("./fixtures/importacao/" + name, import.meta.url));
const PDF = "application/pdf";
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

function memoryR2() {
 const store = new Map();
 return {
  store,
  async put(key, bytes, opts) { store.set(key, {bytes: new Uint8Array(bytes), opts}); },
  async get(key) { const o = store.get(key); return o ? {body: new Blob([o.bytes]).stream(), httpMetadata: o.opts?.httpMetadata} : null; },
  async delete(key) { store.delete(key); }
 };
}

async function world(extra = {}) {
 const MEDIA = memoryR2();
 const w = await setup({MEDIA, ...extra});
 const upload = (who, name, bytes, type, headers = {}) => w.raw(who, "POST", "/api/avaliacoes/importacoes", bytes, {"Content-Type": type, "X-File-Name": encodeURIComponent(name), ...headers})
  .then(async r => ({status: r.status, body: await r.json()}));
 const text = (who, texto, headers) => w.call(who, "POST", "/api/avaliacoes/importacoes", {origem: "TEXTO", nome: "Prova colada", texto}, headers);
 return {...w, MEDIA, upload, text};
}

const MC = {tipo: "MULTIPLA_UMA", enunciado: "Quem construiu a arca?", pontuacao: 1, referencia_biblica: "Gênesis 6:14", alternativas: [{texto: "Moisés", correta: false}, {texto: "Noé", correta: true}]};
const VF = {tipo: "VERDADEIRO_FALSO", enunciado: "Jonas foi engolido por um grande peixe.", pontuacao: 1, alternativas: [{texto: "Verdadeiro", correta: true}, {texto: "Falso", correta: false}]};
const OPEN = {tipo: "DISCURSIVA", enunciado: "Explique João 3:16.", pontuacao: 2, resposta_esperada: null};
const NO_KEY = {tipo: "MULTIPLA_UMA", enunciado: "Sem gabarito definido?", alternativas: [{texto: "Sim", correta: false}, {texto: "Não", correta: false}]};

test("importação por texto: permissões por perfil e isolamento entre igrejas", async () => {
 const w = await world();
 try {
  const r = await w.text("prof1", "1. Quem construiu a arca?\nA) Moisés\nB) Noé");
  assert.equal(r.status, 201);
  const imp = r.body.importacao;
  assert.equal(imp.origem, "TEXTO"); assert.equal(imp.status, "RASCUNHO"); assert.match(imp.texto_extraido, /arca/);
  assert.equal((await w.text("aluno1", "1. x")).status, 403);
  assert.equal((await w.text("pastorA", "1. x")).status, 403);
  assert.equal((await w.call("aluno1", "GET", "/api/avaliacoes/importacoes/" + imp.id)).status, 403, "aluno não vê texto com gabarito");
  assert.equal((await w.call("prof2", "GET", "/api/avaliacoes/importacoes/" + imp.id)).status, 404, "outro professor não vê");
  assert.equal((await w.call("adminB", "GET", "/api/avaliacoes/importacoes/" + imp.id)).status, 404, "outra igreja não vê");
  assert.equal((await w.call("adminA", "GET", "/api/avaliacoes/importacoes/" + imp.id)).status, 200);
  const histProf2 = await w.call("prof2", "GET", "/api/avaliacoes/importacoes");
  assert.equal(histProf2.body.items.length, 0);
  const histAdmin = await w.call("adminA", "GET", "/api/avaliacoes/importacoes");
  assert.equal(histAdmin.body.items.length, 1);
  assert.equal(histAdmin.body.items[0].criador_nome, "prof1");
  assert.equal(histAdmin.body.limites.max_bytes, 10 * 1024 * 1024);
  assert.equal((await w.call("adminB", "GET", "/api/avaliacoes/importacoes")).body.items.length, 0);
  assert.equal((await w.text("prof1", "   ")).status, 400);
  assert.equal((await w.text("prof1", "x".repeat(200001))).status, 413);
  const bad = await w.call("prof1", "POST", "/api/avaliacoes/importacoes", {origem: "TEXTO", texto: "1. x"}, {Origin: "https://evil.example"});
  assert.equal(bad.status, 403, "origem inválida");
 } finally { w.db.close(); }
});

test("envio de PDF guarda no R2 uma vez por igreja, avisa duplicidade e respeita a chave de idempotência", async () => {
 const w = await world();
 try {
  const pdf = fixture("prova-objetiva.pdf");
  const a = await w.upload("prof1", "Prova Patriarcas.pdf", pdf, PDF, {"Idempotency-Key": "upload-aaaa-1"});
  assert.equal(a.status, 201);
  assert.equal(a.body.importacao.origem, "PDF");
  assert.equal(a.body.importacao.documento.tamanho_bytes, pdf.length);
  assert.equal(a.body.anteriores.length, 0);
  assert.equal(w.MEDIA.store.size, 1);
  const [key] = w.MEDIA.store.keys();
  assert.match(key, new RegExp("^avaliacoes/importacoes/" + IG_A + "/[0-9a-f]{64}\\.pdf$"));
  const again = await w.upload("prof1", "Prova Patriarcas.pdf", pdf, PDF, {"Idempotency-Key": "upload-aaaa-1"});
  assert.equal(again.status, 200); assert.equal(again.body.repetida, true); assert.equal(again.body.importacao.id, a.body.importacao.id);
  const dup = await w.upload("prof1", "copia.pdf", pdf, PDF, {"Idempotency-Key": "upload-aaaa-2"});
  assert.equal(dup.status, 201);
  assert.notEqual(dup.body.importacao.id, a.body.importacao.id);
  assert.equal(dup.body.importacao.documento.id, a.body.importacao.documento.id, "mesmo documento reaproveitado");
  assert.equal(dup.body.anteriores.length, 1, "aviso de importação anterior do mesmo arquivo");
  assert.equal(w.MEDIA.store.size, 1, "sem armazenamento duplicado");
  assert.equal(w.db.prepare("SELECT count(*) n FROM avaliacao_documentos").get().n, 1);
  const other = await w.upload("adminB", "Prova.pdf", pdf, PDF);
  assert.equal(other.status, 201);
  assert.equal(other.body.anteriores.length, 0, "outra igreja não vê importações da igreja A");
  assert.equal(w.MEDIA.store.size, 2, "cada igreja tem seu próprio original");
  const events = w.db.prepare("SELECT tipo FROM avaliacao_eventos WHERE tipo='IMPORTACAO_INICIADA'").all();
  assert.equal(events.length, 3);
 } finally { w.db.close(); }
});

test("arquivos inválidos, grandes, com macros ou scripts são recusados", async () => {
 const w = await world({IMPORT_MAX_BYTES: String(64 * 1024)});
 try {
  const pdf = fixture("prova-objetiva.pdf");
  assert.equal((await w.upload("prof1", "programa.exe", pdf, "application/octet-stream")).status, 415);
  assert.equal((await w.upload("prof1", "prova.pdf", pdf, "text/html")).status, 415, "MIME diferente da extensão");
  assert.equal((await w.upload("prof1", "prova.docx", pdf, PDF)).status, 415);
  const fake = await w.upload("prof1", "falso.pdf", fixture("arquivo-invalido.pdf"), PDF);
  assert.equal(fake.status, 422); assert.equal(fake.body.code, "conteudo_invalido");
  const big = await w.upload("prof1", "grande.pdf", new Uint8Array(70 * 1024), PDF);
  assert.equal(big.status, 413); assert.equal(big.body.code, "arquivo_grande");
  assert.equal((await w.upload("prof1", "vazio.pdf", new Uint8Array(0), PDF)).status, 400);
  const js = Buffer.concat([pdf.subarray(0, pdf.length - 6), Buffer.from("\n<< /S /JavaScript /JS (app.alert(1)) >>\n%%EOF\n")]);
  const script = await w.upload("prof1", "script.pdf", js, PDF);
  assert.equal(script.status, 422); assert.match(script.body.error, /JavaScript/); assert.equal(script.body.motivo, "pdf_javascript");
  const macro = await w.upload("prof1", "macro.docx", fixture("prova-com-macro.docx"), DOCX);
  assert.equal(macro.status, 422); assert.match(macro.body.error, /macros/);
  const html = await w.upload("prof1", "pagina.docx", Buffer.from("<html><script>alert(1)</script></html>"), DOCX);
  assert.equal(html.status, 422);
  const docx = await w.upload("prof1", "Prova Moisés.docx", fixture("prova-revista.docx"), DOCX);
  assert.equal(docx.status, 201); assert.equal(docx.body.importacao.origem, "DOCX");
  assert.equal(w.MEDIA.store.size, 1, "nada dos arquivos recusados foi guardado");
  assert.equal(w.db.prepare("SELECT count(*) n FROM avaliacao_importacoes").get().n, 1);
 } finally { w.db.close(); }
});

test("sem R2 conectado, arquivos são recusados com orientação e o texto continua funcionando", async () => {
 const w = await setup();
 try {
  const r = await w.raw("prof1", "POST", "/api/avaliacoes/importacoes", fixture("prova-objetiva.pdf"), {"Content-Type": PDF, "X-File-Name": "p.pdf"});
  assert.equal(r.status, 503);
  assert.equal((await w.call("prof1", "POST", "/api/avaliacoes/importacoes", {origem: "TEXTO", texto: "1. Pergunta?"})).status, 201);
 } finally { w.db.close(); }
});

test("rascunho da revisão, PDF escaneado e cancelamento", async () => {
 const w = await world();
 try {
  const up = await w.upload("prof1", "escaneada.pdf", fixture("prova-escaneada.pdf"), PDF);
  assert.equal(up.status, 201);
  const id = up.body.importacao.id;
  const scanned = await w.call("prof1", "PATCH", "/api/avaliacoes/importacoes/" + id, {status_extracao: "SEM_TEXTO", mensagem_extracao: "PDF sem camada de texto"});
  assert.equal(scanned.status, 200); assert.equal(scanned.body.importacao.documento.status_extracao, "SEM_TEXTO");
  const saved = await w.call("prof1", "PATCH", "/api/avaliacoes/importacoes/" + id, {texto_extraido: "1. Digitado à mão?", rascunho: {etapa: 4, questoes: [MC]}, questoes_identificadas: 1});
  assert.equal(saved.status, 200);
  assert.equal(saved.body.importacao.rascunho.etapa, 4);
  assert.equal(saved.body.importacao.questoes_identificadas, 1);
  assert.equal((await w.call("prof2", "PATCH", "/api/avaliacoes/importacoes/" + id, {questoes_identificadas: 3})).status, 404);
  assert.equal((await w.call("prof1", "PATCH", "/api/avaliacoes/importacoes/" + id, {rascunho: {x: "y".repeat(700000)}})).status, 413);
  const cancel = await w.call("prof1", "POST", "/api/avaliacoes/importacoes/" + id + "/cancelar", {});
  assert.equal(cancel.status, 200); assert.equal(cancel.body.importacao.status, "CANCELADA");
  assert.equal((await w.call("prof1", "PATCH", "/api/avaliacoes/importacoes/" + id, {questoes_identificadas: 2})).status, 409);
  assert.equal((await w.call("prof1", "POST", "/api/avaliacoes/importacoes/" + id + "/confirmar", {destino: "BANCO", questoes: [MC]})).status, 409);
  assert.equal(w.db.prepare("SELECT count(*) n FROM avaliacao_eventos WHERE tipo='IMPORTACAO_CANCELADA'").get().n, 1);
  assert.equal(w.db.prepare("SELECT rascunho_json FROM avaliacao_importacoes WHERE id=?").get(id).rascunho_json, null);
 } finally { w.db.close(); }
});

test("confirmação para o banco de questões é idempotente e liga as questões ao documento", async () => {
 const w = await world();
 try {
  const up = await w.upload("prof1", "prova.pdf", fixture("prova-objetiva.pdf"), PDF);
  const id = up.body.importacao.id;
  const invalid = await w.call("prof1", "POST", "/api/avaliacoes/importacoes/" + id + "/confirmar", {destino: "BANCO", questoes: [MC, {tipo: "MULTIPLA_UMA", enunciado: ""}]});
  assert.equal(invalid.status, 400); assert.equal(invalid.body.questao, 1); assert.match(invalid.body.error, /^Questão 2:/);
  assert.equal((await w.call("prof1", "POST", "/api/avaliacoes/importacoes/" + id + "/confirmar", {destino: "BANCO", questoes: []})).status, 400);
  const ok = await w.call("prof1", "POST", "/api/avaliacoes/importacoes/" + id + "/confirmar", {destino: "BANCO", trimestre_id: TRI, questoes: [MC, VF, OPEN, NO_KEY]});
  assert.equal(ok.status, 201);
  assert.equal(ok.body.importacao.status, "CONCLUIDA");
  assert.equal(ok.body.importacao.destino_tipo, "BANCO");
  assert.equal(ok.body.importacao.questoes_importadas, 4);
  const again = await w.call("prof1", "POST", "/api/avaliacoes/importacoes/" + id + "/confirmar", {destino: "BANCO", questoes: [MC]});
  assert.equal(again.status, 200); assert.equal(again.body.ja_concluida, true);
  const rows = w.db.prepare("SELECT no_banco,avaliacao_id,documento_id,trimestre_id FROM avaliacao_questoes").all();
  assert.equal(rows.length, 4, "sem duplicação ao repetir a confirmação");
  assert.ok(rows.every(r => r.no_banco === 1 && r.avaliacao_id === null && r.documento_id === up.body.importacao.documento.id && r.trimestre_id === TRI));
  const bank = await w.call("prof1", "GET", "/api/avaliacoes/banco");
  assert.equal(bank.status, 200);
  const arca = bank.body.items.find(q => q.enunciado === "Quem construiu a arca?");
  assert.equal(arca.referencia_biblica, "Gênesis 6:14");
  assert.deepEqual(arca.alternativas.map(a => a.correta), [false, true]);
  const semGabarito = bank.body.items.find(q => q.enunciado === "Sem gabarito definido?");
  assert.ok(semGabarito.alternativas.every(a => !a.correta), "nenhum gabarito inventado");
  assert.equal(w.db.prepare("SELECT count(*) n FROM avaliacao_eventos WHERE tipo='IMPORTACAO_CONCLUIDA'").get().n, 1);
  assert.equal(w.db.prepare("SELECT status_extracao FROM avaliacao_documentos").get().status_extracao, "CONCLUIDA");
  assert.equal((await w.call("prof1", "POST", "/api/avaliacoes/importacoes/" + id + "/cancelar", {})).status, 409);
 } finally { w.db.close(); }
});

test("confirmação para nova avaliação e para avaliação existente em rascunho", async () => {
 const w = await world();
 try {
  const created = await w.call("prof1", "POST", "/api/avaliacoes", newAssessment({titulo: "Importada: Patriarcas"}), {"Idempotency-Key": "imp-nova-0001"});
  assert.equal(created.status, 201);
  const aid = created.body.id;
  const imp = (await w.text("prof1", "texto")).body.importacao;
  const ok = await w.call("prof1", "POST", "/api/avaliacoes/importacoes/" + imp.id + "/confirmar", {destino: "AVALIACAO", avaliacao_id: aid, nova: true, questoes: [MC, VF, OPEN]});
  assert.equal(ok.status, 201);
  assert.equal(ok.body.importacao.destino_tipo, "NOVA_AVALIACAO");
  assert.equal(ok.body.importacao.avaliacao_titulo, "Importada: Patriarcas");
  const list = await w.call("prof1", "GET", "/api/avaliacoes/" + aid + "/questoes");
  assert.equal(list.body.questoes.length, 3);
  assert.equal(list.body.resumo.pontuacao_distribuida, 10, "distribuição automática aplicada");
  // Segunda importação para a mesma avaliação (já com questões): destino "existente", ordem continua.
  const imp2 = (await w.text("prof1", "outro")).body.importacao;
  const ok2 = await w.call("prof1", "POST", "/api/avaliacoes/importacoes/" + imp2.id + "/confirmar", {destino: "AVALIACAO", avaliacao_id: aid, nova: true, questoes: [NO_KEY]});
  assert.equal(ok2.status, 201); assert.equal(ok2.body.importacao.destino_tipo, "AVALIACAO");
  const list2 = await w.call("prof1", "GET", "/api/avaliacoes/" + aid + "/questoes");
  assert.equal(list2.body.questoes.length, 4);
  assert.equal(list2.body.questoes.at(-1).enunciado, "Sem gabarito definido?");
  const ev = w.db.prepare("SELECT avaliacao_id FROM avaliacao_eventos WHERE tipo='IMPORTACAO_CONCLUIDA'").all();
  assert.ok(ev.every(e => e.avaliacao_id === aid), "auditoria ligada à avaliação de destino");
  // Professor sem acesso à avaliação de outro professor.
  const imp3 = (await w.text("prof2", "mais")).body.importacao;
  const denied = await w.call("prof2", "POST", "/api/avaliacoes/importacoes/" + imp3.id + "/confirmar", {destino: "AVALIACAO", avaliacao_id: aid, questoes: [MC]});
  assert.ok([403, 404].includes(denied.status));
  // Outra igreja não alcança a importação nem a avaliação.
  assert.equal((await w.call("adminB", "POST", "/api/avaliacoes/importacoes/" + imp3.id + "/confirmar", {destino: "BANCO", questoes: [MC]})).status, 404);
  // Avaliação fora de rascunho recusa.
  w.db.prepare("UPDATE avaliacoes SET status='ENCERRADA' WHERE id=?").run(aid);
  const closed = await w.call("adminA", "POST", "/api/avaliacoes/importacoes/" + imp3.id + "/confirmar", {destino: "AVALIACAO", avaliacao_id: aid, questoes: [MC]});
  assert.equal(closed.status, 409);
  assert.equal(w.db.prepare("SELECT status FROM avaliacao_importacoes WHERE id=?").get(imp3.id).status, "RASCUNHO");
 } finally { w.db.close(); }
});

test("original: download restrito, sem execução no navegador", async () => {
 const w = await world();
 try {
  const pdf = fixture("prova-objetiva.pdf");
  const up = await w.upload("prof1", "Prova Patriarcas.pdf", pdf, PDF);
  const path = "/api/avaliacoes/importacoes/" + up.body.importacao.id + "/original";
  const res = await w.raw("prof1", "GET", path);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), PDF);
  assert.match(res.headers.get("Content-Disposition"), /^attachment;/);
  assert.match(res.headers.get("Content-Security-Policy"), /sandbox/);
  assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(Buffer.compare(Buffer.from(await res.arrayBuffer()), pdf), 0);
  assert.equal((await w.raw("adminA", "GET", path)).status, 200);
  assert.equal((await w.raw("prof2", "GET", path)).status, 404);
  assert.equal((await w.raw("adminB", "GET", path)).status, 404);
  assert.equal((await w.raw("aluno1", "GET", path)).status, 403);
  const txt = (await w.text("prof1", "1. a")).body.importacao;
  assert.equal((await w.raw("prof1", "GET", "/api/avaliacoes/importacoes/" + txt.id + "/original")).status, 404);
 } finally { w.db.close(); }
});

const GOOGLE = {GOOGLE_CLIENT_ID: "cliente-teste.apps.googleusercontent.com", GOOGLE_CLIENT_SECRET: "segredo-teste"};
const DOC_LINK = "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz_0123456789/edit?usp=sharing";
const SAMPLE_DOC = {
 title: "Prova Fictícia Google Docs",
 lists: {L1: {listProperties: {nestingLevels: [{glyphType: "DECIMAL", glyphFormat: "%0."}, {glyphType: "UPPER_ALPHA", glyphFormat: "%1)"}]}}},
 body: {content: [
  {paragraph: {elements: [{textRun: {content: "Prova Fictícia Google Docs\n"}}]}},
  {paragraph: {bullet: {listId: "L1"}, elements: [{textRun: {content: "Quem construiu a arca?\n"}}]}},
  {paragraph: {bullet: {listId: "L1", nestingLevel: 1}, elements: [{textRun: {content: "Moisés\n"}}]}},
  {paragraph: {bullet: {listId: "L1", nestingLevel: 1}, elements: [{textRun: {content: "Noé\n"}}]}},
  {paragraph: {bullet: {listId: "L1"}, elements: [{textRun: {content: "Explique João 3:16.\n"}}]}},
  {table: {tableRows: [{tableCells: [{content: [{paragraph: {elements: [{textRun: {content: "GABARITO\n"}}]}}]}, {content: [{paragraph: {elements: [{textRun: {content: "1 — B\n"}}]}}]}]}]}}
 ]}
};

test("Google Docs: conversão do documento e validação do link", () => {
 assert.equal(googleDocToText(SAMPLE_DOC), "Prova Fictícia Google Docs\n1. Quem construiu a arca?\nA) Moisés\nB) Noé\n2. Explique João 3:16.\nGABARITO\n1 — B");
 assert.equal(googleDocId(DOC_LINK), "1AbCdEfGhIjKlMnOpQrStUvWxYz_0123456789");
 assert.equal(googleDocId("https://evil.example/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz_0123456789/edit"), null);
 assert.equal(googleDocId("http://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz_0123456789"), null);
 assert.equal(googleDocId("https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz_0123456789"), null);
});

async function withFetch(handler, fn) {
 const original = globalThis.fetch, calls = [];
 globalThis.fetch = async (input, init) => { const url = String(input?.url ?? input); calls.push({url, init}); return handler(url, init); };
 try { return await fn(calls); } finally { globalThis.fetch = original; }
}
const location = res => new URL(res.headers.get("Location"));

test("Google Docs: autorização só-leitura, leitura autorizada e revogação do token", async () => {
 const off = await world();
 try {
  const r = await off.raw("prof1", "GET", "/api/avaliacoes/importacoes/google/iniciar?link=" + encodeURIComponent(DOC_LINK));
  assert.equal(r.status, 303); assert.equal(location(r).searchParams.get("erro"), "google_indisponivel");
 } finally { off.db.close(); }
 const w = await world(GOOGLE);
 try {
  const badLink = await w.raw("prof1", "GET", "/api/avaliacoes/importacoes/google/iniciar?link=" + encodeURIComponent("https://example.com/x"));
  assert.equal(location(badLink).searchParams.get("erro"), "google_link_invalido");
  assert.equal((await w.raw("aluno1", "GET", "/api/avaliacoes/importacoes/google/iniciar?link=" + encodeURIComponent(DOC_LINK))).status, 403);
  const start = await w.raw("prof1", "GET", "/api/avaliacoes/importacoes/google/iniciar?link=" + encodeURIComponent(DOC_LINK));
  assert.equal(start.status, 303);
  const auth = location(start);
  assert.equal(auth.host, "accounts.google.com");
  assert.equal(auth.searchParams.get("scope"), "https://www.googleapis.com/auth/documents.readonly", "somente leitura de documentos");
  assert.equal(auth.searchParams.get("code_challenge_method"), "S256");
  assert.match(auth.searchParams.get("redirect_uri"), /\/api\/avaliacoes\/importacoes\/google\/callback$/);
  const setCookie = start.headers.get("Set-Cookie");
  assert.match(setCookie, /^__Host-ebd_gdocs=.+; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=600$/);
  const cookie = setCookie.split(";")[0];
  const state = auth.searchParams.get("state");
  const forged = await w.raw("prof1", "GET", "/api/avaliacoes/importacoes/google/callback?code=abc&state=outro", undefined, {Cookie: cookie});
  assert.equal(location(forged).searchParams.get("erro"), "google_estado_invalido");
  await withFetch(async url => {
   if (url.startsWith("https://oauth2.googleapis.com/token")) return Response.json({access_token: "token-teste", scope: "https://www.googleapis.com/auth/documents.readonly"});
   if (url.startsWith("https://docs.googleapis.com/v1/documents/1AbCdEfGhIjKlMnOpQrStUvWxYz_0123456789")) return Response.json(SAMPLE_DOC);
   if (url.startsWith("https://oauth2.googleapis.com/revoke")) return new Response("");
   return new Response("inesperado", {status: 500});
  }, async calls => {
   const res = await w.raw("prof1", "GET", "/api/avaliacoes/importacoes/google/callback?code=abc&state=" + state, undefined, {Cookie: cookie});
   assert.equal(res.status, 303);
   const id = location(res).searchParams.get("importacao");
   assert.ok(id);
   assert.match(res.headers.get("Set-Cookie"), /Max-Age=0/);
   const imp = (await w.call("prof1", "GET", "/api/avaliacoes/importacoes/" + id)).body.importacao;
   assert.equal(imp.origem, "GOOGLE_DOCS");
   assert.equal(imp.nome, "Prova Fictícia Google Docs");
   assert.equal(imp.link_origem, "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz_0123456789/edit");
   assert.match(imp.texto_extraido, /1\. Quem construiu a arca\?\nA\) Moisés/);
   assert.ok(calls.some(c => c.url.startsWith("https://oauth2.googleapis.com/revoke")), "token revogado depois da leitura");
   assert.ok(!calls.some(c => /permissions|drive/.test(c.url)), "nenhuma alteração de compartilhamento");
   const docsCall = calls.find(c => c.url.includes("docs.googleapis.com"));
   assert.equal(docsCall.init?.method ?? "GET", "GET");
  });
  assert.equal(w.db.prepare("SELECT count(*) n FROM avaliacao_importacoes WHERE origem='GOOGLE_DOCS'").get().n, 1);
 } finally { w.db.close(); }
});

test("Google Docs: documento sem acesso, API desativada e autorização negada não criam importação", async () => {
 const w = await world(GOOGLE);
 try {
  const begin = async () => {
   const start = await w.raw("prof1", "GET", "/api/avaliacoes/importacoes/google/iniciar?link=" + encodeURIComponent(DOC_LINK));
   return {cookie: start.headers.get("Set-Cookie").split(";")[0], state: location(start).searchParams.get("state")};
  };
  const cases = [
   [Response.json({error: {code: 403, status: "PERMISSION_DENIED", message: "The caller does not have permission"}}, {status: 403}), "google_sem_acesso"],
   [Response.json({error: {code: 403, message: "Google Docs API has not been used in project 1 before or it is disabled.", details: [{reason: "SERVICE_DISABLED"}]}}, {status: 403}), "google_api_desativada"],
   [Response.json({error: {code: 404}}, {status: 404}), "google_nao_encontrado"]
  ];
  for (const [docResponse, expected] of cases) {
   const {cookie, state} = await begin();
   await withFetch(async url => {
    if (url.startsWith("https://oauth2.googleapis.com/token")) return Response.json({access_token: "t", scope: "https://www.googleapis.com/auth/documents.readonly"});
    if (url.includes("docs.googleapis.com")) return docResponse.clone();
    return new Response("");
   }, async () => {
    const res = await w.raw("prof1", "GET", "/api/avaliacoes/importacoes/google/callback?code=c&state=" + state, undefined, {Cookie: cookie});
    assert.equal(location(res).searchParams.get("erro"), expected);
   });
  }
  const {cookie, state} = await begin();
  const denied = await w.raw("prof1", "GET", "/api/avaliacoes/importacoes/google/callback?error=access_denied&state=" + state, undefined, {Cookie: cookie});
  assert.equal(location(denied).searchParams.get("erro"), "google_negado");
  assert.equal(w.db.prepare("SELECT count(*) n FROM avaliacao_importacoes").get().n, 0);
 } finally { w.db.close(); }
});

test("Missão 03.1: PDF com Content Credentials é aceito; anexos e ações perigosas seguem recusados", async () => {
 const w = await world();
 try {
  const ok = await w.upload("prof1", "Prova com credenciais.pdf", fixture("prova-content-credentials.pdf"), PDF);
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.match(ok.body.avisos[0], /Content Credentials/);
  const ok2 = await w.upload("prof1", "Prova acrobat.pdf", fixture("prova-content-credentials-objstm.pdf"), PDF);
  assert.equal(ok2.status, 201);
  for (const [f, motivo] of [["malicioso-anexo-exe.pdf", "pdf_anexo_executavel"], ["malicioso-c2pa-falso.pdf", "pdf_c2pa_invalido"], ["malicioso-javascript-oculto.pdf", "pdf_javascript"], ["malicioso-launch.pdf", "pdf_acao_perigosa"], ["malicioso-anexo-comum.pdf", "pdf_anexo_nao_permitido"]]) {
   const r = await w.upload("prof1", f, fixture(f), PDF);
   assert.equal(r.status, 422, f); assert.equal(r.body.motivo, motivo, f);
  }
  assert.equal(w.MEDIA.store.size, 2, "somente os PDFs aceitos foram guardados");
  const ev = w.db.prepare("SELECT detalhes_json FROM avaliacao_eventos WHERE tipo='IMPORTACAO_INICIADA'").all().map(r => JSON.parse(r.detalhes_json));
  assert.ok(ev.every(e => JSON.stringify(e.metadados) === JSON.stringify(["C2PA"])), "auditoria registra os metadados aceitos");
 } finally { w.db.close(); }
});
