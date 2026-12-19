// API de questões (Missão 02):
//   /api/avaliacoes/:id/questoes[...]   editor de questões de uma avaliação
//   /api/avaliacoes/:id/distribuicao     distribuição automática ou manual de pontos
//   /api/avaliacoes/:id/previa           pré-visualização (não cria tentativas nem respostas)
//   /api/avaliacoes/banco[...]           banco de questões reutilizáveis da igreja
// Toda autorização é validada aqui. Todas as instruções são parametrizadas.
import {CHURCH_WIDE_ROLES, EDITABLE_STATUSES, canEdit, isId, studentView} from "./assessment-core.mjs";
import {
 QUESTION_TYPES, DIFFICULTIES, DISTRIBUTION_MODES, MAX_QUESTIONS,
 validateQuestion, distributePoints, assessmentSummary, questionManagerView, questionStudentView
} from "./assessment-questions-core.mjs";
import {reply, fail, readBody, event, findForActor} from "./assessments-preview.mjs";

const Q_COLS = ["tipo", "enunciado", "pontuacao", "referencia_biblica", "explicacao", "categoria", "dificuldade", "obrigatoria", "correcao_modo", "resposta_esperada", "criterios_correcao", "lacunas_json"];
const qValues = d => [d.tipo, d.enunciado, d.pontuacao, d.referencia_biblica, d.explicacao, d.categoria, d.dificuldade, d.obrigatoria, d.correcao_modo, d.resposta_esperada, d.criterios_correcao, d.lacunas ? JSON.stringify(d.lacunas) : null];
// A avaliação só aceita alterações de questões enquanto estiver em rascunho (Missão 04: publicada = congelada).
const EDITABLE_GUARD = "EXISTS (SELECT 1 FROM avaliacoes WHERE id=? AND igreja_id=? AND status='RASCUNHO')";
const OP_GUARD = "EXISTS (SELECT 1 FROM avaliacao_questoes WHERE id=? AND operacao_id=?)";
const STALE = "Esta questão foi alterada por outra pessoa. Recarregue antes de salvar.";

const Q_SELECT = "SELECT q.*,p.nome AS criador_nome FROM avaliacao_questoes q LEFT JOIN pessoas p ON p.id=q.criado_por AND p.igreja_id=q.igreja_id ";

async function withAlternatives(env, church, rows) {
 if (!rows.length) return [];
 const ids = rows.map(r => r.id);
 const alts = await env.DB.prepare("SELECT id,questao_id,texto,correta,ordem FROM avaliacao_alternativas WHERE igreja_id=? AND questao_id IN (" + ids.map(() => "?").join(",") + ") ORDER BY ordem,id").bind(church, ...ids).all();
 const map = new Map(ids.map(id => [id, []]));
 for (const a of alts.results) map.get(a.questao_id)?.push(a);
 return rows.map(r => questionManagerView(r, map.get(r.id)));
}

export const assessmentQuestions = async (env, church, assessmentId) =>
 withAlternatives(env, church, (await env.DB.prepare(Q_SELECT + "WHERE q.igreja_id=? AND q.avaliacao_id=? AND q.excluida_em IS NULL ORDER BY q.ordem,q.created_at,q.id").bind(church, assessmentId).all()).results);

async function oneQuestion(env, church, where, args) {
 const row = await env.DB.prepare(Q_SELECT + "WHERE q.igreja_id=? AND q.excluida_em IS NULL AND " + where).bind(church, ...args).first();
 return row ? (await withAlternatives(env, church, [row]))[0] : null;
}

// Instruções que gravam uma questão nova (e suas alternativas) de forma atômica.
// `documento` (Missão 03) liga a questão ao documento importado de onde ela veio.
export function insertOps(env, {id, church, avaliacaoId, origem, noBanco, trimestre, ordem, data, actorId, now, op, guard = null, documento = null}) {
 const cols = ["id", "igreja_id", "avaliacao_id", "origem_questao_id", "documento_id", "no_banco", "trimestre_id", "ordem", ...Q_COLS, "criado_por", "atualizado_por", "versao", "operacao_id", "created_at", "updated_at"];
 const values = [id, church, avaliacaoId, origem, documento, noBanco, trimestre, ordem, ...qValues(data), actorId, actorId, 1, op, now, now];
 const sql = "INSERT INTO avaliacao_questoes(" + cols.join(",") + ") SELECT " + cols.map(() => "?").join(",") + (guard ? " WHERE " + guard.sql : "");
 return [
  env.DB.prepare(sql).bind(...values, ...(guard ? guard.args : [])),
  ...alternativeOps(env, church, id, op, data.alternativas, now)
 ];
}

const alternativeOps = (env, church, questionId, op, alternatives, now) => alternatives.map((a, i) =>
 env.DB.prepare("INSERT INTO avaliacao_alternativas(id,igreja_id,questao_id,texto,correta,ordem,created_at) SELECT ?,?,?,?,?,?,? WHERE " + OP_GUARD)
  .bind(crypto.randomUUID(), church, questionId, a.texto, a.correta, i, now, questionId, op));

// Converte a visão salva de volta para o formato de entrada (para edições parciais e cópias).
const asInput = q => ({
 tipo: q.tipo, enunciado: q.enunciado, pontuacao: q.pontuacao, referencia_biblica: q.referencia_biblica, explicacao: q.explicacao,
 categoria: q.categoria, dificuldade: q.dificuldade, obrigatoria: q.obrigatoria, correcao_modo: q.correcao_modo,
 resposta_esperada: q.resposta_esperada, criterios_correcao: q.criterios_correcao, lacunas: q.lacunas,
 alternativas: q.alternativas.map(a => ({texto: a.texto, correta: a.correta}))
});
const copyData = q => validateQuestion(asInput(q)).data;

// Recalcula a pontuação das questões quando a distribuição é automática (ou quando `force`).
export async function redistribute(env, church, assessmentId, force = false) {
 const a = await env.DB.prepare("SELECT pontuacao_maxima,distribuicao_pontos FROM avaliacoes WHERE id=? AND igreja_id=? AND status='RASCUNHO'").bind(assessmentId, church).first();
 if (!a || (!force && a.distribuicao_pontos !== "AUTOMATICA")) return;
 const rows = (await env.DB.prepare("SELECT id,pontuacao FROM avaliacao_questoes WHERE igreja_id=? AND avaliacao_id=? AND excluida_em IS NULL ORDER BY ordem,created_at,id").bind(church, assessmentId).all()).results;
 const points = distributePoints(Number(a.pontuacao_maxima), rows.length);
 const ops = rows.map((r, i) => Number(r.pontuacao) === points[i] ? null :
  env.DB.prepare("UPDATE avaliacao_questoes SET pontuacao=? WHERE id=? AND igreja_id=? AND excluida_em IS NULL AND " + EDITABLE_GUARD).bind(points[i], r.id, church, assessmentId, church)).filter(Boolean);
 if (ops.length) await env.DB.batch(ops);
}

// Missão 04: cópia das questões de uma avaliação para outra (Duplicar). Cópias independentes, com alternativas e gabarito.
export async function copyQuestionsOps(env, {church, fromId, toId, trimestre, actorId, now}) {
 const questions = await assessmentQuestions(env, church, fromId);
 return questions.flatMap((q, i) => insertOps(env, {id: crypto.randomUUID(), church, avaliacaoId: toId, origem: q.id, noBanco: 0, trimestre, ordem: i, data: copyData(q), actorId, now, op: crypto.randomUUID()}));
}

// ---------- Questões de uma avaliação ----------

async function context(env, actor, scope, id, {edit}) {
 const found = await findForActor(env, actor, scope, id);
 if (!found) return {error: fail("Avaliação não encontrada.", 404)};
 const editable = canEdit(actor, found.row, found.ids, scope ?? new Set()) && EDITABLE_STATUSES.includes(found.row.status);
 if (edit && !canEdit(actor, found.row, found.ids, scope ?? new Set())) return {error: fail("Você não possui permissão para alterar as questões desta avaliação.", 403)};
 if (edit && !EDITABLE_STATUSES.includes(found.row.status)) return {error: fail("As questões só podem ser alteradas enquanto a avaliação estiver em rascunho. Depois de publicada, a avaliação fica congelada; para mudar uma agendada, cancele o agendamento.", 409)};
 return {found, editable};
}

async function listPayload(env, actor, scope, id, status = 200, extra = {}) {
 const ctx = await context(env, actor, scope, id, {edit: false});
 if (ctx.error) return ctx.error;
 const row = ctx.found.row;
 const questoes = await assessmentQuestions(env, actor.igreja_id, id);
 return reply({
  avaliacao: {id: row.id, titulo: row.titulo, status: row.status, pontuacao_maxima: Number(row.pontuacao_maxima), distribuicao_pontos: row.distribuicao_pontos ?? "AUTOMATICA", trimestre_id: row.trimestre_id},
  pode_editar: ctx.editable,
  resumo: assessmentSummary(Number(row.pontuacao_maxima), questoes),
  questoes,
  ...extra
 }, status);
}

async function createQuestion(env, actor, scope, id, req) {
 const ctx = await context(env, actor, scope, id, {edit: true});
 if (ctx.error) return ctx.error;
 const body = await readBody(req);
 const parsed = validateQuestion(body);
 if (parsed.errors) return fail(parsed.errors[0], 400, {detalhes: parsed.errors});
 const church = actor.igreja_id;
 const stats = await env.DB.prepare("SELECT COUNT(*) AS n,COALESCE(MAX(ordem),-1) AS ultima FROM avaliacao_questoes WHERE igreja_id=? AND avaliacao_id=? AND excluida_em IS NULL").bind(church, id).first();
 if (Number(stats.n) >= MAX_QUESTIONS) return fail("Limite de " + MAX_QUESTIONS + " questões por avaliação.", 400);
 const qid = crypto.randomUUID(), now = new Date().toISOString(), op = crypto.randomUUID();
 const results = await env.DB.batch([
  ...insertOps(env, {id: qid, church, avaliacaoId: id, origem: null, noBanco: 0, trimestre: ctx.found.row.trimestre_id, ordem: Number(stats.ultima) + 1, data: parsed.data, actorId: actor.id, now, op, guard: {sql: EDITABLE_GUARD, args: [id, church]}}),
  event(env, church, id, actor.id, "QUESTAO_CRIADA", {questao_id: qid, tipo: parsed.data.tipo}, now, OP_GUARD, [qid, op])
 ]);
 if (!results[0]?.meta?.changes) return fail("A avaliação deixou de aceitar alterações. Recarregue a página.", 409);
 await redistribute(env, church, id);
 return listPayload(env, actor, scope, id, 201, {questao_id: qid});
}

async function updateQuestion(env, actor, scope, id, qid, req) {
 const ctx = await context(env, actor, scope, id, {edit: true});
 if (ctx.error) return ctx.error;
 const body = await readBody(req);
 if (!body || !Number.isInteger(body.versao)) return fail("Informe a versão da questão para evitar sobrescrever alterações.", 400);
 const church = actor.igreja_id;
 const current = await oneQuestion(env, church, "q.avaliacao_id=? AND q.id=?", [id, qid]);
 if (!current) return fail("Questão não encontrada.", 404);
 if (current.versao !== body.versao) return fail(STALE, 409, {versao_atual: current.versao});
 const merged = {...asInput(current), ...body};
 if (merged.tipo !== current.tipo && !Object.hasOwn(body, "alternativas")) merged.alternativas = [];
 if ((ctx.found.row.distribuicao_pontos ?? "AUTOMATICA") === "AUTOMATICA") merged.pontuacao = current.pontuacao; // pontos calculados pelo sistema
 const parsed = validateQuestion(merged);
 if (parsed.errors) return fail(parsed.errors[0], 400, {detalhes: parsed.errors});
 const now = new Date().toISOString(), op = crypto.randomUUID();
 const results = await env.DB.batch([
  env.DB.prepare("UPDATE avaliacao_questoes SET " + Q_COLS.map(c => c + "=?").join(",") + ",atualizado_por=?,updated_at=?,versao=versao+1,operacao_id=? WHERE id=? AND igreja_id=? AND avaliacao_id=? AND versao=? AND excluida_em IS NULL AND " + EDITABLE_GUARD)
   .bind(...qValues(parsed.data), actor.id, now, op, qid, church, id, body.versao, id, church),
  env.DB.prepare("DELETE FROM avaliacao_alternativas WHERE questao_id=? AND igreja_id=? AND " + OP_GUARD).bind(qid, church, qid, op),
  ...alternativeOps(env, church, qid, op, parsed.data.alternativas, now),
  event(env, church, id, actor.id, "QUESTAO_ATUALIZADA", {questao_id: qid, campos: Object.keys(body).filter(k => k !== "versao")}, now, OP_GUARD, [qid, op])
 ]);
 if (!results[0]?.meta?.changes) return fail(STALE, 409);
 return listPayload(env, actor, scope, id, 200, {questao_id: qid});
}

async function deleteQuestion(env, actor, scope, id, qid, req) {
 const ctx = await context(env, actor, scope, id, {edit: true});
 if (ctx.error) return ctx.error;
 const body = await readBody(req);
 if (!body || !Number.isInteger(body.versao)) return fail("Informe a versão da questão.", 400);
 const church = actor.igreja_id, now = new Date().toISOString(), op = crypto.randomUUID();
 const current = await oneQuestion(env, church, "q.avaliacao_id=? AND q.id=?", [id, qid]);
 if (!current) return fail("Questão não encontrada.", 404);
 // Exclusão lógica: a linha e as alternativas permanecem para preservar históricos e cópias.
 const results = await env.DB.batch([
  env.DB.prepare("UPDATE avaliacao_questoes SET excluida_em=?,atualizado_por=?,updated_at=?,versao=versao+1,operacao_id=? WHERE id=? AND igreja_id=? AND avaliacao_id=? AND versao=? AND excluida_em IS NULL AND " + EDITABLE_GUARD)
   .bind(now, actor.id, now, op, qid, church, id, body.versao, id, church),
  event(env, church, id, actor.id, "QUESTAO_EXCLUIDA", {questao_id: qid, enunciado: current.enunciado.slice(0, 120)}, now, OP_GUARD, [qid, op])
 ]);
 if (!results[0]?.meta?.changes) return fail(STALE, 409);
 await redistribute(env, church, id);
 return listPayload(env, actor, scope, id);
}

async function duplicateQuestion(env, actor, scope, id, qid) {
 const ctx = await context(env, actor, scope, id, {edit: true});
 if (ctx.error) return ctx.error;
 const church = actor.igreja_id;
 const source = await oneQuestion(env, church, "q.avaliacao_id=? AND q.id=?", [id, qid]);
 if (!source) return fail("Questão não encontrada.", 404);
 const total = await env.DB.prepare("SELECT COUNT(*) AS n FROM avaliacao_questoes WHERE igreja_id=? AND avaliacao_id=? AND excluida_em IS NULL").bind(church, id).first();
 if (Number(total.n) >= MAX_QUESTIONS) return fail("Limite de " + MAX_QUESTIONS + " questões por avaliação.", 400);
 const newId = crypto.randomUUID(), now = new Date().toISOString(), op = crypto.randomUUID();
 const results = await env.DB.batch([
  env.DB.prepare("UPDATE avaliacao_questoes SET ordem=ordem+1 WHERE igreja_id=? AND avaliacao_id=? AND excluida_em IS NULL AND ordem>? AND " + EDITABLE_GUARD).bind(church, id, source.ordem, id, church),
  ...insertOps(env, {id: newId, church, avaliacaoId: id, origem: source.id, noBanco: 0, trimestre: ctx.found.row.trimestre_id, ordem: source.ordem + 1, data: copyData(source), actorId: actor.id, now, op, guard: {sql: EDITABLE_GUARD, args: [id, church]}}),
  event(env, church, id, actor.id, "QUESTAO_DUPLICADA", {questao_id: newId, origem_questao_id: source.id}, now, OP_GUARD, [newId, op])
 ]);
 if (!results[1]?.meta?.changes) return fail("A avaliação deixou de aceitar alterações. Recarregue a página.", 409);
 await redistribute(env, church, id);
 return listPayload(env, actor, scope, id, 201, {questao_id: newId});
}

async function reorder(env, actor, scope, id, req) {
 const ctx = await context(env, actor, scope, id, {edit: true});
 if (ctx.error) return ctx.error;
 const body = await readBody(req);
 const ids = body?.ids;
 if (!Array.isArray(ids) || !ids.every(isId) || new Set(ids).size !== ids.length) return fail("Ordem inválida.", 400);
 const church = actor.igreja_id;
 const current = (await env.DB.prepare("SELECT id FROM avaliacao_questoes WHERE igreja_id=? AND avaliacao_id=? AND excluida_em IS NULL").bind(church, id).all()).results.map(r => r.id);
 // A lista enviada precisa conter exatamente as questões atuais: evita perder questões criadas por outra pessoa.
 if (current.length !== ids.length || !ids.every(q => current.includes(q))) return fail("As questões foram alteradas por outra pessoa. Recarregue antes de reordenar.", 409);
 const now = new Date().toISOString();
 await env.DB.batch([
  ...ids.map((q, i) => env.DB.prepare("UPDATE avaliacao_questoes SET ordem=? WHERE id=? AND igreja_id=? AND avaliacao_id=? AND excluida_em IS NULL AND " + EDITABLE_GUARD).bind(i, q, church, id, id, church)),
  event(env, church, id, actor.id, "QUESTOES_REORDENADAS", {ordem: ids}, now, EDITABLE_GUARD, [id, church])
 ]);
 await redistribute(env, church, id);
 return listPayload(env, actor, scope, id);
}

async function setDistribution(env, actor, scope, id, req) {
 const ctx = await context(env, actor, scope, id, {edit: true});
 if (ctx.error) return ctx.error;
 const body = await readBody(req);
 if (!body || !DISTRIBUTION_MODES.includes(body.modo)) return fail("Forma de distribuição inválida.", 400);
 const church = actor.igreja_id, now = new Date().toISOString();
 const results = await env.DB.batch([
  env.DB.prepare("UPDATE avaliacoes SET distribuicao_pontos=?,atualizado_por=?,updated_at=? WHERE id=? AND igreja_id=? AND status='RASCUNHO'").bind(body.modo, actor.id, now, id, church),
  event(env, church, id, actor.id, "PONTUACAO_DISTRIBUICAO", {modo: body.modo, igualar: body.igualar === true}, now, EDITABLE_GUARD, [id, church])
 ]);
 if (!results[0]?.meta?.changes) return fail("A avaliação deixou de aceitar alterações. Recarregue a página.", 409);
 await redistribute(env, church, id, body.igualar === true);
 return listPayload(env, actor, scope, id);
}

async function saveToBank(env, actor, scope, id, qid) {
 const ctx = await context(env, actor, scope, id, {edit: false});
 if (ctx.error) return ctx.error;
 const church = actor.igreja_id;
 const source = await oneQuestion(env, church, "q.avaliacao_id=? AND q.id=?", [id, qid]);
 if (!source) return fail("Questão não encontrada.", 404);
 // Reenvio sem alterações devolve a mesma cópia do banco.
 const existing = await env.DB.prepare("SELECT id FROM avaliacao_questoes WHERE igreja_id=? AND origem_questao_id=? AND avaliacao_id IS NULL AND no_banco=1 AND excluida_em IS NULL AND arquivada_em IS NULL AND created_at>=?").bind(church, qid, source.updated_at).first();
 if (existing) return reply({banco_questao_id: existing.id, ja_existia: true});
 const newId = crypto.randomUUID(), now = new Date().toISOString(), op = crypto.randomUUID();
 await env.DB.batch([
  ...insertOps(env, {id: newId, church, avaliacaoId: null, origem: source.id, noBanco: 1, trimestre: ctx.found.row.trimestre_id, ordem: 0, data: copyData(source), actorId: actor.id, now, op}),
  event(env, church, id, actor.id, "QUESTAO_ENVIADA_BANCO", {questao_id: qid, banco_questao_id: newId}, now, OP_GUARD, [newId, op])
 ]);
 return reply({banco_questao_id: newId, ja_existia: false}, 201);
}

async function importFromBank(env, actor, scope, id, req) {
 const ctx = await context(env, actor, scope, id, {edit: true});
 if (ctx.error) return ctx.error;
 const body = await readBody(req);
 const ids = body?.ids;
 if (!Array.isArray(ids) || !ids.length || ids.length > 50 || !ids.every(isId) || new Set(ids).size !== ids.length) return fail("Selecione de 1 a 50 questões do banco.", 400);
 const church = actor.igreja_id;
 const rows = (await env.DB.prepare(Q_SELECT + "WHERE q.igreja_id=? AND q.avaliacao_id IS NULL AND q.no_banco=1 AND q.excluida_em IS NULL AND q.arquivada_em IS NULL AND q.id IN (" + ids.map(() => "?").join(",") + ")").bind(church, ...ids).all()).results;
 if (rows.length !== ids.length) return fail("Uma ou mais questões não estão disponíveis no banco da sua igreja.", 400);
 const sources = new Map((await withAlternatives(env, church, rows)).map(q => [q.id, q]));
 const stats = await env.DB.prepare("SELECT COUNT(*) AS n,COALESCE(MAX(ordem),-1) AS ultima FROM avaliacao_questoes WHERE igreja_id=? AND avaliacao_id=? AND excluida_em IS NULL").bind(church, id).first();
 if (Number(stats.n) + ids.length > MAX_QUESTIONS) return fail("Limite de " + MAX_QUESTIONS + " questões por avaliação.", 400);
 const now = new Date().toISOString(), created = [], ops = [];
 ids.forEach((bankId, i) => {
  const newId = crypto.randomUUID(), op = crypto.randomUUID();
  created.push(newId);
  // Cópia independente: alterações futuras no banco não alcançam esta avaliação.
  ops.push(...insertOps(env, {id: newId, church, avaliacaoId: id, origem: bankId, noBanco: 0, trimestre: ctx.found.row.trimestre_id, ordem: Number(stats.ultima) + 1 + i, data: copyData(sources.get(bankId)), actorId: actor.id, now, op, guard: {sql: EDITABLE_GUARD, args: [id, church]}}));
 });
 ops.push(event(env, church, id, actor.id, "QUESTOES_IMPORTADAS", {banco: ids, questoes: created}, now, EDITABLE_GUARD, [id, church]));
 const results = await env.DB.batch(ops);
 if (!results[0]?.meta?.changes) return fail("A avaliação deixou de aceitar alterações. Recarregue a página.", 409);
 await redistribute(env, church, id);
 return listPayload(env, actor, scope, id, 201, {importadas: created.length});
}

// Pré-visualização: somente leitura. Gabarito apenas quando solicitado (rota exclusiva de gestores).
async function preview(env, actor, scope, id, url) {
 const ctx = await context(env, actor, scope, id, {edit: false});
 if (ctx.error) return ctx.error;
 const questoes = await assessmentQuestions(env, actor.igreja_id, id);
 const gabarito = url.searchParams.get("gabarito") === "1";
 return reply({
  avaliacao: studentView(ctx.found.row, {total_questoes: questoes.length}),
  gabarito,
  resumo: assessmentSummary(Number(ctx.found.row.pontuacao_maxima), questoes),
  questoes: gabarito ? questoes : questoes.map(questionStudentView)
 });
}

export async function assessmentQuestionRoutes(env, actor, scope, id, parts, method, req, url) {
 const [, , , section, sub, action] = parts;
 if (section === "previa" && parts.length === 4 && method === "GET") return preview(env, actor, scope, id, url);
 if (section === "distribuicao" && parts.length === 4 && method === "POST") return setDistribution(env, actor, scope, id, req);
 if (section !== "questoes") return null;
 if (parts.length === 4 && method === "GET") return listPayload(env, actor, scope, id);
 if (parts.length === 4 && method === "POST") return createQuestion(env, actor, scope, id, req);
 if (parts.length === 5 && sub === "ordem" && method === "POST") return reorder(env, actor, scope, id, req);
 if (parts.length === 5 && sub === "importar" && method === "POST") return importFromBank(env, actor, scope, id, req);
 if (!isId(sub)) return fail("Questão inválida.", 400);
 if (parts.length === 5 && method === "PATCH") return updateQuestion(env, actor, scope, id, sub, req);
 if (parts.length === 5 && method === "DELETE") return deleteQuestion(env, actor, scope, id, sub, req);
 if (parts.length === 6 && action === "duplicar" && method === "POST") return duplicateQuestion(env, actor, scope, id, sub);
 if (parts.length === 6 && action === "banco" && method === "POST") return saveToBank(env, actor, scope, id, sub);
 return null;
}

// ---------- Banco de questões ----------

const canEditBank = (actor, q) => CHURCH_WIDE_ROLES.includes(actor.perfil) || q.criado_por === actor.id;
const bankView = (actor, q) => ({...q, pode_editar: canEditBank(actor, q)});
const BANK_WHERE = "q.avaliacao_id IS NULL AND q.no_banco=1";
const likeEscape = value => "%" + value.replace(/[\\%_]/g, c => "\\" + c) + "%";

async function validTrimester(env, church, id) {
 return id === null || !!await env.DB.prepare("SELECT id FROM trimestres WHERE id=? AND igreja_id=?").bind(id, church).first();
}

async function bankList(env, actor, url) {
 const church = actor.igreja_id, p = url.searchParams;
 const args = [church];
 let where = "WHERE q.igreja_id=? AND " + BANK_WHERE + " AND q.excluida_em IS NULL";
 const situacao = p.get("situacao") ?? "ativas";
 if (!["ativas", "arquivadas"].includes(situacao)) return fail("Filtro de situação inválido.", 400);
 where += situacao === "ativas" ? " AND q.arquivada_em IS NULL" : " AND q.arquivada_em IS NOT NULL";
 const termo = (p.get("q") ?? "").trim();
 if (termo.length > 100) return fail("Pesquisa muito longa.", 400);
 if (termo) { where += " AND (q.enunciado LIKE ? ESCAPE '\\' OR q.explicacao LIKE ? ESCAPE '\\' OR q.categoria LIKE ? ESCAPE '\\' OR q.referencia_biblica LIKE ? ESCAPE '\\')"; args.push(...Array(4).fill(likeEscape(termo))); }
 const tipo = p.get("tipo");
 if (tipo) { if (!QUESTION_TYPES.includes(tipo)) return fail("Filtro de tipo inválido.", 400); where += " AND q.tipo=?"; args.push(tipo); }
 const dificuldade = p.get("dificuldade");
 if (dificuldade) { if (!DIFFICULTIES.includes(dificuldade)) return fail("Filtro de dificuldade inválido.", 400); where += " AND q.dificuldade=?"; args.push(dificuldade); }
 const categoria = (p.get("categoria") ?? "").trim();
 if (categoria) { if (categoria.length > 80) return fail("Filtro de categoria inválido.", 400); where += " AND q.categoria=?"; args.push(categoria); }
 const referencia = (p.get("referencia") ?? "").trim();
 if (referencia) { if (referencia.length > 100) return fail("Filtro de referência inválido.", 400); where += " AND q.referencia_biblica LIKE ? ESCAPE '\\'"; args.push(likeEscape(referencia)); }
 const trimestre = p.get("trimestre_id");
 if (trimestre) { if (!isId(trimestre)) return fail("Filtro de trimestre inválido.", 400); where += " AND q.trimestre_id=?"; args.push(trimestre); }
 const rows = (await env.DB.prepare(Q_SELECT + where + " ORDER BY q.updated_at DESC,q.id LIMIT 200").bind(...args).all()).results;
 const categorias = (await env.DB.prepare("SELECT DISTINCT categoria FROM avaliacao_questoes q WHERE q.igreja_id=? AND " + BANK_WHERE + " AND q.excluida_em IS NULL AND q.categoria IS NOT NULL ORDER BY categoria COLLATE NOCASE").bind(church).all()).results.map(r => r.categoria);
 return reply({items: (await withAlternatives(env, church, rows)).map(q => bankView(actor, q)), categorias});
}

async function bankGet(env, actor, qid, status = 200) {
 const q = await oneQuestion(env, actor.igreja_id, BANK_WHERE + " AND q.id=?", [qid]);
 return q ? reply(bankView(actor, q), status) : fail("Questão não encontrada.", 404);
}

async function bankCreate(env, actor, req) {
 const body = await readBody(req);
 const parsed = validateQuestion(body);
 if (parsed.errors) return fail(parsed.errors[0], 400, {detalhes: parsed.errors});
 const trimestre = body.trimestre_id || null;
 if (trimestre !== null && !isId(trimestre)) return fail("Trimestre inválido.", 400);
 if (!await validTrimester(env, actor.igreja_id, trimestre)) return fail("Trimestre inválido.", 400);
 const id = crypto.randomUUID(), now = new Date().toISOString(), op = crypto.randomUUID();
 await env.DB.batch([
  ...insertOps(env, {id, church: actor.igreja_id, avaliacaoId: null, origem: null, noBanco: 1, trimestre, ordem: 0, data: parsed.data, actorId: actor.id, now, op}),
  event(env, actor.igreja_id, null, actor.id, "BANCO_QUESTAO_CRIADA", {questao_id: id, tipo: parsed.data.tipo}, now, OP_GUARD, [id, op])
 ]);
 return bankGet(env, actor, id, 201);
}

async function bankEditable(env, actor, qid) {
 const q = await oneQuestion(env, actor.igreja_id, BANK_WHERE + " AND q.id=?", [qid]);
 if (!q) return {error: fail("Questão não encontrada.", 404)};
 if (!canEditBank(actor, q)) return {error: fail("Somente quem criou a questão ou a administração pode alterá-la.", 403)};
 return {q};
}

async function bankUpdate(env, actor, qid, req) {
 const body = await readBody(req);
 if (!body || !Number.isInteger(body.versao)) return fail("Informe a versão da questão para evitar sobrescrever alterações.", 400);
 const {q, error} = await bankEditable(env, actor, qid);
 if (error) return error;
 if (q.arquivada) return fail("Reative a questão antes de editá-la.", 409);
 if (q.versao !== body.versao) return fail(STALE, 409, {versao_atual: q.versao});
 const merged = {...asInput(q), ...body};
 if (merged.tipo !== q.tipo && !Object.hasOwn(body, "alternativas")) merged.alternativas = [];
 const parsed = validateQuestion(merged);
 if (parsed.errors) return fail(parsed.errors[0], 400, {detalhes: parsed.errors});
 const trimestre = Object.hasOwn(body, "trimestre_id") ? body.trimestre_id || null : q.trimestre_id;
 if ((trimestre !== null && !isId(trimestre)) || !await validTrimester(env, actor.igreja_id, trimestre)) return fail("Trimestre inválido.", 400);
 const church = actor.igreja_id, now = new Date().toISOString(), op = crypto.randomUUID();
 const results = await env.DB.batch([
  env.DB.prepare("UPDATE avaliacao_questoes SET " + Q_COLS.map(c => c + "=?").join(",") + ",trimestre_id=?,atualizado_por=?,updated_at=?,versao=versao+1,operacao_id=? WHERE id=? AND igreja_id=? AND " + BANK_WHERE.replace(/q\./g, "") + " AND versao=? AND excluida_em IS NULL AND arquivada_em IS NULL")
   .bind(...qValues(parsed.data), trimestre, actor.id, now, op, qid, church, body.versao),
  env.DB.prepare("DELETE FROM avaliacao_alternativas WHERE questao_id=? AND igreja_id=? AND " + OP_GUARD).bind(qid, church, qid, op),
  ...alternativeOps(env, church, qid, op, parsed.data.alternativas, now),
  event(env, church, null, actor.id, "BANCO_QUESTAO_ATUALIZADA", {questao_id: qid}, now, OP_GUARD, [qid, op])
 ]);
 if (!results[0]?.meta?.changes) return fail(STALE, 409);
 return bankGet(env, actor, qid);
}

async function bankDuplicate(env, actor, qid) {
 const q = await oneQuestion(env, actor.igreja_id, BANK_WHERE + " AND q.id=?", [qid]);
 if (!q) return fail("Questão não encontrada.", 404);
 const id = crypto.randomUUID(), now = new Date().toISOString(), op = crypto.randomUUID();
 await env.DB.batch([
  ...insertOps(env, {id, church: actor.igreja_id, avaliacaoId: null, origem: q.id, noBanco: 1, trimestre: q.trimestre_id, ordem: 0, data: copyData(q), actorId: actor.id, now, op}),
  event(env, actor.igreja_id, null, actor.id, "BANCO_QUESTAO_DUPLICADA", {questao_id: id, origem_questao_id: q.id}, now, OP_GUARD, [id, op])
 ]);
 return bankGet(env, actor, id, 201);
}

async function bankArchive(env, actor, qid, req) {
 const body = await readBody(req);
 if (!body || !Number.isInteger(body.versao) || typeof body.arquivar !== "boolean") return fail("Dados inválidos.", 400);
 const {q, error} = await bankEditable(env, actor, qid);
 if (error) return error;
 if (q.versao !== body.versao) return fail(STALE, 409, {versao_atual: q.versao});
 const church = actor.igreja_id, now = new Date().toISOString(), op = crypto.randomUUID();
 const results = await env.DB.batch([
  env.DB.prepare("UPDATE avaliacao_questoes SET arquivada_em=?,atualizado_por=?,updated_at=?,versao=versao+1,operacao_id=? WHERE id=? AND igreja_id=? AND avaliacao_id IS NULL AND no_banco=1 AND versao=? AND excluida_em IS NULL")
   .bind(body.arquivar ? now : null, actor.id, now, op, qid, church, body.versao),
  event(env, church, null, actor.id, body.arquivar ? "BANCO_QUESTAO_ARQUIVADA" : "BANCO_QUESTAO_REATIVADA", {questao_id: qid}, now, OP_GUARD, [qid, op])
 ]);
 if (!results[0]?.meta?.changes) return fail(STALE, 409);
 return bankGet(env, actor, qid);
}

export async function bankRoutes(env, actor, parts, method, req, url) {
 const [, , , qid, action] = parts;
 if (parts.length === 3 && method === "GET") return bankList(env, actor, url);
 if (parts.length === 3 && method === "POST") return bankCreate(env, actor, req);
 if (!isId(qid)) return fail("Questão inválida.", 400);
 if (parts.length === 4 && method === "GET") return bankGet(env, actor, qid);
 if (parts.length === 4 && method === "PATCH") return bankUpdate(env, actor, qid, req);
 if (parts.length === 5 && action === "duplicar" && method === "POST") return bankDuplicate(env, actor, qid);
 if (parts.length === 5 && action === "arquivar" && method === "POST") return bankArchive(env, actor, qid, req);
 return fail("Operação indisponível.", 404);
}
