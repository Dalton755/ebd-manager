// API do ciclo de vida das avaliações (Missão 04):
//   GET  /api/avaliacoes/:id/publicacao            pendências e resumo da publicação
//   POST /api/avaliacoes/:id/publicar              publica (imediata ou agendada) com confirmação explícita
//   POST /api/avaliacoes/:id/reagendar             novas datas (agendada) ou novo encerramento (disponível)
//   POST /api/avaliacoes/:id/liberar               libera agora uma avaliação agendada
//   POST /api/avaliacoes/:id/cancelar-agendamento  devolve a avaliação agendada para rascunho
//   POST /api/avaliacoes/:id/encerrar              encerramento manual
//   POST /api/avaliacoes/:id/cancelar              cancela uma avaliação agendada ou disponível
//   POST /api/avaliacoes/:id/duplicar              novo rascunho com as mesmas configurações e questões
//   GET  /api/avaliacoes/:id/versoes[/:vid]        versões publicadas (imutáveis), só para gestores
//   GET  /api/avaliacoes/alunos                    alunos selecionáveis (escopo do responsável)
//   GET|PUT /api/avaliacoes/configuracoes          fuso horário da igreja (alteração só pelo ADMIN)
// O horário do servidor decide a disponibilidade: syncSchedules() grava liberações e encerramentos vencidos
// no início de cada requisição, e as visões calculam a situação com o mesmo relógio.
import {reply, fail, readBody, event, findForActor} from "./assessments-preview.mjs";
import {canEdit, isId} from "./assessment-core.mjs";
import {
 situacao, publicationIssues, scheduleFor, scheduleIssues, buildSnapshot, sha256Hex, isValidTimeZone, DEFAULT_TIME_ZONE
} from "./assessment-lifecycle-core.mjs";
import {assessmentQuestions, copyQuestionsOps} from "./assessment-questions.mjs";
import {assessmentSummary} from "./assessment-questions-core.mjs";

const STALE = "Esta avaliação foi alterada por outra pessoa. Recarregue antes de continuar.";
const OP = "EXISTS (SELECT 1 FROM avaliacoes WHERE id=? AND operacao_id=?)";
const ACTIVE_STUDENT = "p.perfil='ALUNO' AND p.ativo=1 AND p.status='ATIVO'";

// ---------- Horário do servidor ----------

// Missão 08: público efetivo registrado no encerramento (classe de cada aluno naquele momento), para que transferências
// posteriores não alterem os indicadores históricos. INSERT OR IGNORE: o primeiro registro prevalece.
export const audienceSnapshot = (env, church, where, args, now) => env.DB.prepare("INSERT OR IGNORE INTO avaliacao_publico_historico(igreja_id,avaliacao_id,pessoa_id,classe_id,registrado_em) SELECT a.igreja_id,a.id,p.id,p.classe_id,? FROM avaliacoes a JOIN pessoas p ON p.igreja_id=a.igreja_id AND " + ACTIVE_STUDENT
 + " AND p.classe_id IN (SELECT ac.classe_id FROM avaliacao_classes ac WHERE ac.avaliacao_id=a.id AND ac.igreja_id=a.igreja_id)"
 + " AND (a.publico_modo<>'ALUNOS' OR EXISTS (SELECT 1 FROM avaliacao_participantes ap WHERE ap.avaliacao_id=a.id AND ap.igreja_id=a.igreja_id AND ap.pessoa_id=p.id AND ap.tipo='INCLUIDO'))"
 + " AND NOT EXISTS (SELECT 1 FROM avaliacao_participantes ap WHERE ap.avaliacao_id=a.id AND ap.igreja_id=a.igreja_id AND ap.pessoa_id=p.id AND ap.tipo='EXCLUIDO') WHERE " + where).bind(now, ...args);

// `origem`: HORARIO_DO_SERVIDOR quando disparada por uma requisição; AUTOMACAO quando executada pelo Cron (Missão 08).
export async function syncSchedules(env, church, now, origem = "HORARIO_DO_SERVIDOR") {
 const due = await env.DB.prepare("SELECT COUNT(*) AS n FROM avaliacoes WHERE igreja_id=? AND ((status='AGENDADA' AND libera_em<=?) OR (status='LIBERADA' AND encerra_em IS NOT NULL AND encerra_em<=?))").bind(church, now, now).first();
 if (!Number(due?.n)) return 0;
 const release = "igreja_id=? AND status='AGENDADA' AND libera_em<=?";
 const close = "igreja_id=? AND status='LIBERADA' AND encerra_em IS NOT NULL AND encerra_em<=?";
 const ev = (tipo, field, where) => env.DB.prepare("INSERT INTO avaliacao_eventos(id,igreja_id,avaliacao_id,pessoa_id,tipo,detalhes_json,created_at) SELECT lower(hex(randomblob(16))),igreja_id,id,NULL,'" + tipo + "',json_object('" + field + "'," + field + ",'origem','" + (origem === "AUTOMACAO" ? "AUTOMACAO" : "HORARIO_DO_SERVIDOR") + "'),? FROM avaliacoes WHERE " + where).bind(now, church, now);
 // Ordem importa: uma agendada cujo encerramento também já passou é liberada e encerrada na mesma transação.
 await env.DB.batch([
  ev("LIBERADA_AUTOMATICAMENTE", "libera_em", release),
  env.DB.prepare("UPDATE avaliacoes SET status='LIBERADA',liberada_em=libera_em,updated_at=?,versao=versao+1 WHERE " + release).bind(now, church, now),
  audienceSnapshot(env, church, close.replace("igreja_id=?", "a.igreja_id=?").replace("status=", "a.status=").replace(/encerra_em/g, "a.encerra_em"), [church, now], now),
  ev("ENCERRADA_AUTOMATICAMENTE", "encerra_em", close),
  env.DB.prepare("UPDATE avaliacoes SET status='ENCERRADA',encerrada_em=encerra_em,encerramento_modo='AUTOMATICO',updated_at=?,versao=versao+1 WHERE " + close).bind(now, church, now)
 ]);
 return Number(due.n);
}

export async function churchTimeZone(env, church) {
 const row = await env.DB.prepare("SELECT fuso_horario FROM avaliacao_configuracoes WHERE igreja_id=?").bind(church).first();
 return row?.fuso_horario && isValidTimeZone(row.fuso_horario) ? row.fuso_horario : DEFAULT_TIME_ZONE;
}

// ---------- Público ----------

// Condição SQL de elegibilidade de um aluno (alias `a` = avaliacoes). Parâmetros: classe, pessoa, pessoa.
export const STUDENT_ELIGIBLE_SQL = "a.cancelada_em IS NULL AND EXISTS (SELECT 1 FROM avaliacao_classes ac WHERE ac.avaliacao_id=a.id AND ac.igreja_id=a.igreja_id AND ac.classe_id=?)"
 + " AND (a.publico_modo<>'ALUNOS' OR EXISTS (SELECT 1 FROM avaliacao_participantes ap WHERE ap.avaliacao_id=a.id AND ap.igreja_id=a.igreja_id AND ap.pessoa_id=? AND ap.tipo='INCLUIDO'))"
 + " AND NOT EXISTS (SELECT 1 FROM avaliacao_participantes ap WHERE ap.avaliacao_id=a.id AND ap.igreja_id=a.igreja_id AND ap.pessoa_id=? AND ap.tipo='EXCLUIDO')";

export async function eligibleCount(env, church, id) {
 const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM pessoas p JOIN avaliacoes a ON a.id=? AND a.igreja_id=p.igreja_id WHERE p.igreja_id=? AND " + ACTIVE_STUDENT
  + " AND p.classe_id IN (SELECT classe_id FROM avaliacao_classes WHERE avaliacao_id=a.id AND igreja_id=a.igreja_id)"
  + " AND (a.publico_modo<>'ALUNOS' OR p.id IN (SELECT pessoa_id FROM avaliacao_participantes WHERE avaliacao_id=a.id AND igreja_id=a.igreja_id AND tipo='INCLUIDO'))"
  + " AND p.id NOT IN (SELECT pessoa_id FROM avaliacao_participantes WHERE avaliacao_id=a.id AND igreja_id=a.igreja_id AND tipo='EXCLUIDO')").bind(id, church).first();
 return Number(row?.n ?? 0);
}

export async function participantsOf(env, church, id) {
 const rows = await env.DB.prepare("SELECT ap.pessoa_id AS id,ap.tipo,p.nome,p.classe_id FROM avaliacao_participantes ap JOIN pessoas p ON p.id=ap.pessoa_id AND p.igreja_id=ap.igreja_id WHERE ap.igreja_id=? AND ap.avaliacao_id=? ORDER BY p.nome COLLATE NOCASE").bind(church, id).all();
 const map = r => ({id: r.id, nome: r.nome, classe_id: r.classe_id});
 return {alunos: rows.results.filter(r => r.tipo === "INCLUIDO").map(map), exclusoes: rows.results.filter(r => r.tipo === "EXCLUIDO").map(map)};
}

const inScope = (scope, id) => scope === null || scope.has(id);

// Resolve o público pedido em classes efetivas e participantes individuais (INCLUIDO/EXCLUIDO).
// `current` = {ids, alunos, exclusoes} na edição; campos ausentes do corpo mantêm o valor atual.
export async function resolveAudience(env, actor, scope, mode, body, current) {
 const church = actor.igreja_id;
 const students = async ids => ids.length ? (await env.DB.prepare("SELECT p.id,p.classe_id FROM pessoas p WHERE p.igreja_id=? AND " + ACTIVE_STUDENT + " AND p.id IN (" + ids.map(() => "?").join(",") + ")").bind(church, ...ids).all()).results : [];
 const list = (key, fallback) => Object.hasOwn(body, key) ? body[key] : fallback;
 const parseIds = (value, min, label) => {
  if (!Array.isArray(value) || value.length < min || value.length > 500 || !value.every(isId)) return {error: min ? "Selecione de " + min + " a 500 " + label + "." : "Informe no máximo 500 " + label + "."};
  return {ids: [...new Set(value)]};
 };
 if (mode === "ALUNOS") {
  const parsed = parseIds(list("alunos", current?.alunos ?? []), 1, "alunos");
  if (parsed.error) return {error: parsed.error};
  const found = await students(parsed.ids);
  if (found.length !== parsed.ids.length) return {error: "Um ou mais alunos não pertencem à sua igreja ou estão inativos."};
  if (found.some(s => !s.classe_id || !inScope(scope, s.classe_id))) return {error: "Você só pode selecionar alunos das classes sob sua responsabilidade."};
  return {classIds: [...new Set(found.map(s => s.classe_id))], participantes: parsed.ids.map(id => ({pessoa_id: id, tipo: "INCLUIDO"}))};
 }
 let classIds;
 if (mode === "TODAS") {
  const rows = (await env.DB.prepare("SELECT id FROM classes WHERE igreja_id=? AND ativa=1 ORDER BY nome COLLATE NOCASE").bind(church).all()).results;
  classIds = rows.map(r => r.id).filter(id => inScope(scope, id));
  if (!classIds.length) return {error: "Nenhuma classe sob sua responsabilidade foi encontrada."};
 } else {
  const value = list("classes", current?.ids);
  if (!Array.isArray(value) || value.length < 1 || value.length > 50 || !value.every(isId)) return {error: "Selecione de 1 a 50 classes."};
  classIds = [...new Set(value)];
 }
 const parsed = parseIds(list("exclusoes", current?.exclusoes ?? []), 0, "alunos excluídos");
 if (parsed.error) return {error: parsed.error};
 const found = await students(parsed.ids);
 if (found.length !== parsed.ids.length) return {error: "Um ou mais alunos excluídos não pertencem à sua igreja ou estão inativos."};
 // Exclusões de alunos fora das classes escolhidas deixam de fazer sentido e são descartadas.
 const exclusoes = found.filter(s => classIds.includes(s.classe_id)).map(s => ({pessoa_id: s.id, tipo: "EXCLUIDO"}));
 return {classIds, participantes: exclusoes};
}

export const participantOps = (env, church, id, participantes, now, guard = null) => [
 env.DB.prepare("DELETE FROM avaliacao_participantes WHERE avaliacao_id=? AND igreja_id=?" + (guard ? " AND " + guard.sql : "")).bind(id, church, ...(guard?.args ?? [])),
 ...participantes.map(p => env.DB.prepare("INSERT INTO avaliacao_participantes(avaliacao_id,igreja_id,pessoa_id,tipo,created_at) SELECT ?,?,?,?,?" + (guard ? " WHERE " + guard.sql : "")).bind(id, church, p.pessoa_id, p.tipo, now, ...(guard?.args ?? [])))
];

async function selectableStudents(env, actor, scope, url) {
 const filter = (url.searchParams.get("classes") || "").split(",").filter(Boolean);
 if (filter.length > 200 || !filter.every(isId)) return fail("Filtro de classes inválido.", 400);
 const args = [actor.igreja_id];
 let where = "p.igreja_id=? AND " + ACTIVE_STUDENT + " AND c.ativa=1";
 if (filter.length) { where += " AND p.classe_id IN (" + filter.map(() => "?").join(",") + ")"; args.push(...filter); }
 const rows = (await env.DB.prepare("SELECT p.id,p.nome,p.classe_id,c.nome AS classe_nome FROM pessoas p JOIN classes c ON c.id=p.classe_id AND c.igreja_id=p.igreja_id WHERE " + where + " ORDER BY p.nome COLLATE NOCASE LIMIT 2000").bind(...args).all()).results;
 return reply({items: rows.filter(r => inScope(scope, r.classe_id))});
}

// ---------- Configuração da igreja ----------

async function settingsRoutes(env, actor, method, req) {
 if (method === "GET") return reply({fuso_horario: await churchTimeZone(env, actor.igreja_id), padrao: DEFAULT_TIME_ZONE, pode_alterar: actor.perfil === "ADMIN"});
 if (method !== "PUT") return fail("Operação indisponível.", 404);
 if (actor.perfil !== "ADMIN") return fail("Somente o administrador da igreja altera o fuso horário das avaliações.", 403);
 const body = await readBody(req);
 if (!body || !isValidTimeZone(body.fuso_horario)) return fail("Fuso horário inválido. Use um identificador IANA, como America/Sao_Paulo.", 400);
 const now = new Date().toISOString(), before = await churchTimeZone(env, actor.igreja_id);
 await env.DB.batch([
  env.DB.prepare("INSERT INTO avaliacao_configuracoes(igreja_id,fuso_horario,ranking_habilitado,atualizado_por,updated_at) VALUES (?,?,0,?,?) ON CONFLICT(igreja_id) DO UPDATE SET fuso_horario=excluded.fuso_horario,atualizado_por=excluded.atualizado_por,updated_at=excluded.updated_at").bind(actor.igreja_id, body.fuso_horario, actor.id, now),
  event(env, actor.igreja_id, null, actor.id, "FUSO_HORARIO_ALTERADO", {antes: before, depois: body.fuso_horario}, now)
 ]);
 return reply({fuso_horario: body.fuso_horario, padrao: DEFAULT_TIME_ZONE, pode_alterar: true});
}

// ---------- Publicação ----------

// Impressão digital das questões: qualquer edição entre a conferência e a gravação cancela a publicação.
const FINGERPRINT = "(SELECT COALESCE(group_concat(s,'|'),'') FROM (SELECT id||':'||versao||':'||ordem||':'||pontuacao AS s FROM avaliacao_questoes WHERE igreja_id=? AND avaliacao_id=? AND excluida_em IS NULL ORDER BY id))";

async function publicationContext(env, actor, scope, found, now) {
 const church = actor.igreja_id, id = found.row.id;
 const fp = (await env.DB.prepare("SELECT " + FINGERPRINT + " AS fp").bind(church, id).first()).fp;
 const questions = await assessmentQuestions(env, church, id);
 const summary = assessmentSummary(Number(found.row.pontuacao_maxima), questions);
 const eligible = await eligibleCount(env, church, id);
 const authorized = canEdit(actor, found.row, found.ids, scope ?? new Set());
 const pendencias = publicationIssues({row: found.row, summary, questions, eligible, authorized, now});
 const schedule = scheduleFor(found.row, now);
 const participantes = await participantsOf(env, church, id);
 const resumo = {
  titulo: found.row.titulo, total_questoes: questions.length, pontuacao_maxima: Number(found.row.pontuacao_maxima),
  pontuacao_distribuida: summary.pontuacao_distribuida, nota_minima: Number(found.row.nota_minima), classes: found.classes,
  publico_modo: found.row.publico_modo, alunos_selecionados: participantes.alunos.length, alunos_excluidos: participantes.exclusoes.length,
  alunos_elegiveis: eligible, modo: schedule.modo, libera_em: schedule.libera_em, encerra_em: schedule.encerra_em,
  duracao_minutos: found.row.duracao_minutos, tentativas_max: Number(found.row.tentativas_max), permite_biblia: Number(found.row.permite_biblia) === 1,
  exibicao_resultado: found.row.exibicao_resultado, fuso_horario: await churchTimeZone(env, church)
 };
 return {fp, questions, summary, eligible, pendencias, schedule, participantes, resumo};
}

async function publicationCheck(env, actor, scope, id) {
 const found = await findForActor(env, actor, scope, id);
 if (!found) return fail("Avaliação não encontrada.", 404);
 const now = new Date().toISOString();
 const ctx = await publicationContext(env, actor, scope, found, now);
 return reply({pode_publicar: ctx.pendencias.length === 0, pendencias: ctx.pendencias, resumo: ctx.resumo, versao: found.row.versao, verificado_em: now});
}

async function publish(env, actor, scope, id, req) {
 const body = await readBody(req);
 if (!body || !Number.isInteger(body.versao)) return fail("Informe a versão da avaliação.", 400);
 if (body.confirmacao !== true) return fail("Confirme a publicação depois de revisar o resumo.", 400);
 const found = await findForActor(env, actor, scope, id);
 if (!found) return fail("Avaliação não encontrada.", 404);
 if (!canEdit(actor, found.row, found.ids, scope ?? new Set())) return fail("Você não possui permissão para publicar esta avaliação.", 403);
 if (found.row.status !== "RASCUNHO") return fail("Esta avaliação já foi publicada.", 409);
 if (found.row.versao !== body.versao) return fail(STALE, 409, {versao_atual: found.row.versao});
 const now = new Date().toISOString(), church = actor.igreja_id;
 const ctx = await publicationContext(env, actor, scope, found, now);
 if (ctx.pendencias.length) return fail("A avaliação possui pendências que impedem a publicação.", 422, {pendencias: ctx.pendencias});
 const snapshot = buildSnapshot(found.row, {classes: found.classes, participantes: [...ctx.participantes.alunos.map(p => ({id: p.id, tipo: "INCLUIDO"})), ...ctx.participantes.exclusoes.map(p => ({id: p.id, tipo: "EXCLUIDO"}))], questions: ctx.questions, schedule: ctx.schedule, eligible: ctx.eligible});
 const configJson = JSON.stringify(snapshot.configuracao), questoesJson = JSON.stringify(snapshot.questoes);
 const hash = await sha256Hex(configJson + "\n" + questoesJson);
 const versionId = crypto.randomUUID(), op = crypto.randomUUID();
 const imediata = ctx.schedule.modo === "IMEDIATA";
 const results = await env.DB.batch([
  env.DB.prepare("UPDATE avaliacoes SET status=?,libera_em=?,liberada_em=?,publicada_em=?,publicada_por=?,versao_publicada_id=?,encerramento_modo=NULL,atualizado_por=?,updated_at=?,versao=versao+1,operacao_id=? WHERE id=? AND igreja_id=? AND versao=? AND status='RASCUNHO' AND cancelada_em IS NULL AND " + FINGERPRINT + "=?")
   .bind(imediata ? "LIBERADA" : "AGENDADA", ctx.schedule.libera_em, imediata ? now : null, now, actor.id, versionId, actor.id, now, op, id, church, body.versao, church, id, ctx.fp),
  env.DB.prepare("INSERT INTO avaliacao_versoes(id,igreja_id,avaliacao_id,numero,configuracao_json,questoes_json,total_questoes,pontuacao_total,hash,publicada_por,created_at) SELECT ?,?,?,(SELECT COALESCE(MAX(numero),0)+1 FROM avaliacao_versoes WHERE avaliacao_id=?),?,?,?,?,?,?,? WHERE " + OP)
   .bind(versionId, church, id, id, configJson, questoesJson, ctx.questions.length, ctx.summary.pontuacao_distribuida, hash, actor.id, now, id, op),
  event(env, church, id, actor.id, imediata ? "PUBLICADA_IMEDIATA" : "PUBLICADA_AGENDADA", {libera_em: ctx.schedule.libera_em, encerra_em: ctx.schedule.encerra_em, versao_publicada_id: versionId, hash, total_questoes: ctx.questions.length, alunos_elegiveis: ctx.eligible}, now, OP, [id, op])
 ]);
 if (!results[0]?.meta?.changes) return fail("A avaliação ou suas questões foram alteradas durante a publicação. Revise o resumo e confirme novamente.", 409);
 return reply({ok: true, situacao: imediata ? "DISPONIVEL" : "AGENDADA", versao_publicada_id: versionId, hash});
}

// ---------- Demais transições ----------

async function actionContext(env, actor, scope, id, req) {
 const body = await readBody(req);
 if (!body || !Number.isInteger(body.versao)) return {error: fail("Informe a versão da avaliação.", 400)};
 const found = await findForActor(env, actor, scope, id);
 if (!found) return {error: fail("Avaliação não encontrada.", 404)};
 if (!canEdit(actor, found.row, found.ids, scope ?? new Set())) return {error: fail("Você não possui permissão para esta operação.", 403)};
 const now = new Date().toISOString();
 return {body, found, now, sit: situacao(found.row, now)};
}

const stale = (ctx) => ctx.found.row.versao !== ctx.body.versao ? fail(STALE, 409, {versao_atual: ctx.found.row.versao}) : null;
const wrongState = (sit, allowed, msg) => allowed.includes(sit) ? null : fail(msg, 409, {situacao: sit});

async function runTransition(env, actor, ctx, {sets, args, from, tipo, detalhes}) {
 const op = crypto.randomUUID(), church = actor.igreja_id, id = ctx.found.row.id;
 const results = await env.DB.batch([
  env.DB.prepare("UPDATE avaliacoes SET " + sets + ",atualizado_por=?,updated_at=?,versao=versao+1,operacao_id=? WHERE id=? AND igreja_id=? AND versao=? AND " + from)
   .bind(...args, actor.id, ctx.now, op, id, church, ctx.body.versao),
  event(env, church, id, actor.id, tipo, detalhes, ctx.now, OP, [id, op])
 ]);
 if (!results[0]?.meta?.changes) return fail(STALE, 409);
 return reply({ok: true});
}

const openAttempts = async (env, church, id) => Number((await env.DB.prepare("SELECT COUNT(*) AS n FROM avaliacao_tentativas WHERE igreja_id=? AND avaliacao_id=? AND status='EM_ANDAMENTO'").bind(church, id).first())?.n ?? 0);

function isoOrNull(value) {
 if (value === null || value === undefined || value === "") return {value: null};
 if (typeof value !== "string" || value.length > 40 || !Number.isFinite(Date.parse(value))) return {error: true};
 return {value: new Date(value).toISOString()};
}

async function reschedule(env, actor, scope, id, req) {
 const ctx = await actionContext(env, actor, scope, id, req);
 if (ctx.error) return ctx.error;
 const bad = wrongState(ctx.sit, ["AGENDADA", "DISPONIVEL"], "Somente avaliações agendadas ou disponíveis podem ser reagendadas.") || stale(ctx);
 if (bad) return bad;
 const row = ctx.found.row, end = isoOrNull(ctx.body.encerra_em);
 if (end.error) return fail("Data e horário de encerramento inválidos.", 400);
 const antes = {libera_em: row.libera_em, encerra_em: row.encerra_em};
 if (ctx.sit === "AGENDADA") {
  const start = isoOrNull(ctx.body.libera_em);
  if (start.error || !start.value) return fail("Informe a nova data e o horário de liberação.", 400);
  const issues = scheduleIssues({modo: "AGENDADA", libera_em: start.value, encerra_em: end.value, duracao_minutos: row.duracao_minutos}, ctx.now);
  if (issues.length) return fail(issues[0], 400, {detalhes: issues});
  return runTransition(env, actor, ctx, {sets: "libera_em=?,encerra_em=?,modo_liberacao='AGENDADA'", args: [start.value, end.value], from: "status='AGENDADA'", tipo: "REAGENDADA", detalhes: {antes, depois: {libera_em: start.value, encerra_em: end.value}}});
 }
 // Disponível: só o encerramento muda. Com tentativas em andamento, o encerramento só pode ser adiado.
 if (end.value && end.value <= ctx.now) return fail("O novo encerramento precisa estar no futuro.", 400);
 const open = await openAttempts(env, actor.igreja_id, id);
 if (open && end.value && (!row.encerra_em ? true : end.value < row.encerra_em)) return fail("Há " + open + " aluno(s) com tentativa em andamento. O encerramento só pode ser adiado, nunca antecipado.", 409, {tentativas_em_andamento: open});
 return runTransition(env, actor, ctx, {sets: "encerra_em=?", args: [end.value], from: "status='LIBERADA'", tipo: "ENCERRAMENTO_REAGENDADO", detalhes: {antes, depois: {libera_em: row.libera_em, encerra_em: end.value}, tentativas_em_andamento: open}});
}

async function releaseNow(env, actor, scope, id, req) {
 const ctx = await actionContext(env, actor, scope, id, req);
 if (ctx.error) return ctx.error;
 const bad = wrongState(ctx.sit, ["AGENDADA"], "Somente avaliações agendadas podem ser liberadas agora.") || stale(ctx);
 if (bad) return bad;
 const row = ctx.found.row;
 if (row.encerra_em && row.encerra_em <= ctx.now) return fail("O encerramento já passou. Reagende antes de liberar.", 409);
 return runTransition(env, actor, ctx, {sets: "status='LIBERADA',libera_em=?,liberada_em=?,modo_liberacao='MANUAL'", args: [ctx.now, ctx.now], from: "status='AGENDADA'", tipo: "LIBERADA_MANUALMENTE", detalhes: {libera_em_agendada: row.libera_em}});
}

async function unschedule(env, actor, scope, id, req) {
 const ctx = await actionContext(env, actor, scope, id, req);
 if (ctx.error) return ctx.error;
 const bad = wrongState(ctx.sit, ["AGENDADA"], "Somente avaliações agendadas têm agendamento para cancelar.") || stale(ctx);
 if (bad) return bad;
 // A versão publicada continua guardada no histórico; uma nova publicação gera a versão seguinte.
 return runTransition(env, actor, ctx, {sets: "status='RASCUNHO',publicada_em=NULL,publicada_por=NULL,versao_publicada_id=NULL", args: [], from: "status='AGENDADA'", tipo: "AGENDAMENTO_CANCELADO", detalhes: {libera_em: ctx.found.row.libera_em, versao_publicada_id: ctx.found.row.versao_publicada_id}});
}

async function closeNow(env, actor, scope, id, req) {
 const ctx = await actionContext(env, actor, scope, id, req);
 if (ctx.error) return ctx.error;
 const bad = wrongState(ctx.sit, ["DISPONIVEL"], "Somente avaliações disponíveis podem ser encerradas.") || stale(ctx);
 if (bad) return bad;
 if (ctx.body.confirmacao !== true) return fail("Confirme o encerramento.", 400);
 const open = await openAttempts(env, actor.igreja_id, id);
 const done = await runTransition(env, actor, ctx, {sets: "status='ENCERRADA',encerrada_em=?,encerramento_modo='MANUAL'", args: [ctx.now], from: "status='LIBERADA'", tipo: "ENCERRADA_MANUALMENTE", detalhes: {encerra_em_previsto: ctx.found.row.encerra_em, tentativas_em_andamento: open}});
 if (done.ok) await audienceSnapshot(env, actor.igreja_id, "a.id=? AND a.igreja_id=? AND a.status='ENCERRADA'", [id, actor.igreja_id], ctx.now).run();
 return done;
}

async function cancel(env, actor, scope, id, req) {
 const ctx = await actionContext(env, actor, scope, id, req);
 if (ctx.error) return ctx.error;
 const bad = wrongState(ctx.sit, ["AGENDADA", "DISPONIVEL"], "Somente avaliações agendadas ou disponíveis podem ser canceladas.") || stale(ctx);
 if (bad) return bad;
 if (ctx.body.confirmacao !== true) return fail("Confirme o cancelamento.", 400);
 const motivo = typeof ctx.body.motivo === "string" ? ctx.body.motivo.trim().slice(0, 500) : "";
 const open = await openAttempts(env, actor.igreja_id, id);
 return runTransition(env, actor, ctx, {sets: "status='ENCERRADA',cancelada_em=?,cancelada_por=?,motivo_cancelamento=?,encerrada_em=COALESCE(encerrada_em,?)", args: [ctx.now, actor.id, motivo || null, ctx.now], from: "status IN ('AGENDADA','LIBERADA') AND cancelada_em IS NULL", tipo: "CANCELADA", detalhes: {situacao_anterior: ctx.sit, motivo: motivo || null, tentativas_em_andamento: open}});
}

// ---------- Duplicar ----------

async function duplicate(env, actor, scope, id, req, createFrom) {
 const found = await findForActor(env, actor, scope, id);
 if (!found) return fail("Avaliação não encontrada.", 404);
 if (!canEdit(actor, found.row, found.ids, scope ?? new Set())) return fail("Você não possui permissão para duplicar esta avaliação.", 403);
 const row = found.row, church = actor.igreja_id;
 const participantes = await participantsOf(env, church, id);
 const body = {
  ...Object.fromEntries(["descricao", "instrucoes", "congregacao_id", "trimestre_id", "aula_id", "duracao_minutos", "tentativas_max", "pontuacao_maxima", "nota_minima", "exibicao_resultado", "publico_modo", "politica_nota"].map(k => [k, row[k] ?? (k === "politica_nota" ? "MAIOR" : row[k])])),
  ...Object.fromEntries(["embaralhar_questoes", "embaralhar_alternativas", "permite_biblia", "permite_voltar", "permite_revisar", "exigir_todas", "exibir_nota", "exibir_respostas", "exibir_comentarios", "exibir_ranking", "exibir_respostas_aluno", "exibir_explicacoes", "exibir_referencias", "exibir_situacao"].map(k => [k, Number(row[k]) === 1])),
  titulo: ("Cópia de " + row.titulo).slice(0, 200), modo_liberacao: "MANUAL", libera_em: null, encerra_em: null,
  classes: found.ids, alunos: participantes.alunos.map(p => p.id), exclusoes: participantes.exclusoes.map(p => p.id)
 };
 if (body.publico_modo === "TODAS") body.publico_modo = "CLASSES"; // a cópia mantém exatamente as classes da original
 return createFrom(body, req.headers.get("Idempotency-Key"), async (newId, now) => [
  ...await copyQuestionsOps(env, {church, fromId: id, toId: newId, trimestre: row.trimestre_id, actorId: actor.id, now}),
  env.DB.prepare("UPDATE avaliacoes SET distribuicao_pontos=? WHERE id=? AND igreja_id=?").bind(row.distribuicao_pontos ?? "AUTOMATICA", newId, church),
  event(env, church, newId, actor.id, "DUPLICADA", {origem_avaliacao_id: id}, now),
  event(env, church, id, actor.id, "DUPLICADA_PARA", {nova_avaliacao_id: newId}, now)
 ]);
}

// ---------- Versões publicadas ----------

async function versions(env, actor, scope, id, vid) {
 const found = await findForActor(env, actor, scope, id);
 if (!found) return fail("Avaliação não encontrada.", 404);
 const church = actor.igreja_id;
 if (!vid) {
  const rows = await env.DB.prepare("SELECT v.id,v.numero,v.total_questoes,v.pontuacao_total,v.hash,v.created_at,p.nome AS publicada_por_nome FROM avaliacao_versoes v LEFT JOIN pessoas p ON p.id=v.publicada_por AND p.igreja_id=v.igreja_id WHERE v.igreja_id=? AND v.avaliacao_id=? ORDER BY v.numero DESC").bind(church, id).all();
  return reply({items: rows.results.map(r => ({...r, vigente: r.id === found.row.versao_publicada_id}))});
 }
 if (!isId(vid)) return fail("Versão inválida.", 400);
 const v = await env.DB.prepare("SELECT * FROM avaliacao_versoes WHERE igreja_id=? AND avaliacao_id=? AND id=?").bind(church, id, vid).first();
 if (!v) return fail("Versão não encontrada.", 404);
 const {configuracao_json, questoes_json, ...meta} = v;
 return reply({...meta, configuracao: JSON.parse(configuracao_json), questoes: JSON.parse(questoes_json), vigente: v.id === found.row.versao_publicada_id});
}

// Rotas antes da validação do id (não são avaliações).
export async function lifecycleCollectionRoutes(env, actor, scope, parts, method, req, url) {
 const [, , name] = parts;
 if (name === "alunos" && parts.length === 3 && method === "GET") return selectableStudents(env, actor, scope, url);
 if (name === "configuracoes" && parts.length === 3) return settingsRoutes(env, actor, method, req);
 return null;
}

export async function lifecycleRoutes(env, actor, scope, id, parts, method, req, createFrom) {
 const [, , , action, sub] = parts;
 if (action === "versoes" && method === "GET" && parts.length <= 5) return versions(env, actor, scope, id, sub);
 if (parts.length !== 4) return null;
 if (action === "publicacao" && method === "GET") return publicationCheck(env, actor, scope, id);
 if (method !== "POST") return null;
 switch (action) {
  case "publicar": return publish(env, actor, scope, id, req);
  case "reagendar": return reschedule(env, actor, scope, id, req);
  case "liberar": return releaseNow(env, actor, scope, id, req);
  case "cancelar-agendamento": return unschedule(env, actor, scope, id, req);
  case "encerrar": return closeNow(env, actor, scope, id, req);
  case "cancelar": return cancel(env, actor, scope, id, req);
  case "duplicar": return duplicate(env, actor, scope, id, req, createFrom);
  default: return null;
 }
}
