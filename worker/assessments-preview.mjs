// API do módulo de Avaliações: /api/avaliacoes/*
// Toda autorização é validada aqui; a interface apenas reflete as capacidades retornadas.
import {getSession} from "./auth-preview.mjs";
import {ensureAssessmentSchema} from "./assessment-schema.mjs";
import {
 MANAGER_ROLES, CHURCH_WIDE_ROLES, EDITABLE_STATUSES, STUDENT_VISIBLE_STATUSES, STATUSES,
 capabilities, menuFor, canEdit, validateSettings, validateClassIds, changedFields,
 managerView, studentView, isId, SETTINGS_FIELDS
} from "./assessment-core.mjs";
import {assessmentQuestionRoutes, bankRoutes, redistribute} from "./assessment-questions.mjs";
import {importRoutes} from "./assessment-imports.mjs";

export const reply = (data, status = 200) => Response.json(data, {status, headers: {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}});
export const fail = (error, status, extra = {}) => reply({error, ...extra}, status);

async function loadActor(env, userId) {
 return env.DB.prepare("SELECT p.id,p.igreja_id,p.classe_id,p.perfil,p.nome FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.ativo=1 AND p.status='ATIVO' AND i.ativa=1").bind(userId).first();
}

// Classes acessíveis ao perfil. `null` significa toda a igreja (administrador e superintendente).
// O cadastro atual não possui vínculo superintendente→classe; por isso o superintendente atua na igreja inteira.
export async function classScope(env, actor) {
 if (CHURCH_WIDE_ROLES.includes(actor.perfil)) return null;
 if (actor.perfil === "PROFESSOR") {
  const rows = await env.DB.prepare("SELECT c.id FROM classes c WHERE c.igreja_id=? AND c.ativa=1 AND (c.id=? OR c.id IN (SELECT a.classe_id FROM aulas a JOIN trimestres t ON t.id=a.trimestre_id WHERE t.igreja_id=? AND a.professor_id=?))").bind(actor.igreja_id, actor.classe_id ?? "", actor.igreja_id, actor.id).all();
  return new Set(rows.results.map(r => r.id));
 }
 return new Set(actor.classe_id ? [actor.classe_id] : []);
}

const inScope = (scope, id) => scope === null || scope.has(id);

async function classesOf(env, church, ids) {
 if (!ids.length) return new Map();
 const rows = await env.DB.prepare("SELECT ac.avaliacao_id,c.id,c.nome FROM avaliacao_classes ac JOIN classes c ON c.id=ac.classe_id AND c.igreja_id=ac.igreja_id WHERE ac.igreja_id=? AND ac.avaliacao_id IN (" + ids.map(() => "?").join(",") + ") ORDER BY c.nome COLLATE NOCASE").bind(church, ...ids).all();
 const map = new Map(ids.map(id => [id, []]));
 for (const r of rows.results) map.get(r.avaliacao_id)?.push({id: r.id, nome: r.nome});
 return map;
}

async function questionCounts(env, church, ids) {
 if (!ids.length) return new Map();
 const rows = await env.DB.prepare("SELECT avaliacao_id,COUNT(*) AS total FROM avaliacao_questoes WHERE igreja_id=? AND excluida_em IS NULL AND avaliacao_id IN (" + ids.map(() => "?").join(",") + ") GROUP BY avaliacao_id").bind(church, ...ids).all();
 return new Map(rows.results.map(r => [r.avaliacao_id, Number(r.total)]));
}

const SELECT = "SELECT a.*,p.nome AS criador_nome FROM avaliacoes a LEFT JOIN pessoas p ON p.id=a.criado_por AND p.igreja_id=a.igreja_id ";

export async function findForActor(env, actor, scope, id) {
 const row = await env.DB.prepare(SELECT + "WHERE a.igreja_id=? AND a.id=?").bind(actor.igreja_id, id).first();
 if (!row) return null;
 const classes = (await classesOf(env, actor.igreja_id, [id])).get(id) ?? [];
 const ids = classes.map(c => c.id);
 if (actor.perfil === "ALUNO") {
  if (!STUDENT_VISIBLE_STATUSES.includes(row.status) || !ids.some(cid => inScope(scope, cid))) return null;
 } else if (scope !== null && row.criado_por !== actor.id && !ids.some(cid => scope.has(cid))) return null;
 return {row, classes, ids};
}

// Confere se classes, congregação, trimestre e aula pertencem à igreja e ao escopo do responsável.
async function validateReferences(env, actor, scope, data, classIds) {
 const church = actor.igreja_id;
 const found = await env.DB.prepare("SELECT id FROM classes WHERE igreja_id=? AND ativa=1 AND id IN (" + classIds.map(() => "?").join(",") + ")").bind(church, ...classIds).all();
 if (found.results.length !== classIds.length) return "Uma ou mais classes não pertencem à sua igreja ou estão inativas.";
 if (!classIds.every(id => inScope(scope, id))) return "Você só pode criar avaliações para as classes sob sua responsabilidade.";
 if (data.congregacao_id && !await env.DB.prepare("SELECT id FROM congregacoes WHERE id=? AND igreja_id=? AND ativa=1").bind(data.congregacao_id, church).first()) return "Congregação inválida.";
 if (data.trimestre_id && !await env.DB.prepare("SELECT id FROM trimestres WHERE id=? AND igreja_id=?").bind(data.trimestre_id, church).first()) return "Trimestre inválido.";
 if (data.aula_id) {
  const aula = await env.DB.prepare("SELECT a.id,a.classe_id,a.trimestre_id FROM aulas a JOIN trimestres t ON t.id=a.trimestre_id WHERE a.id=? AND t.igreja_id=?").bind(data.aula_id, church).first();
  if (!aula || !classIds.includes(aula.classe_id)) return "A aula relacionada deve pertencer a uma das classes selecionadas.";
  if (data.trimestre_id && aula.trimestre_id !== data.trimestre_id) return "A aula relacionada deve pertencer ao trimestre selecionado.";
 }
 return null;
}

export const event = (env, church, assessmentId, actorId, tipo, detalhes, now, guardSql = "", guardArgs = []) =>
 env.DB.prepare("INSERT INTO avaliacao_eventos(id,igreja_id,avaliacao_id,pessoa_id,tipo,detalhes_json,created_at) SELECT ?,?,?,?,?,?,?" + (guardSql ? " WHERE " + guardSql : "")).bind(crypto.randomUUID(), church, assessmentId, actorId, tipo, JSON.stringify(detalhes), now, ...guardArgs);

export async function readBody(req) {
 const body = await req.json().catch(() => null);
 return body && typeof body === "object" && !Array.isArray(body) ? body : null;
}

async function scopeInfo(env, actor, scope) {
 const church = actor.igreja_id;
 const caps = capabilities(actor.perfil);
 if (!caps.gerenciar) {
  const classe = actor.classe_id ? await env.DB.prepare("SELECT id,nome FROM classes WHERE id=? AND igreja_id=? AND ativa=1").bind(actor.classe_id, church).first() : null;
  return {perfil: actor.perfil, capacidades: caps, menu: menuFor(actor.perfil), classes: classe ? [classe] : [], congregacoes: [], trimestres: []};
 }
 const classes = (await env.DB.prepare("SELECT id,nome FROM classes WHERE igreja_id=? AND ativa=1 ORDER BY nome COLLATE NOCASE").bind(church).all()).results.filter(c => inScope(scope, c.id));
 const [congregacoes, trimestres] = await Promise.all([
  env.DB.prepare("SELECT id,nome FROM congregacoes WHERE igreja_id=? AND ativa=1 ORDER BY nome COLLATE NOCASE").bind(church).all(),
  env.DB.prepare("SELECT id,numero,ano,tema,ativo FROM trimestres WHERE igreja_id=? ORDER BY ano DESC,numero DESC").bind(church).all()
 ]);
 return {perfil: actor.perfil, capacidades: caps, menu: menuFor(actor.perfil), classes, congregacoes: congregacoes.results, trimestres: trimestres.results.map(t => ({...t, ativo: Number(t.ativo) === 1}))};
}

async function list(env, actor, scope, url) {
 const church = actor.igreja_id;
 const status = url.searchParams.get("status");
 const statuses = status ? status.split(",") : null;
 if (statuses && !statuses.every(s => STATUSES.includes(s))) return fail("Filtro de situação inválido.", 400);
 const args = [church];
 let where = "WHERE a.igreja_id=?";
 if (actor.perfil === "ALUNO") {
  if (!actor.classe_id) return reply({items: []});
  const allowed = (statuses ?? STUDENT_VISIBLE_STATUSES).filter(s => STUDENT_VISIBLE_STATUSES.includes(s));
  if (!allowed.length) return reply({items: []});
  where += " AND a.status IN (" + allowed.map(() => "?").join(",") + ") AND EXISTS (SELECT 1 FROM avaliacao_classes ac WHERE ac.avaliacao_id=a.id AND ac.igreja_id=a.igreja_id AND ac.classe_id=?)";
  args.push(...allowed, actor.classe_id);
 } else {
  if (statuses) { where += " AND a.status IN (" + statuses.map(() => "?").join(",") + ")"; args.push(...statuses); }
  else where += " AND a.status<>'ARQUIVADA'";
  if (scope !== null) {
   const ids = [...scope];
   where += " AND (a.criado_por=?" + (ids.length ? " OR EXISTS (SELECT 1 FROM avaliacao_classes ac WHERE ac.avaliacao_id=a.id AND ac.igreja_id=a.igreja_id AND ac.classe_id IN (" + ids.map(() => "?").join(",") + "))" : "") + ")";
   args.push(actor.id, ...ids);
  }
  const classe = url.searchParams.get("classe_id");
  if (classe) {
   if (!isId(classe)) return fail("Filtro de classe inválido.", 400);
   where += " AND EXISTS (SELECT 1 FROM avaliacao_classes ac WHERE ac.avaliacao_id=a.id AND ac.igreja_id=a.igreja_id AND ac.classe_id=?)";
   args.push(classe);
  }
  const trimestre = url.searchParams.get("trimestre_id");
  if (trimestre) {
   if (!isId(trimestre)) return fail("Filtro de trimestre inválido.", 400);
   where += " AND a.trimestre_id=?";
   args.push(trimestre);
  }
 }
 const rows = (await env.DB.prepare(SELECT + where + " ORDER BY COALESCE(a.libera_em,a.updated_at) DESC,a.id LIMIT 200").bind(...args).all()).results;
 const ids = rows.map(r => r.id);
 const [classMap, counts] = await Promise.all([classesOf(env, church, ids), questionCounts(env, church, ids)]);
 if (actor.perfil === "ALUNO") {
  const used = ids.length ? (await env.DB.prepare("SELECT avaliacao_id,COUNT(*) AS total FROM avaliacao_tentativas WHERE igreja_id=? AND pessoa_id=? AND status<>'ANULADA' AND avaliacao_id IN (" + ids.map(() => "?").join(",") + ") GROUP BY avaliacao_id").bind(church, actor.id, ...ids).all()).results : [];
  const usedMap = new Map(used.map(r => [r.avaliacao_id, Number(r.total)]));
  return reply({items: rows.map(r => studentView(r, {total_questoes: counts.get(r.id) ?? 0, tentativas_usadas: usedMap.get(r.id) ?? 0}))});
 }
 return reply({items: rows.map(r => {
  const classes = classMap.get(r.id) ?? [];
  return managerView(r, {classes, total_questoes: counts.get(r.id) ?? 0, pode_editar: canEdit(actor, r, classes.map(c => c.id), scope ?? new Set())});
 })});
}

async function create(env, actor, scope, req) {
 const body = await readBody(req);
 if (!body) return fail("Dados inválidos.", 400);
 const settings = validateSettings(body);
 if (settings.errors) return fail(settings.errors[0], 400, {detalhes: settings.errors});
 const classes = validateClassIds(body.classes);
 if (classes.errors) return fail(classes.errors[0], 400);
 const key = req.headers.get("Idempotency-Key");
 if (key !== null && !/^[A-Za-z0-9_-]{8,64}$/.test(key)) return fail("Chave de idempotência inválida.", 400);
 const church = actor.igreja_id;
 const findByKey = () => env.DB.prepare("SELECT id FROM avaliacoes WHERE igreja_id=? AND criado_por=? AND chave_idempotencia=?").bind(church, actor.id, key).first();
 if (key) {
  const existing = await findByKey();
  if (existing) return detail(env, actor, scope, existing.id, 200);
 }
 const problem = await validateReferences(env, actor, scope, settings.data, classes.ids);
 if (problem) return fail(problem, 400);
 const id = crypto.randomUUID(), now = new Date().toISOString(), d = settings.data;
 const status = "RASCUNHO"; // liberação manual e agendada efetivas: Missão 04
 const cols = SETTINGS_FIELDS;
 const ops = [
  env.DB.prepare("INSERT INTO avaliacoes(id,igreja_id,status," + cols.join(",") + ",criado_por,atualizado_por,chave_idempotencia,versao,created_at,updated_at) VALUES (" + Array(cols.length + 9).fill("?").join(",") + ")")
   .bind(id, church, status, ...cols.map(k => d[k]), actor.id, actor.id, key, 1, now, now),
  ...classes.ids.map(cid => env.DB.prepare("INSERT INTO avaliacao_classes(avaliacao_id,igreja_id,classe_id,created_at) VALUES (?,?,?,?)").bind(id, church, cid, now)),
  event(env, church, id, actor.id, "CRIADA", {classes: classes.ids, campos: d}, now)
 ];
 try { await env.DB.batch(ops); }
 catch (e) {
  if (key && /UNIQUE/i.test(String(e?.message))) {
   const existing = await findByKey();
   if (existing) return detail(env, actor, scope, existing.id, 200);
  }
  throw e;
 }
 return detail(env, actor, scope, id, 201);
}

async function detail(env, actor, scope, id, status = 200) {
 const found = await findForActor(env, actor, scope, id);
 if (!found) return fail("Avaliação não encontrada.", 404);
 const total = (await questionCounts(env, actor.igreja_id, [id])).get(id) ?? 0;
 if (actor.perfil === "ALUNO") {
  const used = await env.DB.prepare("SELECT COUNT(*) AS total FROM avaliacao_tentativas WHERE igreja_id=? AND avaliacao_id=? AND pessoa_id=? AND status<>'ANULADA'").bind(actor.igreja_id, id, actor.id).first();
  return reply(studentView(found.row, {total_questoes: total, tentativas_usadas: Number(used?.total ?? 0)}), status);
 }
 return reply(managerView(found.row, {classes: found.classes, total_questoes: total, pode_editar: canEdit(actor, found.row, found.ids, scope ?? new Set())}), status);
}

async function update(env, actor, scope, id, req) {
 const body = await readBody(req);
 if (!body) return fail("Dados inválidos.", 400);
 if (!Number.isInteger(body.versao)) return fail("Informe a versão da avaliação para evitar sobrescrever alterações.", 400);
 const found = await findForActor(env, actor, scope, id);
 if (!found) return fail("Avaliação não encontrada.", 404);
 if (!canEdit(actor, found.row, found.ids, scope ?? new Set())) return fail("Você não possui permissão para alterar esta avaliação.", 403);
 if (!EDITABLE_STATUSES.includes(found.row.status)) return fail("Somente avaliações em rascunho ou agendadas podem ser alteradas.", 409);
 if (found.row.versao !== body.versao) return fail("Esta avaliação foi alterada por outra pessoa. Recarregue antes de salvar.", 409, {versao_atual: found.row.versao});
 const settings = validateSettings(body, found.row);
 if (settings.errors) return fail(settings.errors[0], 400, {detalhes: settings.errors});
 let classIds = found.ids;
 if (Object.hasOwn(body, "classes")) {
  const parsed = validateClassIds(body.classes);
  if (parsed.errors) return fail(parsed.errors[0], 400);
  classIds = parsed.ids;
 }
 const problem = await validateReferences(env, actor, scope, settings.data, classIds);
 if (problem) return fail(problem, 400);
 const d = settings.data, church = actor.igreja_id, now = new Date().toISOString(), op = crypto.randomUUID();
 const campos = changedFields(found.row, d);
 const classesChanged = classIds.length !== found.ids.length || classIds.some(c => !found.ids.includes(c));
 if (!campos.length && !classesChanged) return detail(env, actor, scope, id);
 const guard = "EXISTS (SELECT 1 FROM avaliacoes WHERE id=? AND operacao_id=?)";
 const ops = [env.DB.prepare("UPDATE avaliacoes SET " + SETTINGS_FIELDS.map(k => k + "=?").join(",") + ",atualizado_por=?,updated_at=?,versao=versao+1,operacao_id=? WHERE id=? AND igreja_id=? AND versao=? AND status IN ('RASCUNHO','AGENDADA')")
  .bind(...SETTINGS_FIELDS.map(k => d[k]), actor.id, now, op, id, church, body.versao)];
 if (classesChanged) {
  ops.push(env.DB.prepare("DELETE FROM avaliacao_classes WHERE avaliacao_id=? AND igreja_id=? AND " + guard).bind(id, church, id, op));
  for (const cid of classIds) ops.push(env.DB.prepare("INSERT INTO avaliacao_classes(avaliacao_id,igreja_id,classe_id,created_at) SELECT ?,?,?,? WHERE " + guard).bind(id, church, cid, now, id, op));
 }
 ops.push(event(env, church, id, actor.id, "ATUALIZADA", {campos, classes: classesChanged ? classIds : undefined}, now, guard, [id, op]));
 const results = await env.DB.batch(ops);
 if (!results[0]?.meta?.changes) return fail("Esta avaliação foi alterada por outra pessoa. Recarregue antes de salvar.", 409);
 if (campos.includes("pontuacao_maxima")) await redistribute(env, church, id); // distribuição automática acompanha o novo total
 return detail(env, actor, scope, id);
}

async function archive(env, actor, scope, id, req) {
 const body = await readBody(req);
 if (!body || !Number.isInteger(body.versao)) return fail("Informe a versão da avaliação.", 400);
 const found = await findForActor(env, actor, scope, id);
 if (!found) return fail("Avaliação não encontrada.", 404);
 if (!canEdit(actor, found.row, found.ids, scope ?? new Set())) return fail("Você não possui permissão para arquivar esta avaliação.", 403);
 if (found.row.status === "ARQUIVADA") return detail(env, actor, scope, id);
 if (found.row.status === "LIBERADA") return fail("Encerre a avaliação antes de arquivá-la.", 409);
 const now = new Date().toISOString(), op = crypto.randomUUID();
 const results = await env.DB.batch([
  env.DB.prepare("UPDATE avaliacoes SET status='ARQUIVADA',atualizado_por=?,updated_at=?,versao=versao+1,operacao_id=? WHERE id=? AND igreja_id=? AND versao=? AND status<>'LIBERADA'").bind(actor.id, now, op, id, actor.igreja_id, body.versao),
  event(env, actor.igreja_id, id, actor.id, "ARQUIVADA", {status_anterior: found.row.status}, now, "EXISTS (SELECT 1 FROM avaliacoes WHERE id=? AND operacao_id=?)", [id, op])
 ]);
 if (!results[0]?.meta?.changes) return fail("Esta avaliação foi alterada por outra pessoa. Recarregue antes de arquivar.", 409);
 return detail(env, actor, scope, id);
}

async function history(env, actor, scope, id) {
 const found = await findForActor(env, actor, scope, id);
 if (!found) return fail("Avaliação não encontrada.", 404);
 const rows = await env.DB.prepare("SELECT e.id,e.tipo,e.detalhes_json,e.created_at,p.nome AS pessoa_nome FROM avaliacao_eventos e LEFT JOIN pessoas p ON p.id=e.pessoa_id AND p.igreja_id=e.igreja_id WHERE e.igreja_id=? AND e.avaliacao_id=? ORDER BY e.created_at DESC,e.id LIMIT 200").bind(actor.igreja_id, id).all();
 return reply({items: rows.results.map(({detalhes_json, ...r}) => ({...r, detalhes: JSON.parse(detalhes_json || "{}")}))});
}

export async function assessments(req, env) {
 try {
  const url = new URL(req.url), method = req.method;
  if (method !== "GET" && req.headers.get("Origin") !== url.origin) return fail("Origem inválida.", 403);
  if (!env.DB) return fail("Banco de dados indisponível.", 503);
  const user = await getSession(req, env);
  if (!user) return fail("Sessão inválida.", 401);
  const actor = await loadActor(env, user.id);
  if (!actor || !capabilities(actor.perfil).acesso) return fail("Acesso não permitido.", 403);
  await ensureAssessmentSchema(env);
  const scope = await classScope(env, actor);
  const parts = url.pathname.split("/").filter(Boolean); // ["api","avaliacoes",...]
  const id = parts[2];
  if (parts.length === 3 && id === "escopo" && method === "GET") return reply(await scopeInfo(env, actor, scope));
  if (parts.length === 2 && method === "GET") return list(env, actor, scope, url);
  if (parts.length === 2 && method === "POST") {
   if (!MANAGER_ROLES.includes(actor.perfil)) return fail("Você não possui permissão para criar avaliações.", 403);
   return create(env, actor, scope, req);
  }
  if (id === "banco") {
   if (!MANAGER_ROLES.includes(actor.perfil)) return fail("Você não possui permissão para acessar o banco de questões.", 403);
   return bankRoutes(env, actor, parts, method, req, url);
  }
  if (id === "importacoes") {
   if (!MANAGER_ROLES.includes(actor.perfil)) return fail("Você não possui permissão para importar documentos.", 403);
   return importRoutes(env, actor, scope, parts, method, req, url);
  }
  if (!isId(id)) return fail("Avaliação inválida.", 400);
  if (parts.length === 3 && method === "GET") return detail(env, actor, scope, id);
  if (!MANAGER_ROLES.includes(actor.perfil)) return fail("Você não possui permissão para esta operação.", 403);
  if (parts.length === 3 && method === "PATCH") return update(env, actor, scope, id, req);
  if (parts.length === 4 && parts[3] === "arquivar" && method === "POST") return archive(env, actor, scope, id, req);
  if (parts.length === 4 && parts[3] === "eventos" && method === "GET") return history(env, actor, scope, id);
  const handled = await assessmentQuestionRoutes(env, actor, scope, id, parts, method, req, url);
  if (handled) return handled;
  return fail("Operação indisponível.", 404);
 } catch (e) {
  console.error("assessments_preview", e?.message);
  return fail("Não foi possível concluir a operação de avaliações.", 500);
 }
}
