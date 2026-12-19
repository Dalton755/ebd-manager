// API de importação de documentos (Missão 03): /api/avaliacoes/importacoes[...]
//   GET    /importacoes                      histórico (professor: as próprias; administrador e superintendente: da igreja)
//   POST   /importacoes                      envia PDF/DOCX (corpo binário) ou texto colado (JSON)
//   GET    /importacoes/:id                  detalhes, texto extraído e rascunho da revisão
//   PATCH  /importacoes/:id                  salva texto extraído e rascunho (somente em RASCUNHO)
//   POST   /importacoes/:id/confirmar        grava as questões revisadas (idempotente)
//   POST   /importacoes/:id/cancelar         cancela a importação
//   GET    /importacoes/:id/original         baixa o documento original (acesso restrito)
//   GET    /importacoes/google/iniciar       autorização só-leitura do Google Docs
//   GET    /importacoes/google/callback      lê o documento uma vez e cria a importação
// A extração de PDF/DOCX acontece no navegador; aqui o arquivo é validado e guardado, nunca executado.
// Toda autorização é validada aqui. Todas as instruções SQL são parametrizadas.
import {unzipSync} from "fflate";
import {CHURCH_WIDE_ROLES, canEdit, isId} from "./assessment-core.mjs";
import {validateQuestion, MAX_QUESTIONS} from "./assessment-questions-core.mjs";
import {reply, fail, readBody, event, findForActor} from "./assessments-preview.mjs";
import {insertOps, redistribute} from "./assessment-questions.mjs";
import {originOf} from "./auth-preview.mjs";
import {googleDocToText, googleDocId} from "./google-docs-text.mjs";
import {inspectPdfSafe} from "./pdf-inspect.mjs";

const MB = 1024 * 1024;
export const DEFAULT_MAX_BYTES = 10 * MB;
const MAX_TEXT_CHARS = 200000, MAX_TEXT_BYTES = 600000, MAX_DRAFT_BYTES = 900000;
const FORMATS = {
 pdf: {origem: "PDF", mime: "application/pdf"},
 docx: {origem: "DOCX", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}
};
const GDOCS_COOKIE = "__Host-ebd_gdocs";
const GDOCS_SCOPE = "https://www.googleapis.com/auth/documents.readonly";

export const maxBytes = env => {
 const n = Number(env?.IMPORT_MAX_BYTES);
 return Number.isFinite(n) && n >= 64 * 1024 && n <= 25 * MB ? Math.floor(n) : DEFAULT_MAX_BYTES;
};
const googleReady = env => typeof env?.GOOGLE_CLIENT_ID === "string" && !!env.GOOGLE_CLIENT_ID && !!env.GOOGLE_CLIENT_SECRET;
const canAccess = (actor, imp) => CHURCH_WIDE_ROLES.includes(actor.perfil) || imp.criado_por === actor.id;
const byteLength = s => new TextEncoder().encode(s).length;
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
const cleanName = name => String(name ?? "").normalize("NFC").replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);

// ---------- Validação de arquivos ----------

async function readLimited(req, limit) {
 const declared = Number(req.headers.get("Content-Length"));
 if (Number.isFinite(declared) && declared > limit) return {tooLarge: true};
 if (!req.body) return {bytes: new Uint8Array(0)};
 const reader = req.body.getReader(), chunks = [];
 let total = 0;
 for (;;) {
  const {done, value} = await reader.read();
  if (done) break;
  total += value.byteLength;
  if (total > limit) { await reader.cancel().catch(() => {}); return {tooLarge: true}; }
  chunks.push(value);
 }
 const bytes = new Uint8Array(total);
 let pos = 0;
 for (const c of chunks) { bytes.set(c, pos); pos += c.byteLength; }
 return {bytes};
}

// PDFs passam pela validação estrutural (worker/pdf-inspect.mjs): Content Credentials (C2PA) válidas são
// aceitas como metadados; JavaScript, ações perigosas ou automáticas e outros anexos continuam recusados.
export function inspectPdf(bytes) {
 const result = inspectPdfSafe(bytes);
 return result.ok ? null : result.message;
}

export function inspectDocx(bytes) {
 if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) return "O conteúdo do arquivo não é um DOCX válido.";
 const names = [];
 let declared = 0, problem = null;
 let files;
 try {
  files = unzipSync(bytes, {
   filter(f) {
    names.push(f.name);
    declared += f.originalSize;
    if (names.length > 2000) problem ??= "O DOCX tem arquivos internos demais.";
    if (declared > 200 * MB || (f.size > 0 && f.originalSize / f.size > 200)) problem ??= "O DOCX excede o limite de descompressão.";
    return !problem && f.name === "[Content_Types].xml" && f.originalSize < MB && (f.compression === 0 || f.compression === 8);
   }
  });
 } catch { return "Não foi possível abrir o DOCX. O arquivo pode estar corrompido."; }
 if (problem) return problem;
 if (names.some(n => /(^|\/)vbaProject\.bin$|(^|\/)vbaData\.xml$|\.bin$/i.test(n))) return "O documento contém macros ou objetos executáveis e não pode ser importado. Salve uma cópia como .docx comum.";
 if (!names.includes("word/document.xml")) return "O arquivo não contém um documento do Word.";
 const types = files["[Content_Types].xml"] ? new TextDecoder().decode(files["[Content_Types].xml"]) : "";
 if (/macroEnabled/i.test(types)) return "O documento contém macros e não pode ser importado. Salve uma cópia como .docx comum.";
 if (!/wordprocessingml\.document\.main\+xml/.test(types)) return "O arquivo não é um documento do Word (.docx).";
 return null;
}

// ---------- Consultas ----------

const IMP_SELECT = "SELECT i.*,p.nome AS criador_nome,a.titulo AS avaliacao_titulo,d.tamanho_bytes,d.tipo_mime,d.sha256,d.status_extracao FROM avaliacao_importacoes i LEFT JOIN pessoas p ON p.id=i.criado_por AND p.igreja_id=i.igreja_id LEFT JOIN avaliacoes a ON a.id=i.avaliacao_id AND a.igreja_id=i.igreja_id LEFT JOIN avaliacao_documentos d ON d.id=i.documento_id AND d.igreja_id=i.igreja_id ";

function view(row, full = false) {
 const out = {
  id: row.id, origem: row.origem, nome: row.nome, status: row.status, link_origem: row.link_origem,
  questoes_identificadas: Number(row.questoes_identificadas), questoes_importadas: Number(row.questoes_importadas),
  destino_tipo: row.destino_tipo, avaliacao_id: row.avaliacao_id, avaliacao_titulo: row.avaliacao_titulo ?? null,
  criado_por: row.criado_por, criador_nome: row.criador_nome ?? null, created_at: row.created_at, updated_at: row.updated_at, concluida_em: row.concluida_em,
  documento: row.documento_id ? {id: row.documento_id, tamanho_bytes: Number(row.tamanho_bytes), tipo_mime: row.tipo_mime, status_extracao: row.status_extracao} : null,
  tem_original: !!row.documento_id
 };
 if (full) {
  out.texto_extraido = row.texto_extraido ?? null;
  let draft = null;
  try { draft = row.rascunho_json ? JSON.parse(row.rascunho_json) : null; } catch { draft = null; }
  out.rascunho = draft;
 }
 return out;
}

async function findImport(env, actor, id) {
 const row = await env.DB.prepare(IMP_SELECT + "WHERE i.igreja_id=? AND i.id=?").bind(actor.igreja_id, id).first();
 return row && canAccess(actor, row) ? row : null;
}

async function previousImports(env, actor, documentoId, exceptId) {
 if (!documentoId) return [];
 const own = CHURCH_WIDE_ROLES.includes(actor.perfil) ? "" : " AND criado_por=?";
 const args = [actor.igreja_id, documentoId, exceptId, ...(own ? [actor.id] : [])];
 return (await env.DB.prepare("SELECT id,status,created_at,questoes_importadas FROM avaliacao_importacoes WHERE igreja_id=? AND documento_id=? AND id<>? AND status<>'CANCELADA'" + own + " ORDER BY created_at DESC LIMIT 5").bind(...args).all()).results;
}

async function list(env, actor, url) {
 const church = actor.igreja_id;
 const where = ["i.igreja_id=?"], args = [church];
 if (!CHURCH_WIDE_ROLES.includes(actor.perfil)) { where.push("i.criado_por=?"); args.push(actor.id); }
 const status = url.searchParams.get("status");
 if (status) {
  if (!["RASCUNHO", "CONCLUIDA", "CANCELADA"].includes(status)) return fail("Filtro de situação inválido.", 400);
  where.push("i.status=?"); args.push(status);
 }
 const rows = (await env.DB.prepare(IMP_SELECT + "WHERE " + where.join(" AND ") + " ORDER BY i.created_at DESC,i.id LIMIT 100").bind(...args).all()).results;
 return reply({
  items: rows.map(r => view(r)),
  limites: {max_bytes: maxBytes(env), formatos: ["PDF", "DOCX", "GOOGLE_DOCS", "TEXTO"], max_questoes: MAX_QUESTIONS},
  google_disponivel: googleReady(env),
  armazenamento_disponivel: !!env.MEDIA
 });
}

// ---------- Criação ----------

async function insertImport(env, actor, {origem, nome, documentoId = null, link = null, texto = null, key = null, detalhes = {}}) {
 const church = actor.igreja_id, id = crypto.randomUUID(), now = new Date().toISOString();
 if (key) {
  const existing = await env.DB.prepare("SELECT id FROM avaliacao_importacoes WHERE igreja_id=? AND criado_por=? AND chave_idempotencia=?").bind(church, actor.id, key).first();
  if (existing) return {id: existing.id, repeated: true};
 }
 try {
  await env.DB.batch([
   env.DB.prepare("INSERT INTO avaliacao_importacoes(id,igreja_id,documento_id,origem,nome,link_origem,texto_extraido,status,chave_idempotencia,criado_por,created_at,updated_at) VALUES (?,?,?,?,?,?,?,'RASCUNHO',?,?,?,?)")
    .bind(id, church, documentoId, origem, nome, link, texto, key, actor.id, now, now),
   event(env, church, null, actor.id, "IMPORTACAO_INICIADA", {importacao_id: id, origem, nome, documento_id: documentoId, ...detalhes}, now)
  ]);
 } catch (e) {
  if (key && /UNIQUE/i.test(String(e?.message))) {
   const existing = await env.DB.prepare("SELECT id FROM avaliacao_importacoes WHERE igreja_id=? AND criado_por=? AND chave_idempotencia=?").bind(church, actor.id, key).first();
   if (existing) return {id: existing.id, repeated: true};
  }
  throw e;
 }
 return {id, repeated: false};
}

const idempotencyKey = req => {
 const key = req.headers.get("Idempotency-Key");
 return key && /^[A-Za-z0-9_-]{8,100}$/.test(key) ? key : null;
};

async function created(env, actor, result, avisos = []) {
 const row = await findImport(env, actor, result.id);
 return reply({importacao: view(row, true), anteriores: await previousImports(env, actor, row.documento_id, row.id), repetida: result.repeated, avisos}, result.repeated ? 200 : 201);
}

async function createFromText(env, actor, req) {
 const body = await readBody(req);
 if (!body || body.origem !== "TEXTO") return fail("Dados inválidos.", 400);
 const nome = cleanName(body.nome) || "Texto colado";
 const texto = typeof body.texto === "string" ? body.texto.replace(/\u0000/g, "").trim() : "";
 if (!texto) return fail("Cole o texto da avaliação.", 400);
 if (texto.length > MAX_TEXT_CHARS || byteLength(texto) > MAX_TEXT_BYTES) return fail("O texto excede o limite de " + MAX_TEXT_CHARS.toLocaleString("pt-BR") + " caracteres.", 413);
 return created(env, actor, await insertImport(env, actor, {origem: "TEXTO", nome, texto, key: idempotencyKey(req), detalhes: {caracteres: texto.length}}));
}

async function createFromFile(env, actor, req) {
 if (!env.MEDIA) return fail("O armazenamento de documentos ainda não está disponível. Use a importação por texto.", 503);
 let rawName = req.headers.get("X-File-Name") ?? "";
 try { rawName = decodeURIComponent(rawName); } catch { rawName = ""; }
 const nome = cleanName(rawName);
 const ext = nome.toLowerCase().match(/\.([a-z0-9]{1,5})$/)?.[1];
 const format = ext ? FORMATS[ext] : null;
 if (!nome || !format) return fail("Formato não aceito. Envie um arquivo PDF ou DOCX.", 415, {code: "formato_invalido"});
 const mime = (req.headers.get("Content-Type") ?? "").split(";")[0].trim().toLowerCase();
 if (mime !== format.mime) return fail("O tipo do arquivo não corresponde à extensão ." + ext + ".", 415, {code: "mime_invalido"});
 const limit = maxBytes(env);
 const {bytes, tooLarge} = await readLimited(req, limit);
 if (tooLarge) return fail("O arquivo excede o limite de " + Math.round(limit / MB) + " MB.", 413, {code: "arquivo_grande", max_bytes: limit});
 if (!bytes.length) return fail("O arquivo está vazio.", 400, {code: "arquivo_vazio"});
 let avisos = [];
 if (format.origem === "PDF") {
  const check = inspectPdfSafe(bytes);
  if (!check.ok) return fail(check.message, 422, {code: "conteudo_invalido", motivo: check.code});
  if (check.metadados.length) avisos = ["O PDF traz Content Credentials (C2PA), um registro de origem do arquivo. Ele foi verificado e é mantido apenas como metadado, sem ser aberto nem executado."];
 } else {
  const problem = inspectDocx(bytes);
  if (problem) return fail(problem, 422, {code: "conteudo_invalido"});
 }
 const church = actor.igreja_id, sha = hex(await crypto.subtle.digest("SHA-256", bytes));
 const key = idempotencyKey(req);
 if (key) {
  const existing = await env.DB.prepare("SELECT id FROM avaliacao_importacoes WHERE igreja_id=? AND criado_por=? AND chave_idempotencia=?").bind(church, actor.id, key).first();
  if (existing) return created(env, actor, {id: existing.id, repeated: true});
 }
 // Um arquivo idêntico na mesma igreja é guardado uma única vez.
 let doc = await env.DB.prepare("SELECT id FROM avaliacao_documentos WHERE igreja_id=? AND sha256=? ORDER BY created_at LIMIT 1").bind(church, sha).first();
 const r2Key = "avaliacoes/importacoes/" + church + "/" + sha + "." + ext;
 if (!doc) {
  await env.MEDIA.put(r2Key, bytes, {httpMetadata: {contentType: format.mime}, customMetadata: {igreja_id: church, enviado_por: actor.id, sha256: sha}});
  const id = crypto.randomUUID(), now = new Date().toISOString();
  try {
   await env.DB.prepare("INSERT INTO avaliacao_documentos(id,igreja_id,avaliacao_id,origem,r2_chave,nome_original,tipo_mime,tamanho_bytes,sha256,status_extracao,enviado_por,created_at,updated_at) VALUES (?,?,NULL,?,?,?,?,?,?,'PENDENTE',?,?,?)")
    .bind(id, church, format.origem, r2Key, nome, format.mime, bytes.length, sha, actor.id, now, now).run();
   doc = {id};
  } catch (e) {
   if (!/UNIQUE/i.test(String(e?.message))) throw e;
   doc = await env.DB.prepare("SELECT id FROM avaliacao_documentos WHERE igreja_id=? AND r2_chave=?").bind(church, r2Key).first();
   if (!doc) throw e;
  }
 }
 return created(env, actor, await insertImport(env, actor, {origem: format.origem, nome, documentoId: doc.id, key, detalhes: {tamanho_bytes: bytes.length, sha256: sha, ...(avisos.length ? {metadados: ["C2PA"]} : {})}}), avisos);
}

// ---------- Rascunho, cancelamento e original ----------

async function patch(env, actor, id, req) {
 const row = await findImport(env, actor, id);
 if (!row) return fail("Importação não encontrada.", 404);
 if (row.status !== "RASCUNHO") return fail("Esta importação já foi " + (row.status === "CONCLUIDA" ? "concluída" : "cancelada") + ".", 409);
 const body = await readBody(req);
 if (!body) return fail("Dados inválidos.", 400);
 const sets = [], args = [];
 if (body.texto_extraido !== undefined) {
  const t = typeof body.texto_extraido === "string" ? body.texto_extraido.replace(/\u0000/g, "") : null;
  if (t === null || t.length > MAX_TEXT_CHARS || byteLength(t) > MAX_TEXT_BYTES) return fail("O texto extraído excede o limite de " + MAX_TEXT_CHARS.toLocaleString("pt-BR") + " caracteres.", 413);
  sets.push("texto_extraido=?"); args.push(t);
 }
 if (body.rascunho !== undefined) {
  const json = body.rascunho === null ? null : JSON.stringify(body.rascunho);
  if (json !== null && (json.length > 600000 || byteLength(json) > MAX_DRAFT_BYTES)) return fail("O rascunho ficou grande demais para ser salvo. Divida a importação.", 413);
  sets.push("rascunho_json=?"); args.push(json);
 }
 if (body.questoes_identificadas !== undefined) {
  const n = body.questoes_identificadas;
  if (!Number.isInteger(n) || n < 0 || n > 1000) return fail("Quantidade de questões inválida.", 400);
  sets.push("questoes_identificadas=?"); args.push(n);
 }
 const extraction = body.status_extracao;
 if (extraction !== undefined && !["CONCLUIDA", "SEM_TEXTO", "FALHOU"].includes(extraction)) return fail("Situação de extração inválida.", 400);
 if (!sets.length && extraction === undefined) return fail("Nada para salvar.", 400);
 const now = new Date().toISOString(), ops = [];
 if (sets.length) ops.push(env.DB.prepare("UPDATE avaliacao_importacoes SET " + sets.join(",") + ",updated_at=? WHERE id=? AND igreja_id=? AND status='RASCUNHO'").bind(...args, now, id, actor.igreja_id));
 if (extraction && row.documento_id) {
  const msg = typeof body.mensagem_extracao === "string" ? body.mensagem_extracao.slice(0, 500) : null;
  ops.push(env.DB.prepare("UPDATE avaliacao_documentos SET status_extracao=?,mensagem_extracao=?,updated_at=? WHERE id=? AND igreja_id=?").bind(extraction, msg, now, row.documento_id, actor.igreja_id));
 }
 const results = ops.length ? await env.DB.batch(ops) : [];
 if (sets.length && !results[0]?.meta?.changes) return fail("Esta importação já foi encerrada.", 409);
 return reply({importacao: view(await findImport(env, actor, id), true)});
}

async function cancel(env, actor, id) {
 const row = await findImport(env, actor, id);
 if (!row) return fail("Importação não encontrada.", 404);
 if (row.status === "CANCELADA") return reply({importacao: view(row)});
 if (row.status !== "RASCUNHO") return fail("Uma importação concluída não pode ser cancelada.", 409);
 const now = new Date().toISOString(), op = crypto.randomUUID();
 const results = await env.DB.batch([
  env.DB.prepare("UPDATE avaliacao_importacoes SET status='CANCELADA',rascunho_json=NULL,operacao_id=?,updated_at=? WHERE id=? AND igreja_id=? AND status='RASCUNHO'").bind(op, now, id, actor.igreja_id),
  event(env, actor.igreja_id, null, actor.id, "IMPORTACAO_CANCELADA", {importacao_id: id, nome: row.nome}, now, "EXISTS (SELECT 1 FROM avaliacao_importacoes WHERE id=? AND operacao_id=?)", [id, op])
 ]);
 if (!results[0]?.meta?.changes) return fail("Esta importação já foi encerrada.", 409);
 return reply({importacao: view(await findImport(env, actor, id))});
}

async function original(env, actor, id) {
 const row = await findImport(env, actor, id);
 if (!row) return fail("Importação não encontrada.", 404);
 if (!row.documento_id) return fail("Esta importação não tem arquivo original guardado.", 404);
 if (!env.MEDIA) return fail("Armazenamento indisponível.", 503);
 const doc = await env.DB.prepare("SELECT r2_chave,tipo_mime,nome_original FROM avaliacao_documentos WHERE id=? AND igreja_id=?").bind(row.documento_id, actor.igreja_id).first();
 const object = doc ? await env.MEDIA.get(doc.r2_chave) : null;
 if (!object) return fail("Arquivo original não encontrado no armazenamento.", 404);
 const name = row.nome || doc.nome_original;
 const ascii = name.normalize("NFD").replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "") || "documento";
 return new Response(object.body, {headers: {
  "Content-Type": doc.tipo_mime,
  "Content-Disposition": "attachment; filename=\"" + ascii + "\"; filename*=UTF-8''" + encodeURIComponent(name),
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "sandbox; default-src 'none'",
  "Cross-Origin-Resource-Policy": "same-origin"
 }});
}

// ---------- Confirmação ----------

async function confirm(env, actor, scope, id, req) {
 const row = await findImport(env, actor, id);
 if (!row) return fail("Importação não encontrada.", 404);
 if (row.status === "CONCLUIDA") return reply({importacao: view(row), ja_concluida: true});
 if (row.status !== "RASCUNHO") return fail("Esta importação foi cancelada.", 409);
 const body = await readBody(req);
 if (!body) return fail("Dados inválidos.", 400);
 const destino = body.destino;
 if (!["BANCO", "AVALIACAO"].includes(destino)) return fail("Escolha o destino das questões.", 400);
 const list = body.questoes;
 if (!Array.isArray(list) || !list.length) return fail("Nenhuma questão para importar.", 400);
 if (list.length > MAX_QUESTIONS) return fail("Importe no máximo " + MAX_QUESTIONS + " questões por vez.", 400);
 const data = [];
 for (const [i, q] of list.entries()) {
  const parsed = validateQuestion(q);
  if (parsed.errors) return fail("Questão " + (i + 1) + ": " + parsed.errors[0], 400, {questao: i, detalhes: parsed.errors});
  data.push(parsed.data);
 }
 const church = actor.igreja_id, now = new Date().toISOString(), op = crypto.randomUUID();
 let avaliacaoId = null, trimestre = null, ordem = 0, destinoTipo = "BANCO";
 if (destino === "AVALIACAO") {
  if (!isId(body.avaliacao_id)) return fail("Escolha a avaliação de destino.", 400);
  const found = await findForActor(env, actor, scope, body.avaliacao_id);
  if (!found) return fail("Avaliação não encontrada.", 404);
  if (!canEdit(actor, found.row, found.ids, scope ?? new Set())) return fail("Você não possui permissão para alterar as questões desta avaliação.", 403);
  if (found.row.status !== "RASCUNHO") return fail("As questões importadas só podem ir para uma avaliação em rascunho.", 409);
  const stats = await env.DB.prepare("SELECT COUNT(*) AS n,COALESCE(MAX(ordem),-1) AS ultima FROM avaliacao_questoes WHERE igreja_id=? AND avaliacao_id=? AND excluida_em IS NULL").bind(church, found.row.id).first();
  if (Number(stats.n) + data.length > MAX_QUESTIONS) return fail("A avaliação passaria do limite de " + MAX_QUESTIONS + " questões.", 400);
  avaliacaoId = found.row.id; trimestre = found.row.trimestre_id; ordem = Number(stats.ultima) + 1;
  destinoTipo = body.nova === true && found.row.criado_por === actor.id && Number(stats.n) === 0 ? "NOVA_AVALIACAO" : "AVALIACAO";
 } else if (body.trimestre_id !== undefined && body.trimestre_id !== null) {
  if (!isId(body.trimestre_id) || !await env.DB.prepare("SELECT id FROM trimestres WHERE id=? AND igreja_id=?").bind(body.trimestre_id, church).first()) return fail("Trimestre inválido.", 400);
  trimestre = body.trimestre_id;
 }
 const importGuard = "EXISTS (SELECT 1 FROM avaliacao_importacoes WHERE id=? AND igreja_id=? AND operacao_id=?)";
 const guardArgs = [id, church, op];
 const editable = avaliacaoId ? " AND EXISTS (SELECT 1 FROM avaliacoes WHERE id=? AND igreja_id=? AND status='RASCUNHO')" : "";
 const ids = data.map(() => crypto.randomUUID());
 const ops = [
  env.DB.prepare("UPDATE avaliacao_importacoes SET status='CONCLUIDA',operacao_id=?,destino_tipo=?,avaliacao_id=?,questoes_importadas=?,questoes_identificadas=MAX(questoes_identificadas,?),rascunho_json=NULL,concluida_em=?,updated_at=? WHERE id=? AND igreja_id=? AND status='RASCUNHO'" + editable)
   .bind(op, destinoTipo, avaliacaoId, data.length, data.length, now, now, id, church, ...(avaliacaoId ? [avaliacaoId, church] : [])),
  ...data.flatMap((d, i) => insertOps(env, {id: ids[i], church, avaliacaoId, origem: null, noBanco: avaliacaoId ? 0 : 1, trimestre, ordem: avaliacaoId ? ordem + i : 0, data: d, actorId: actor.id, now, op, documento: row.documento_id, guard: {sql: importGuard, args: guardArgs}})),
  event(env, church, avaliacaoId, actor.id, "IMPORTACAO_CONCLUIDA", {importacao_id: id, nome: row.nome, origem: row.origem, destino: destinoTipo, questoes: ids}, now, importGuard, guardArgs)
 ];
 if (row.documento_id) ops.push(env.DB.prepare("UPDATE avaliacao_documentos SET status_extracao=CASE WHEN status_extracao='PENDENTE' THEN 'CONCLUIDA' ELSE status_extracao END,updated_at=? WHERE id=? AND igreja_id=? AND " + importGuard).bind(now, row.documento_id, church, ...guardArgs));
 const results = await env.DB.batch(ops);
 if (!results[0]?.meta?.changes) {
  const again = await findImport(env, actor, id);
  if (again?.status === "CONCLUIDA") return reply({importacao: view(again), ja_concluida: true});
  return fail("A importação ou a avaliação de destino mudou. Recarregue e tente novamente.", 409);
 }
 if (avaliacaoId) await redistribute(env, church, avaliacaoId);
 return reply({importacao: view(await findImport(env, actor, id)), questoes: ids}, 201);
}

// ---------- Google Docs (somente leitura, com autorização do próprio usuário) ----------

const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const randomToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const readCookie = (req, name) => (req.headers.get("Cookie") || "").split(";").map(s => s.trim()).find(s => s.startsWith(name + "="))?.slice(name.length + 1) || "";
const cookie = (value, age) => GDOCS_COOKIE + "=" + value + "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=" + age;
const back = (env, params, clear = true) => {
 const headers = new Headers({Location: originOf(env) + "/avaliacoes/importar?" + new URLSearchParams(params), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer"});
 if (clear) headers.append("Set-Cookie", cookie("", 0));
 return new Response(null, {status: 303, headers});
};
const callbackUrl = env => originOf(env) + "/api/avaliacoes/importacoes/google/callback";

async function googleStart(env, url) {
 if (!googleReady(env)) return back(env, {erro: "google_indisponivel"});
 const docId = googleDocId(url.searchParams.get("link"));
 if (!docId) return back(env, {erro: "google_link_invalido"});
 const state = randomToken(), verifier = randomToken();
 const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
 const params = new URLSearchParams({client_id: env.GOOGLE_CLIENT_ID, redirect_uri: callbackUrl(env), response_type: "code", scope: GDOCS_SCOPE, state, code_challenge: challenge, code_challenge_method: "S256", prompt: "select_account"});
 const headers = new Headers({Location: "https://accounts.google.com/o/oauth2/v2/auth?" + params, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer"});
 headers.append("Set-Cookie", cookie(state + "." + verifier + "." + docId, 600));
 return new Response(null, {status: 303, headers});
}

async function googleCallback(env, actor, req, url) {
 const [state, verifier, docId] = readCookie(req, GDOCS_COOKIE).split(".");
 if (url.searchParams.get("error")) return back(env, {erro: url.searchParams.get("error") === "access_denied" ? "google_negado" : "google_falhou"});
 const code = url.searchParams.get("code");
 if (!state || !verifier || !docId || !code || url.searchParams.get("state") !== state) return back(env, {erro: "google_estado_invalido"});
 if (!googleReady(env)) return back(env, {erro: "google_indisponivel"});
 const token = await fetch("https://oauth2.googleapis.com/token", {method: "POST", headers: {"Content-Type": "application/x-www-form-urlencoded"}, body: new URLSearchParams({code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: callbackUrl(env), grant_type: "authorization_code", code_verifier: verifier})}).then(r => r.ok ? r.json() : null).catch(() => null);
 const access = token?.access_token;
 if (!access || !String(token.scope ?? GDOCS_SCOPE).includes(GDOCS_SCOPE)) return back(env, {erro: "google_falhou"});
 try {
  const res = await fetch("https://docs.googleapis.com/v1/documents/" + encodeURIComponent(docId) + "?fields=title,body,lists", {headers: {Authorization: "Bearer " + access}});
  if (!res.ok) {
   const info = await res.json().catch(() => ({}));
   const reason = JSON.stringify(info?.error ?? {});
   if (res.status === 403 && /SERVICE_DISABLED|accessNotConfigured|has not been used|is disabled/i.test(reason)) return back(env, {erro: "google_api_desativada"});
   if (res.status === 403 || res.status === 401) return back(env, {erro: "google_sem_acesso"});
   if (res.status === 404) return back(env, {erro: "google_nao_encontrado"});
   return back(env, {erro: "google_falhou"});
  }
  const declared = Number(res.headers.get("Content-Length"));
  if (Number.isFinite(declared) && declared > 20 * MB) return back(env, {erro: "google_grande"});
  const doc = await res.json();
  const texto = googleDocToText(doc, MAX_TEXT_CHARS);
  const nome = cleanName(doc.title) || "Documento do Google Docs";
  const created = await insertImport(env, actor, {origem: "GOOGLE_DOCS", nome, link: "https://docs.google.com/document/d/" + docId + "/edit", texto: texto || "", detalhes: {caracteres: texto.length}});
  return back(env, {importacao: created.id});
 } finally {
  // O token não é guardado; é revogado logo após a leitura.
  await fetch("https://oauth2.googleapis.com/revoke", {method: "POST", headers: {"Content-Type": "application/x-www-form-urlencoded"}, body: new URLSearchParams({token: access})}).catch(() => {});
 }
}

// ---------- Rotas ----------

export async function importRoutes(env, actor, scope, parts, method, req, url) {
 const [, , , sub, action] = parts; // ["api","avaliacoes","importacoes",sub,action]
 if (parts.length === 3 && method === "GET") return list(env, actor, url);
 if (parts.length === 3 && method === "POST") {
  const type = (req.headers.get("Content-Type") ?? "").toLowerCase();
  return type.startsWith("application/json") ? createFromText(env, actor, req) : createFromFile(env, actor, req);
 }
 if (sub === "google" && parts.length === 5 && method === "GET") {
  if (action === "iniciar") return googleStart(env, url);
  if (action === "callback") return googleCallback(env, actor, req, url);
 }
 if (!isId(sub)) return fail("Importação inválida.", 400);
 if (parts.length === 4 && method === "GET") {
  const row = await findImport(env, actor, sub);
  if (!row) return fail("Importação não encontrada.", 404);
  return reply({importacao: view(row, true), anteriores: await previousImports(env, actor, row.documento_id, row.id)});
 }
 if (parts.length === 4 && method === "PATCH") return patch(env, actor, sub, req);
 if (parts.length === 5 && action === "confirmar" && method === "POST") return confirm(env, actor, scope, sub, req);
 if (parts.length === 5 && action === "cancelar" && method === "POST") return cancel(env, actor, sub);
 if (parts.length === 5 && action === "original" && method === "GET") return original(env, actor, sub);
 return fail("Operação indisponível.", 404);
}
