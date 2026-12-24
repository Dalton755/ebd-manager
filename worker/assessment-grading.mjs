// Missão 06: motor de correção, notas, divulgação e resultados.
// Correção automática (servidor, idempotente), central de correção manual, revisão com justificativa,
// anulação de questões com simulação, divulgação automática/manual/agendada e área de resultados do aluno.
// O gabarito vem exclusivamente do snapshot imutável publicado (avaliacao_versoes); nada aqui o altera.
import {
 gradeQuestion, manualScore, summarize, applyPolicy, annulItem, releaseMode, releaseAt, releaseReached,
 studentVisibility, validateReleaseSettings, fromCents, toCents, RELEASE_REACHED_SQL, ANNUL_POLICIES,
 GRADE_POLICIES, VISIBILITY_FLAGS
} from "./assessment-grading-core.mjs";
import {canEdit, isId} from "./assessment-core.mjs";
import {situacao} from "./assessment-lifecycle-core.mjs";

const reply = (data, status = 200) => Response.json(data, {status, headers: {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}});
const fail = (error, status = 409, extra = {}) => reply({error, ...extra}, status);
const FINISHED = "('ENVIADA','EXPIRADA')";
const json = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };
const readBody = async req => { const b = await req.json().catch(() => null); return b && typeof b === "object" && !Array.isArray(b) ? b : null; };
const event = (env, church, assessmentId, actorId, tipo, detalhes, now, guardSql = "", guardArgs = []) =>
 env.DB.prepare("INSERT INTO avaliacao_eventos(id,igreja_id,avaliacao_id,pessoa_id,tipo,detalhes_json,created_at) SELECT ?,?,?,?,?,?,?" + (guardSql ? " WHERE " + guardSql : "")).bind(crypto.randomUUID(), church, assessmentId, actorId, tipo, JSON.stringify(detalhes), now, ...guardArgs);

async function snapshotOf(env, church, versionId) {
 if (!versionId) return null;
 const row = await env.DB.prepare("SELECT * FROM avaliacao_versoes WHERE igreja_id=? AND id=?").bind(church, versionId).first();
 if (!row) return null;
 return {row, config: json(row.configuracao_json, {}), questions: json(row.questoes_json, [])};
}

// Escala (pontuação máxima) e nota mínima vêm do snapshot publicado; avaliações antigas caem no cadastro.
const settingsOf = (snap, assessment) => ({
 escala: Number(snap?.config?.pontuacao_maxima ?? assessment?.pontuacao_maxima ?? 10),
 nota_minima: Number(snap?.config?.nota_minima ?? assessment?.nota_minima ?? 0)
});

// Aplica anulações registradas aos itens ainda não anulados (histórico gravado antes, na mesma transação).
function annulmentOps(env, church, where, args, actorId, now) {
 const join = "FROM avaliacao_correcao_itens i JOIN avaliacao_anulacoes an ON an.igreja_id=i.igreja_id AND an.avaliacao_id=i.avaliacao_id AND an.questao_id=i.questao_id AND an.versao_publicada_id=(SELECT t.versao_publicada_id FROM avaliacao_tentativas t WHERE t.id=i.tentativa_id) WHERE i.igreja_id=? AND i.anulacao_id IS NULL AND " + where;
 return [
  env.DB.prepare("INSERT INTO avaliacao_correcao_historico(id,igreja_id,avaliacao_id,tentativa_id,questao_id,tipo,pontuacao_anterior_cent,pontuacao_nova_cent,situacao_anterior,situacao_nova,feedback_anterior,feedback_novo,justificativa,autor_id,created_at) SELECT lower(hex(randomblob(16))),i.igreja_id,i.avaliacao_id,i.tentativa_id,i.questao_id,'ANULACAO',i.pontuacao_cent,CASE an.politica WHEN 'DESCONSIDERAR' THEN 0 ELSE i.maximo_cent END,i.situacao,'ANULADA',i.feedback,i.feedback,an.justificativa,?,? " + join).bind(actorId, now, church, ...args),
  env.DB.prepare("UPDATE avaliacao_correcao_itens SET situacao='ANULADA',origem='ANULACAO',anulacao_id=an.id,considerada=CASE an.politica WHEN 'DESCONSIDERAR' THEN 0 ELSE 1 END,pontuacao_cent=CASE an.politica WHEN 'DESCONSIDERAR' THEN 0 ELSE avaliacao_correcao_itens.maximo_cent END,versao=avaliacao_correcao_itens.versao+1,updated_at=? FROM avaliacao_anulacoes an WHERE an.igreja_id=avaliacao_correcao_itens.igreja_id AND an.avaliacao_id=avaliacao_correcao_itens.avaliacao_id AND an.questao_id=avaliacao_correcao_itens.questao_id AND an.versao_publicada_id=(SELECT t.versao_publicada_id FROM avaliacao_tentativas t WHERE t.id=avaliacao_correcao_itens.tentativa_id) AND avaliacao_correcao_itens.igreja_id=? AND avaliacao_correcao_itens.anulacao_id IS NULL AND " + where.replaceAll("i.", "avaliacao_correcao_itens.")).bind(now, church, ...args)
 ];
}

// Totais da tentativa calculados por agregação no próprio UPDATE: atômico mesmo com correções simultâneas.
export async function recomputeAttempt(env, church, attemptId, settings) {
 const now = new Date().toISOString();
 const scale = toCents(settings.escala), min = toCents(settings.nota_minima);
 await env.DB.prepare("UPDATE avaliacao_tentativas SET pontuacao_maxima=g.maxc/100.0,pontuacao_obtida=g.obt/100.0," +
  "nota=CASE WHEN g.maxc>0 THEN round(1.0*g.obt*?/g.maxc)/100.0 END,percentual=CASE WHEN g.maxc>0 THEN round(10000.0*g.obt/g.maxc)/100.0 END," +
  "acertos=g.ac,erros=g.er,nao_respondidas=g.nr,parciais=g.pa,pendentes=g.pe,anuladas=g.an," +
  "correcao_status=CASE WHEN g.pe>0 THEN 'PENDENTE' ELSE 'CONCLUIDA' END," +
  "corrigida_em=CASE WHEN g.pe>0 THEN NULL ELSE COALESCE(avaliacao_tentativas.corrigida_em,?) END," +
  "aprovado=CASE WHEN g.pe=0 AND g.maxc>0 THEN (round(1.0*g.obt*?/g.maxc)>=?) END,versao=avaliacao_tentativas.versao+1,updated_at=? " +
  "FROM (SELECT tentativa_id,SUM(CASE WHEN considerada=1 THEN maximo_cent ELSE 0 END) maxc,SUM(CASE WHEN considerada=1 THEN COALESCE(pontuacao_cent,0) ELSE 0 END) obt," +
  "SUM(situacao='CORRETA') ac,SUM(situacao='INCORRETA') er,SUM(situacao='EM_BRANCO') nr,SUM(situacao='PARCIAL') pa,SUM(situacao='PENDENTE') pe,SUM(situacao='ANULADA') an " +
  "FROM avaliacao_correcao_itens WHERE igreja_id=? AND tentativa_id=? GROUP BY tentativa_id) g WHERE avaliacao_tentativas.id=g.tentativa_id AND avaliacao_tentativas.igreja_id=?")
  .bind(scale, now, scale, min, now, church, attemptId, church).run();
}

const attemptCents = t => ({
 id: t.id, numero: t.numero, completa: t.correcao_status === "CONCLUIDA",
 nota_cent: t.nota === null || t.nota === undefined ? null : toCents(t.nota),
 percentual_cent: t.percentual === null || t.percentual === undefined ? null : toCents(t.percentual),
 pontuacao_cent: toCents(t.pontuacao_obtida ?? 0), pontuacao_maxima_cent: toCents(t.pontuacao_maxima ?? 0)
});

// Resultado do aluno conforme a política de nota. Gravado com proteção otimista sobre as versões das tentativas.
export async function recomputeResult(env, church, assessment, personId, settings) {
 const db = env.DB;
 for (let round = 0; round < 5; round++) {
  const rows = (await db.prepare("SELECT * FROM avaliacao_tentativas WHERE igreja_id=? AND avaliacao_id=? AND pessoa_id=? ORDER BY id").bind(church, assessment.id, personId).all()).results;
  const fingerprint = rows.map(r => r.id + ":" + r.versao).join(",");
  const graded = rows.filter(r => ["ENVIADA", "EXPIRADA"].includes(r.status) && r.correcao_status);
  const policy = GRADE_POLICIES.includes(assessment.politica_nota) ? assessment.politica_nota : "MAIOR";
  const result = applyPolicy(graded.map(attemptCents), policy, settings.nota_minima);
  if (!result) return null;
  const chosen = graded.find(r => r.id === result.tentativa_id);
  const seconds = chosen?.finalizada_em && chosen?.iniciada_em ? Math.max(0, Math.round((Date.parse(chosen.finalizada_em) - Date.parse(chosen.iniciada_em)) / 1000)) : null;
  const now = new Date().toISOString();
  const r = await db.prepare("INSERT INTO avaliacao_resultados(id,igreja_id,avaliacao_id,pessoa_id,tentativa_id,pontuacao,nota,aprovado,status,tempo_segundos,pontuacao_maxima,percentual,politica_nota,tentativas,created_at,updated_at) " +
   "SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE COALESCE((SELECT group_concat(x,',') FROM (SELECT id||':'||versao x FROM avaliacao_tentativas WHERE igreja_id=? AND avaliacao_id=? AND pessoa_id=? ORDER BY id)),'')=? " +
   "ON CONFLICT(avaliacao_id,pessoa_id) DO UPDATE SET tentativa_id=excluded.tentativa_id,pontuacao=excluded.pontuacao,nota=excluded.nota,aprovado=excluded.aprovado,status=excluded.status,tempo_segundos=excluded.tempo_segundos,pontuacao_maxima=excluded.pontuacao_maxima,percentual=excluded.percentual,politica_nota=excluded.politica_nota,tentativas=excluded.tentativas,updated_at=excluded.updated_at," +
   "publicado_em=CASE WHEN excluded.status='FINAL' THEN avaliacao_resultados.publicado_em END")
   .bind(crypto.randomUUID(), church, assessment.id, personId, result.tentativa_id, fromCents(result.pontuacao_cent), fromCents(result.nota_cent), result.aprovado, result.status, seconds,
    fromCents(result.pontuacao_maxima_cent), fromCents(result.percentual_cent), policy, result.tentativas, now, now, church, assessment.id, personId, fingerprint).run();
  if (r.meta.changes) return result;
 }
 throw Error("Não foi possível consolidar o resultado: alterações simultâneas.");
}

// Correção automática de uma tentativa entregue. Idempotente: itens únicos por (tentativa, questão).
export async function gradeAttempt(env, church, attempt) {
 const db = env.DB;
 const snap = await snapshotOf(env, church, attempt.versao_publicada_id);
 const assessment = await db.prepare("SELECT * FROM avaliacoes WHERE igreja_id=? AND id=?").bind(church, attempt.avaliacao_id).first();
 if (!snap || !assessment) return false;
 const answers = new Map((await db.prepare("SELECT questao_id,resposta_json FROM avaliacao_respostas WHERE igreja_id=? AND tentativa_id=?").bind(church, attempt.id).all()).results.map(r => [r.questao_id, json(r.resposta_json, null)]));
 const now = new Date().toISOString(), op = crypto.randomUUID();
 const ops = [];
 snap.questions.forEach((q, index) => {
  const g = gradeQuestion(q, answers.get(q.id) ?? null);
  ops.push(db.prepare("INSERT OR IGNORE INTO avaliacao_correcao_itens(id,igreja_id,avaliacao_id,tentativa_id,pessoa_id,questao_id,numero,tipo,maximo_cent,pontuacao_cent,automatica_cent,situacao,origem,considerada,corrigida_em,operacao_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'AUTOMATICA',1,?,?,?,?)")
   .bind(crypto.randomUUID(), church, attempt.avaliacao_id, attempt.id, attempt.pessoa_id, q.id, q.numero ?? index + 1, q.tipo, g.maximo_cent, g.pontuacao_cent, g.pontuacao_cent, g.situacao, g.situacao === "PENDENTE" ? null : now, op, now, now));
 });
 ops.push(db.prepare("INSERT INTO avaliacao_correcao_historico(id,igreja_id,avaliacao_id,tentativa_id,questao_id,tipo,pontuacao_nova_cent,situacao_nova,created_at) SELECT lower(hex(randomblob(16))),igreja_id,avaliacao_id,tentativa_id,questao_id,'AUTOMATICA',pontuacao_cent,situacao,? FROM avaliacao_correcao_itens WHERE igreja_id=? AND tentativa_id=? AND operacao_id=?").bind(now, church, attempt.id, op));
 ops.push(...annulmentOps(env, church, "i.tentativa_id=?", [attempt.id], null, now));
 await db.batch(ops);
 const settings = settingsOf(snap, assessment);
 await recomputeAttempt(env, church, attempt.id, settings);
 await recomputeResult(env, church, assessment, attempt.pessoa_id, settings);
 return true;
}

// Executada a cada requisição (como syncSchedules/syncAttempts): corrige entregas novas e registra divulgações alcançadas.
export async function syncGrading(env, church) {
 const pending = (await env.DB.prepare("SELECT * FROM avaliacao_tentativas WHERE igreja_id=? AND status IN " + FINISHED + " AND correcao_status IS NULL ORDER BY finalizada_em LIMIT 25").bind(church).all()).results;
 let corrigidas = 0;
 for (const t of pending) if (await gradeAttempt(env, church, t)) corrigidas++;
 const now = new Date().toISOString();
 const published = await env.DB.prepare("UPDATE avaliacao_resultados SET publicado_em=? WHERE igreja_id=? AND publicado_em IS NULL AND status='FINAL' AND EXISTS (SELECT 1 FROM avaliacoes a WHERE a.id=avaliacao_resultados.avaliacao_id AND a.igreja_id=avaliacao_resultados.igreja_id AND " + RELEASE_REACHED_SQL("?") + ")").bind(now, church, now).run();
 return {corrigidas, divulgadas: published?.meta?.changes ?? 0, pendentes: pending.length};
}

// ---------- Permissões ----------

// Missão 07: o professor acessa somente alunos das classes pelas quais responde hoje (classScope é calculado a cada requisição).
// Ter criado a avaliação não garante acesso permanente: quem perde a classe perde também o acesso aos resultados dela.
export const studentInScope = (scope, classeId) => scope === null || Boolean(classeId && scope.has(classeId));
export const scopeSql = (scope, args, column = "p.classe_id") => {
 if (scope === null) return "1=1";
 const ids = [...scope];
 if (!ids.length) return "0=1";
 args.push(...ids);
 return column + " IN (" + ids.map(() => "?").join(",") + ")";
};

async function assessmentClassIds(env, church, id) {
 return (await env.DB.prepare("SELECT classe_id FROM avaliacao_classes WHERE igreja_id=? AND avaliacao_id=?").bind(church, id).all()).results.map(r => r.classe_id);
}

// ---------- Central de correção ----------

const ITEM_VIEW = i => ({
 questao_id: i.questao_id, numero: i.numero, tipo: i.tipo, maximo: fromCents(i.maximo_cent), pontuacao: fromCents(i.pontuacao_cent),
 automatica: fromCents(i.automatica_cent), situacao: i.situacao, origem: i.origem, considerada: i.considerada === 1, feedback: i.feedback,
 corretor: i.corretor_nome ?? null, corrigida_em: i.corrigida_em, versao: i.versao
});

const DASHBOARD_FILTERS = ["PENDENTE", "CORRIGIDA", "DIVULGADA", "APROVADO", "ABAIXO"];
export const PAGE_SIZE = 50;
export const pageOf = url => {
 const page = Math.max(1, Math.min(100000, Number.parseInt(url.searchParams.get("pagina") ?? "1", 10) || 1));
 const size = Math.max(10, Math.min(100, Number.parseInt(url.searchParams.get("por_pagina") ?? String(PAGE_SIZE), 10) || PAGE_SIZE));
 return {page, size, offset: (page - 1) * size};
};

// Missão 07: indicadores por agregação SQL (sem teto de registros) e lista paginada.
async function dashboard(env, actor, scope, url) {
 const church = actor.igreja_id, now = new Date().toISOString();
 const args = [church];
 let where = "t.igreja_id=? AND t.status IN " + FINISHED + " AND " + scopeSql(scope, args);
 const filters = {};
 for (const [key, column] of [["avaliacao_id", "t.avaliacao_id"], ["classe_id", "p.classe_id"], ["aluno_id", "t.pessoa_id"]]) {
  const value = url.searchParams.get(key);
  if (!value) continue;
  if (!isId(value)) return fail("Filtro inválido.", 400);
  where += " AND " + column + "=?"; args.push(value); filters[key] = value;
 }
 for (const [key, op] of [["de", ">="], ["ate", "<="]]) {
  const value = url.searchParams.get(key);
  if (!value) continue;
  const d = new Date(value);
  if (!Number.isFinite(d.getTime()) || value.length > 40) return fail("Período inválido.", 400);
  where += " AND t.finalizada_em" + op + "?"; args.push(d.toISOString());
 }
 const sit = url.searchParams.get("situacao");
 if (sit && !DASHBOARD_FILTERS.includes(sit)) return fail("Filtro de situação inválido.", 400);
 const released = RELEASE_REACHED_SQL("?");
 const from = "FROM avaliacao_tentativas t JOIN avaliacoes a ON a.id=t.avaliacao_id AND a.igreja_id=t.igreja_id JOIN pessoas p ON p.id=t.pessoa_id AND p.igreja_id=t.igreja_id ";
 const [totals, people] = await Promise.all([
  env.DB.prepare("SELECT count(*) AS entregues,COALESCE(SUM(COALESCE(t.correcao_status,'')<>'CONCLUIDA'),0) AS pendentes,COALESCE(SUM(t.correcao_status='CONCLUIDA'),0) AS corrigidas " + from + "WHERE " + where).bind(...args).first(),
  env.DB.prepare("SELECT count(*) AS alunos,COALESCE(SUM(r.status='FINAL' AND " + released + "),0) AS divulgados,COALESCE(SUM(r.status='FINAL' AND r.aprovado=1),0) AS aprovados,COALESCE(SUM(r.status='FINAL' AND r.aprovado=0),0) AS abaixo," +
   "SUM(r.status='FINAL') AS finais,round(AVG(CASE WHEN r.status='FINAL' THEN r.percentual END),2) AS media " +
   "FROM (SELECT DISTINCT t.avaliacao_id,t.pessoa_id " + from + "WHERE " + where + ") x JOIN avaliacoes a ON a.id=x.avaliacao_id AND a.igreja_id=? LEFT JOIN avaliacao_resultados r ON r.avaliacao_id=x.avaliacao_id AND r.pessoa_id=x.pessoa_id AND r.igreja_id=a.igreja_id").bind(now, ...args, church).first()
 ]);
 const indicadores = {
  entregues: totals.entregues, pendentes: totals.pendentes, corrigidas: totals.corrigidas,
  divulgados: people.divulgados, aprovados: people.aprovados, abaixo_minima: people.abaixo,
  media_aproveitamento: people.finais ? people.media : null, alunos: people.alunos
 };
 const sitSql = {PENDENTE: "COALESCE(t.correcao_status,'')<>'CONCLUIDA'", CORRIGIDA: "t.correcao_status='CONCLUIDA'", DIVULGADA: "r.status='FINAL' AND " + released,
  APROVADO: "r.status='FINAL' AND r.aprovado=1", ABAIXO: "r.status='FINAL' AND r.aprovado=0"}[sit] ?? "1=1";
 const sitArgs = sit === "DIVULGADA" ? [now] : [];
 const listFrom = from + "LEFT JOIN classes c ON c.id=p.classe_id AND c.igreja_id=p.igreja_id LEFT JOIN avaliacao_resultados r ON r.avaliacao_id=t.avaliacao_id AND r.pessoa_id=t.pessoa_id AND r.igreja_id=t.igreja_id WHERE " + where + " AND " + sitSql;
 const {page, size, offset} = pageOf(url);
 const [count, rows] = await Promise.all([
  env.DB.prepare("SELECT count(*) AS n " + listFrom).bind(...args, ...sitArgs).first(),
  env.DB.prepare("SELECT t.id,t.avaliacao_id,t.pessoa_id,t.numero,t.status,t.finalizada_em,t.finalizacao,t.correcao_status,t.pendentes,t.nota,t.percentual,t.aprovado," +
   "a.titulo,p.nome AS aluno_nome,p.classe_id,c.nome AS classe_nome,r.tentativa_id AS resultado_tentativa,CASE WHEN r.status='FINAL' AND " + released + " THEN 1 ELSE 0 END AS divulgado " +
   listFrom + " ORDER BY (COALESCE(t.correcao_status,'')<>'CONCLUIDA') DESC,t.finalizada_em DESC,t.id LIMIT ? OFFSET ?").bind(now, ...args, ...sitArgs, size, offset).all()
 ]);
 const itens = rows.results.map(r => ({
  tentativa_id: r.id, avaliacao_id: r.avaliacao_id, avaliacao: r.titulo, aluno_id: r.pessoa_id, aluno: r.aluno_nome, classe_id: r.classe_id, classe: r.classe_nome,
  numero: r.numero, status: r.status, finalizacao: r.finalizacao, finalizada_em: r.finalizada_em, correcao_status: r.correcao_status ?? "PENDENTE",
  pendentes: r.pendentes, nota: r.nota, percentual: r.percentual, aprovado: r.correcao_status === "CONCLUIDA" ? r.aprovado : null,
  considerada_no_resultado: r.resultado_tentativa === r.id, divulgado: r.divulgado === 1
 }));
 // Opções de filtro dentro do escopo do usuário (agrupadas no banco).
 const optArgs = () => { const a = [church]; return [a, scopeSql(scope, a)]; };
 const opt = async (select, group) => { const [a, sc] = optArgs(); return (await env.DB.prepare("SELECT " + select + " " + from + "LEFT JOIN classes c ON c.id=p.classe_id AND c.igreja_id=p.igreja_id WHERE t.igreja_id=? AND t.status IN " + FINISHED + " AND " + sc + " GROUP BY " + group + " ORDER BY nome COLLATE NOCASE LIMIT 1000").bind(...a).all()).results; };
 const [optA, optC, optP] = await Promise.all([opt("a.id AS id,a.titulo AS nome", "a.id"), opt("c.id AS id,c.nome AS nome", "c.id"), opt("p.id AS id,p.nome AS nome", "p.id")]);
 return reply({indicadores, itens, total: count.n, pagina: page, por_pagina: size, tem_mais: offset + itens.length < count.n, filtros: filters,
  opcoes: {avaliacoes: optA, classes: optC.filter(c => c.id), alunos: optP}});
}

async function loadAttemptForManager(env, actor, scope, attemptId) {
 const church = actor.igreja_id;
 const t = await env.DB.prepare("SELECT t.*,p.nome AS aluno_nome,p.classe_id,c.nome AS classe_nome FROM avaliacao_tentativas t JOIN pessoas p ON p.id=t.pessoa_id AND p.igreja_id=t.igreja_id LEFT JOIN classes c ON c.id=p.classe_id AND c.igreja_id=p.igreja_id WHERE t.igreja_id=? AND t.id=?").bind(church, attemptId).first();
 if (!t) return null;
 const assessment = await env.DB.prepare("SELECT * FROM avaliacoes WHERE igreja_id=? AND id=?").bind(church, t.avaliacao_id).first();
 if (!assessment || !studentInScope(scope, t.classe_id)) return null;
 return {t, assessment};
}

async function attemptGradingView(env, actor, scope, attemptId) {
 const church = actor.igreja_id;
 const loaded = await loadAttemptForManager(env, actor, scope, attemptId);
 if (!loaded) return fail("Tentativa não encontrada.", 404);
 const {t, assessment} = loaded;
 if (!["ENVIADA", "EXPIRADA"].includes(t.status)) return fail("Esta tentativa não foi entregue.", 409);
 if (!t.correcao_status) await gradeAttempt(env, church, t);
 const fresh = await env.DB.prepare("SELECT * FROM avaliacao_tentativas WHERE igreja_id=? AND id=?").bind(church, attemptId).first();
 const snap = await snapshotOf(env, church, t.versao_publicada_id);
 const [items, answers, history, annulments, result] = await Promise.all([
  env.DB.prepare("SELECT i.*,p.nome AS corretor_nome FROM avaliacao_correcao_itens i LEFT JOIN pessoas p ON p.id=i.corretor_id AND p.igreja_id=i.igreja_id WHERE i.igreja_id=? AND i.tentativa_id=?").bind(church, attemptId).all(),
  env.DB.prepare("SELECT questao_id,resposta_json,salva_em FROM avaliacao_respostas WHERE igreja_id=? AND tentativa_id=?").bind(church, attemptId).all(),
  env.DB.prepare("SELECT h.id,h.questao_id,h.tipo,h.pontuacao_anterior_cent,h.pontuacao_nova_cent,h.situacao_anterior,h.situacao_nova,h.feedback_novo,h.justificativa,h.created_at,p.nome AS autor FROM avaliacao_correcao_historico h LEFT JOIN pessoas p ON p.id=h.autor_id AND p.igreja_id=h.igreja_id WHERE h.igreja_id=? AND h.tentativa_id=? ORDER BY h.created_at DESC LIMIT 300").bind(church, attemptId).all(),
  env.DB.prepare("SELECT questao_id,politica,justificativa,created_at FROM avaliacao_anulacoes WHERE igreja_id=? AND avaliacao_id=? AND versao_publicada_id=?").bind(church, t.avaliacao_id, t.versao_publicada_id ?? "").all(),
  env.DB.prepare("SELECT * FROM avaliacao_resultados WHERE avaliacao_id=? AND pessoa_id=? AND igreja_id=?").bind(t.avaliacao_id, t.pessoa_id, church).first()
 ]);
 const itemMap = new Map(items.results.map(i => [i.questao_id, i]));
 const answerMap = new Map(answers.results.map(a => [a.questao_id, json(a.resposta_json, null)]));
 const annulMap = new Map(annulments.results.map(a => [a.questao_id, a]));
 const questoes = (snap?.questions ?? []).map((q, index) => ({
  id: q.id, numero: q.numero ?? index + 1, tipo: q.tipo, enunciado: q.enunciado, pontuacao: q.pontuacao,
  referencia_biblica: q.referencia_biblica ?? null, explicacao: q.explicacao ?? null, correcao_modo: q.correcao_modo ?? "INTEGRAL",
  resposta_esperada: q.resposta_esperada ?? null, criterios_correcao: q.criterios_correcao ?? null,
  lacunas: q.tipo === "LACUNAS" ? q.lacunas ?? null : undefined,
  alternativas: (q.alternativas ?? []).map(a => ({id: a.id, texto: a.texto, correta: Number(a.correta) === 1 || a.correta === true})),
  resposta: answerMap.has(q.id) ? answerMap.get(q.id) : null,
  correcao: itemMap.has(q.id) ? ITEM_VIEW(itemMap.get(q.id)) : null,
  anulacao: annulMap.get(q.id) ?? null
 }));
 // Navegação entre alunos da mesma avaliação, respeitando o escopo.
 const navArgs = [church, t.avaliacao_id];
 const nav = (await env.DB.prepare("SELECT t.id,t.correcao_status,p.nome FROM avaliacao_tentativas t JOIN avaliacoes a ON a.id=t.avaliacao_id AND a.igreja_id=t.igreja_id JOIN pessoas p ON p.id=t.pessoa_id AND p.igreja_id=t.igreja_id WHERE t.igreja_id=? AND t.avaliacao_id=? AND t.status IN " + FINISHED + " AND " + scopeSql(scope, navArgs) + " ORDER BY p.nome COLLATE NOCASE,t.numero").bind(...navArgs).all()).results;
 const pos = nav.findIndex(n => n.id === attemptId);
 const pendingAfter = [...nav.slice(pos + 1), ...nav.slice(0, Math.max(0, pos))].find(n => n.correcao_status !== "CONCLUIDA");
 const settings = settingsOf(snap, assessment);
 const classIds = await assessmentClassIds(env, church, assessment.id);
 return reply({
  tentativa: {id: fresh.id, numero: fresh.numero, status: fresh.status, finalizacao: fresh.finalizacao, iniciada_em: fresh.iniciada_em, finalizada_em: fresh.finalizada_em,
   correcao_status: fresh.correcao_status, pontuacao_maxima: fresh.pontuacao_maxima, pontuacao_obtida: fresh.pontuacao_obtida, nota: fresh.nota, percentual: fresh.percentual,
   acertos: fresh.acertos, erros: fresh.erros, nao_respondidas: fresh.nao_respondidas, parciais: fresh.parciais, pendentes: fresh.pendentes, anuladas: fresh.anuladas,
   aprovado: fresh.correcao_status === "CONCLUIDA" ? fresh.aprovado : null},
  avaliacao: {id: assessment.id, titulo: assessment.titulo, escala: settings.escala, nota_minima: settings.nota_minima, politica_nota: assessment.politica_nota ?? "MAIOR",
   pode_gerenciar: canEdit(actor, assessment, classIds, scope ?? new Set())},
  aluno: {id: t.pessoa_id, nome: t.aluno_nome, classe: t.classe_nome},
  resultado: result ? {status: result.status, nota: result.nota, aprovado: result.status === "FINAL" ? result.aprovado : null, tentativa_id: result.tentativa_id} : null,
  questoes,
  historico: history.results.map(h => ({...h, pontuacao_anterior: fromCents(h.pontuacao_anterior_cent), pontuacao_nova: fromCents(h.pontuacao_nova_cent), pontuacao_anterior_cent: undefined, pontuacao_nova_cent: undefined})),
  navegacao: {posicao: pos + 1, total: nav.length, anterior: pos > 0 ? nav[pos - 1].id : null, proxima: pos >= 0 && pos < nav.length - 1 ? nav[pos + 1].id : null, proxima_pendente: pendingAfter?.id ?? null,
   alunos: nav.map(n => ({tentativa_id: n.id, nome: n.nome, pendente: n.correcao_status !== "CONCLUIDA"}))}
 });
}

async function saveItem(env, actor, scope, attemptId, questionId, req) {
 const church = actor.igreja_id;
 const body = await readBody(req);
 if (!body || !Number.isInteger(body.versao)) return fail("Informe a versão da correção.", 400);
 const loaded = await loadAttemptForManager(env, actor, scope, attemptId);
 if (!loaded) return fail("Tentativa não encontrada.", 404);
 const {t, assessment} = loaded;
 if (!["ENVIADA", "EXPIRADA"].includes(t.status)) return fail("Esta tentativa não foi entregue.", 409);
 const item = await env.DB.prepare("SELECT * FROM avaliacao_correcao_itens WHERE igreja_id=? AND tentativa_id=? AND questao_id=?").bind(church, attemptId, questionId).first();
 if (!item) return fail("Questão não encontrada nesta tentativa.", 404);
 if (item.situacao === "ANULADA") return fail("Esta questão foi anulada e não pode ser corrigida.", 409);
 const feedback = body.feedback === undefined ? item.feedback : body.feedback === null ? null : typeof body.feedback === "string" ? body.feedback.trim() || null : undefined;
 if (feedback === undefined || (feedback && feedback.length > 5000)) return fail("O feedback deve ter até 5000 caracteres.", 400);
 const score = body.pontuacao === undefined || body.pontuacao === null ? (item.situacao === "PENDENTE" ? null : {cents: item.pontuacao_cent, situacao: item.situacao}) : manualScore(body.pontuacao, item.maximo_cent);
 if (score?.error) return fail(score.error, 400);
 const scoreChanged = score !== null && score.cents !== item.pontuacao_cent;
 // Idempotência: repetir o mesmo salvamento devolve o estado atual sem nova versão.
 if (item.versao !== body.versao) {
  if (!scoreChanged && feedback === item.feedback && item.versao === body.versao + 1) return attemptGradingView(env, actor, scope, attemptId);
  return fail("Esta correção foi alterada por outra pessoa. Recarregue antes de salvar.", 409, {versao_atual: item.versao});
 }
 if (!scoreChanged && feedback === item.feedback) return attemptGradingView(env, actor, scope, attemptId);
 const revision = scoreChanged && item.situacao !== "PENDENTE";
 const justificativa = typeof body.justificativa === "string" ? body.justificativa.trim() : "";
 if (revision && (justificativa.length < 10 || justificativa.length > 1000)) return fail("Informe a justificativa da alteração de nota (10 a 1000 caracteres).", 400);
 if (score === null && item.situacao === "PENDENTE" && feedback !== item.feedback) {
  // Feedback salvo antes da nota: correção parcial permitida.
 }
 const now = new Date().toISOString(), op = crypto.randomUUID();
 const tipo = revision ? "REVISAO" : scoreChanged ? "MANUAL" : "FEEDBACK";
 const newCents = score ? score.cents : null, newState = score ? score.situacao : item.situacao;
 const guard = "EXISTS (SELECT 1 FROM avaliacao_correcao_itens WHERE id=? AND operacao_id=?)";
 const results = await env.DB.batch([
  env.DB.prepare("UPDATE avaliacao_correcao_itens SET pontuacao_cent=?,situacao=?,origem=CASE WHEN ? THEN 'MANUAL' ELSE origem END,feedback=?,corretor_id=?,corrigida_em=CASE WHEN ? IS NULL THEN corrigida_em ELSE ? END,versao=versao+1,operacao_id=?,updated_at=? WHERE id=? AND igreja_id=? AND versao=? AND situacao<>'ANULADA'")
   .bind(newCents, newState, scoreChanged ? 1 : 0, feedback, actor.id, newCents, now, op, now, item.id, church, body.versao),
  env.DB.prepare("INSERT INTO avaliacao_correcao_historico(id,igreja_id,avaliacao_id,tentativa_id,questao_id,tipo,pontuacao_anterior_cent,pontuacao_nova_cent,situacao_anterior,situacao_nova,feedback_anterior,feedback_novo,justificativa,autor_id,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE " + guard)
   .bind(crypto.randomUUID(), church, t.avaliacao_id, attemptId, questionId, tipo, item.pontuacao_cent, newCents, item.situacao, newState, item.feedback, feedback, revision ? justificativa : null, actor.id, now, item.id, op),
  event(env, church, t.avaliacao_id, actor.id, revision ? "CORRECAO_REVISADA" : "CORRECAO_MANUAL", {tentativa_id: attemptId, questao_id: questionId, pontuacao_anterior: fromCents(item.pontuacao_cent), pontuacao_nova: fromCents(newCents), justificativa: revision ? justificativa : undefined, feedback_alterado: feedback !== item.feedback}, now, guard, [item.id, op])
 ]);
 if (!results[0]?.meta?.changes) return fail("Esta correção foi alterada por outra pessoa. Recarregue antes de salvar.", 409);
 const snap = await snapshotOf(env, church, t.versao_publicada_id);
 const settings = settingsOf(snap, assessment);
 await recomputeAttempt(env, church, attemptId, settings);
 await recomputeResult(env, church, assessment, t.pessoa_id, settings);
 return attemptGradingView(env, actor, scope, attemptId);
}

export async function gradingCollectionRoutes(env, actor, scope, parts, method, req, url) {
 // parts: ["api","avaliacoes","correcoes", tentativaId?, "questoes", questaoId]
 if (parts.length === 3 && method === "GET") return dashboard(env, actor, scope, url);
 const attemptId = parts[3];
 if (!isId(attemptId)) return fail("Tentativa inválida.", 400);
 if (parts.length === 4 && method === "GET") return attemptGradingView(env, actor, scope, attemptId);
 if (parts.length === 6 && parts[4] === "questoes" && method === "PUT") {
  if (!isId(parts[5])) return fail("Questão inválida.", 400);
  return saveItem(env, actor, scope, attemptId, parts[5], req);
 }
 return fail("Operação indisponível.", 404);
}

// ---------- Resultados da avaliação (responsáveis), divulgação e anulação ----------

async function itemsByAttempt(env, church, assessmentId, versionId) {
 const attempts = (await env.DB.prepare("SELECT * FROM avaliacao_tentativas WHERE igreja_id=? AND avaliacao_id=? AND versao_publicada_id=? AND status IN " + FINISHED + " AND correcao_status IS NOT NULL").bind(church, assessmentId, versionId).all()).results;
 const items = (await env.DB.prepare("SELECT i.* FROM avaliacao_correcao_itens i WHERE i.igreja_id=? AND i.avaliacao_id=?").bind(church, assessmentId).all()).results;
 const byAttempt = new Map(attempts.map(t => [t.id, []]));
 for (const i of items) byAttempt.get(i.tentativa_id)?.push(i);
 return attempts.map(t => ({tentativa: t, items: byAttempt.get(t.id) ?? []}));
}

function annulmentImpact(groups, questionId, politica, settings, assessment) {
 const people = new Map();
 for (const g of groups) {
  const before = summarize(g.items, settings);
  const after = summarize(g.items.map(i => i.questao_id === questionId && i.situacao !== "ANULADA" ? annulItem(i, politica) : i), settings);
  const list = people.get(g.tentativa.pessoa_id) ?? [];
  list.push({t: g.tentativa, before, after});
  people.set(g.tentativa.pessoa_id, list);
 }
 const policy = GRADE_POLICIES.includes(assessment.politica_nota) ? assessment.politica_nota : "MAIOR";
 const toAttempt = (t, s) => ({id: t.id, numero: t.numero, completa: s.completa, nota_cent: s.nota_cent, percentual_cent: s.percentual_cent, pontuacao_cent: s.pontuacao_cent, pontuacao_maxima_cent: s.pontuacao_maxima_cent});
 const alunos = [...people.entries()].map(([pessoa, list]) => {
  const a = applyPolicy(list.map(x => toAttempt(x.t, x.before)), policy, settings.nota_minima);
  const b = applyPolicy(list.map(x => toAttempt(x.t, x.after)), policy, settings.nota_minima);
  return {pessoa_id: pessoa, antes: {nota: fromCents(a?.nota_cent), aprovado: a?.aprovado ?? null, status: a?.status}, depois: {nota: fromCents(b?.nota_cent), aprovado: b?.aprovado ?? null, status: b?.status}};
 });
 const mean = key => { const v = alunos.map(x => x[key].nota).filter(n => n !== null && n !== undefined); return v.length ? Math.round(v.reduce((s, n) => s + n * 100, 0) / v.length) / 100 : null; };
 return {
  tentativas: groups.length, alunos_afetados: alunos.length,
  media_antes: mean("antes"), media_depois: mean("depois"),
  aprovados_antes: alunos.filter(x => x.antes.aprovado === 1).length, aprovados_depois: alunos.filter(x => x.depois.aprovado === 1).length,
  mudam_situacao: alunos.filter(x => x.antes.aprovado !== x.depois.aprovado).length,
  alunos
 };
}

async function assessmentResults(env, actor, scope, found) {
 const church = actor.igreja_id, a = found.row, now = new Date().toISOString();
 const snap = await snapshotOf(env, church, a.versao_publicada_id);
 const args = [church, a.id];
 const people = (await env.DB.prepare("SELECT r.*,p.nome AS aluno_nome,c.nome AS classe_nome,(SELECT count(*) FROM avaliacao_tentativas t WHERE t.avaliacao_id=r.avaliacao_id AND t.pessoa_id=r.pessoa_id AND t.status IN " + FINISHED + ") AS entregues,(SELECT count(*) FROM avaliacao_tentativas t WHERE t.avaliacao_id=r.avaliacao_id AND t.pessoa_id=r.pessoa_id AND t.status IN " + FINISHED + " AND t.correcao_status<>'CONCLUIDA') AS pendentes FROM avaliacao_resultados r JOIN avaliacoes a ON a.id=r.avaliacao_id AND a.igreja_id=r.igreja_id JOIN pessoas p ON p.id=r.pessoa_id AND p.igreja_id=r.igreja_id LEFT JOIN classes c ON c.id=p.classe_id AND c.igreja_id=p.igreja_id WHERE r.igreja_id=? AND r.avaliacao_id=? AND " + scopeSql(scope, args) + " ORDER BY p.nome COLLATE NOCASE").bind(...args).all()).results;
 const reached = releaseReached(a, now);
 const annulments = (await env.DB.prepare("SELECT an.questao_id,an.politica,an.justificativa,an.created_at,an.resumo_json,p.nome AS autor FROM avaliacao_anulacoes an LEFT JOIN pessoas p ON p.id=an.autor_id AND p.igreja_id=an.igreja_id WHERE an.igreja_id=? AND an.avaliacao_id=? ORDER BY an.created_at").bind(church, a.id).all()).results;
 const finals = people.filter(r => r.status === "FINAL");
 const settings = settingsOf(snap, a);
 const classIds = found.ids;
 return reply({
  avaliacao: {id: a.id, titulo: a.titulo, versao: a.versao, situacao: situacao(a, now), escala: settings.escala, nota_minima: settings.nota_minima, politica_nota: a.politica_nota ?? "MAIOR", pode_gerenciar: canEdit(actor, a, classIds, scope ?? new Set())},
  divulgacao: {
   modo: releaseMode(a), em: releaseMode(a) === "AGENDADA" ? releaseAt(a) : null, divulgacao_em: a.divulgacao_em ?? null, encerra_em: a.encerra_em, alcancada: reached,
   publicado_em: a.resultado_publicado_em ?? null, ...Object.fromEntries(VISIBILITY_FLAGS.map(k => [k, Number(a[k] ?? 0) === 1]))
  },
  indicadores: {
   alunos: people.length, finais: finals.length, pendentes: people.filter(r => r.status !== "FINAL").length,
   divulgados: reached ? finals.length : 0, aprovados: finals.filter(r => r.aprovado === 1).length, abaixo_minima: finals.filter(r => r.aprovado === 0).length,
   media_nota: finals.length ? Math.round(finals.reduce((s, r) => s + toCents(r.nota ?? 0), 0) / finals.length) / 100 : null,
   media_aproveitamento: finals.length ? Math.round(finals.reduce((s, r) => s + toCents(r.percentual ?? 0), 0) / finals.length) / 100 : null
  },
  alunos: people.map(r => ({pessoa_id: r.pessoa_id, nome: r.aluno_nome, classe: r.classe_nome, status: r.status, nota: r.nota, percentual: r.percentual, aprovado: r.status === "FINAL" ? r.aprovado : null,
   tentativa_id: r.tentativa_id, tentativas: r.entregues, pendentes: r.pendentes, divulgado: r.status === "FINAL" && reached})),
  questoes: (snap?.questions ?? []).map((q, i) => ({id: q.id, numero: q.numero ?? i + 1, tipo: q.tipo, enunciado: q.enunciado, pontuacao: q.pontuacao, anulada: annulments.some(x => x.questao_id === q.id)})),
  anulacoes: annulments.map(({resumo_json, ...x}) => ({...x, resumo: json(resumo_json, {})}))
 });
}

async function saveRelease(env, actor, scope, found, req) {
 const body = await readBody(req);
 if (!body || !Number.isInteger(body.versao)) return fail("Informe a versão da avaliação.", 400);
 if (!canEdit(actor, found.row, found.ids, scope ?? new Set())) return fail("Você não possui permissão para configurar a divulgação.", 403);
 if (found.row.versao !== body.versao) return fail("Esta avaliação foi alterada por outra pessoa. Recarregue antes de salvar.", 409);
 const v = validateReleaseSettings(body, found.row);
 if (v.errors) return fail(v.errors[0], 400, {detalhes: v.errors});
 const d = v.data, now = new Date().toISOString(), op = crypto.randomUUID(), church = actor.igreja_id;
 const keys = ["divulgacao_modo", "divulgacao_em", ...VISIBILITY_FLAGS];
 const changed = keys.filter(k => (found.row[k] ?? null) !== (d[k] ?? null));
 if (!changed.length) return assessmentResults(env, actor, scope, found);
 const results = await env.DB.batch([
  env.DB.prepare("UPDATE avaliacoes SET " + keys.map(k => k + "=?").join(",") + ",atualizado_por=?,updated_at=?,versao=versao+1,operacao_id=? WHERE id=? AND igreja_id=? AND versao=?").bind(...keys.map(k => d[k]), actor.id, now, op, found.row.id, church, body.versao),
  event(env, church, found.row.id, actor.id, "DIVULGACAO_CONFIGURADA", {campos: changed, modo: d.divulgacao_modo, divulgacao_em: d.divulgacao_em}, now, "EXISTS (SELECT 1 FROM avaliacoes WHERE id=? AND operacao_id=?)", [found.row.id, op])
 ]);
 if (!results[0]?.meta?.changes) return fail("Esta avaliação foi alterada por outra pessoa. Recarregue antes de salvar.", 409);
 found.row = await env.DB.prepare("SELECT * FROM avaliacoes WHERE id=? AND igreja_id=?").bind(found.row.id, church).first();
 return assessmentResults(env, actor, scope, found);
}

async function publishResults(env, actor, scope, found, req, publish) {
 const body = await readBody(req);
 if (!body || !Number.isInteger(body.versao) || body.confirmacao !== true) return fail("Confirme a operação.", 400);
 if (!canEdit(actor, found.row, found.ids, scope ?? new Set())) return fail("Você não possui permissão para divulgar resultados.", 403);
 if (found.row.cancelada_em) return fail("Avaliações canceladas não têm resultados para divulgar.", 409);
 if (!found.row.versao_publicada_id) return fail("A avaliação ainda não foi publicada.", 409);
 if (found.row.versao !== body.versao) return fail("Esta avaliação foi alterada por outra pessoa. Recarregue antes de continuar.", 409);
 const church = actor.igreja_id, now = new Date().toISOString(), op = crypto.randomUUID(), id = found.row.id;
 const guard = "EXISTS (SELECT 1 FROM avaliacoes WHERE id=? AND operacao_id=?)";
 const ops = [env.DB.prepare("UPDATE avaliacoes SET divulgacao_modo='MANUAL',divulgacao_em=NULL,resultado_publicado_em=?,resultado_publicado_por=?,atualizado_por=?,updated_at=?,versao=versao+1,operacao_id=? WHERE id=? AND igreja_id=? AND versao=?")
  .bind(publish ? now : null, publish ? actor.id : null, actor.id, now, op, id, church, body.versao)];
 if (!publish) ops.push(env.DB.prepare("UPDATE avaliacao_resultados SET publicado_em=NULL WHERE avaliacao_id=? AND igreja_id=? AND " + guard).bind(id, church, id, op));
 ops.push(event(env, church, id, actor.id, publish ? "RESULTADOS_DIVULGADOS" : "RESULTADOS_OCULTOS", {modo_anterior: releaseMode(found.row)}, now, guard, [id, op]));
 const results = await env.DB.batch(ops);
 if (!results[0]?.meta?.changes) return fail("Esta avaliação foi alterada por outra pessoa. Recarregue antes de continuar.", 409);
 await syncGrading(env, church);
 found.row = await env.DB.prepare("SELECT * FROM avaliacoes WHERE id=? AND igreja_id=?").bind(id, church).first();
 return assessmentResults(env, actor, scope, found);
}

async function annul(env, actor, scope, found, req, simulateOnly) {
 const body = await readBody(req);
 if (!body) return fail("Dados inválidos.", 400);
 if (!canEdit(actor, found.row, found.ids, scope ?? new Set())) return fail("Você não possui permissão para anular questões.", 403);
 const church = actor.igreja_id, a = found.row;
 const snap = await snapshotOf(env, church, a.versao_publicada_id);
 if (!snap) return fail("A avaliação ainda não foi publicada.", 409);
 const question = snap.questions.find(q => q.id === body.questao_id);
 if (!question) return fail("Questão não encontrada na versão publicada.", 400);
 if (!ANNUL_POLICIES.includes(body.politica)) return fail("Escolha como a anulação será aplicada.", 400);
 const existing = (await env.DB.prepare("SELECT questao_id,politica FROM avaliacao_anulacoes WHERE igreja_id=? AND avaliacao_id=? AND versao_publicada_id=?").bind(church, a.id, snap.row.id).all()).results;
 if (existing.some(x => x.questao_id === question.id)) return fail("Esta questão já foi anulada.", 409);
 const disregarded = existing.filter(x => x.politica === "DESCONSIDERAR").length + (body.politica === "DESCONSIDERAR" ? 1 : 0);
 if (disregarded >= snap.questions.length) return fail("Não é possível desconsiderar todas as questões da avaliação.", 409);
 const settings = settingsOf(snap, a);
 const groups = await itemsByAttempt(env, church, a.id, snap.row.id);
 const impact = annulmentImpact(groups, question.id, body.politica, settings, a);
 const names = new Map((await env.DB.prepare("SELECT p.id,p.nome FROM pessoas p WHERE p.igreja_id=? AND p.id IN (SELECT pessoa_id FROM avaliacao_tentativas WHERE avaliacao_id=? AND igreja_id=?)").bind(church, a.id, church).all()).results.map(p => [p.id, p.nome]));
 impact.alunos = impact.alunos.map(x => ({...x, nome: names.get(x.pessoa_id) ?? "Aluno"}));
 const simulation = {questao: {id: question.id, numero: question.numero, enunciado: question.enunciado, pontuacao: question.pontuacao}, politica: body.politica, ...impact};
 if (simulateOnly) return reply({simulacao: simulation});
 const justificativa = typeof body.justificativa === "string" ? body.justificativa.trim() : "";
 if (justificativa.length < 10 || justificativa.length > 1000) return fail("Informe a justificativa da anulação (10 a 1000 caracteres).", 400);
 if (body.confirmacao !== true) return fail("Confirme a anulação depois de conferir a simulação.", 400);
 const now = new Date().toISOString(), annulId = crypto.randomUUID();
 const resumo = {tentativas: impact.tentativas, alunos_afetados: impact.alunos_afetados, media_antes: impact.media_antes, media_depois: impact.media_depois, aprovados_antes: impact.aprovados_antes, aprovados_depois: impact.aprovados_depois};
 try {
  await env.DB.batch([
   env.DB.prepare("INSERT INTO avaliacao_anulacoes(id,igreja_id,avaliacao_id,versao_publicada_id,questao_id,politica,justificativa,resumo_json,autor_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)").bind(annulId, church, a.id, snap.row.id, question.id, body.politica, justificativa, JSON.stringify(resumo), actor.id, now),
   ...annulmentOps(env, church, "i.avaliacao_id=? AND i.questao_id=?", [a.id, question.id], actor.id, now),
   event(env, church, a.id, actor.id, "QUESTAO_ANULADA", {questao_id: question.id, numero: question.numero, politica: body.politica, justificativa, ...resumo}, now)
  ]);
 } catch (e) {
  if (/UNIQUE/i.test(String(e?.message))) return fail("Esta questão já foi anulada.", 409);
  throw e;
 }
 for (const g of groups) await recomputeAttempt(env, church, g.tentativa.id, settings);
 for (const pessoa of new Set(groups.map(g => g.tentativa.pessoa_id))) await recomputeResult(env, church, a, pessoa, settings);
 return assessmentResults(env, actor, scope, found);
}

// ---------- Área do aluno ----------

const QUESTION_STATE_TEXT = {CORRETA: "Correta", INCORRETA: "Incorreta", PARCIAL: "Parcialmente correta", EM_BRANCO: "Não respondida", PENDENTE: "Em correção", ANULADA: "Anulada"};

async function studentResult(env, actor, found, url) {
 const church = actor.igreja_id, a = found.row, now = new Date().toISOString();
 const attempts = (await env.DB.prepare("SELECT * FROM avaliacao_tentativas WHERE igreja_id=? AND avaliacao_id=? AND pessoa_id=? ORDER BY numero").bind(church, a.id, actor.id).all()).results;
 const finished = attempts.filter(t => ["ENVIADA", "EXPIRADA"].includes(t.status));
 for (const t of finished) if (!t.correcao_status) await gradeAttempt(env, church, t);
 const result = await env.DB.prepare("SELECT * FROM avaliacao_resultados WHERE avaliacao_id=? AND pessoa_id=? AND igreja_id=?").bind(a.id, actor.id, church).first();
 const vis = studentVisibility(a, result, now);
 const mode = releaseMode(a);
 const base = {
  avaliacao: {id: a.id, titulo: a.titulo, escala: Number(a.pontuacao_maxima), nota_minima: vis.situacao ? Number(a.nota_minima) : undefined, politica_nota: a.politica_nota ?? "MAIOR"},
  divulgado: vis.divulgado,
  situacao_resultado: !finished.length ? "SEM_ENTREGA" : !result || result.status !== "FINAL" ? "EM_CORRECAO" : vis.divulgado ? "DIVULGADO" : "AGUARDANDO_DIVULGACAO",
  divulgacao_prevista: !vis.divulgado && mode === "AGENDADA" ? releaseAt(a) : null,
  exibe: vis
 };
 const fresh = (await env.DB.prepare("SELECT * FROM avaliacao_tentativas WHERE igreja_id=? AND avaliacao_id=? AND pessoa_id=? ORDER BY numero").bind(church, a.id, actor.id).all()).results;
 base.tentativas = fresh.filter(t => t.status !== "EM_ANDAMENTO").map(t => ({
  id: t.id, numero: t.numero, status: t.status, finalizada_em: t.finalizada_em, considerada: vis.divulgado && result?.tentativa_id === t.id,
  nota: vis.nota && t.correcao_status === "CONCLUIDA" ? t.nota : undefined, percentual: vis.nota && t.correcao_status === "CONCLUIDA" ? t.percentual : undefined
 }));
 if (!vis.divulgado) return reply(base);
 base.resultado = {
  nota: vis.nota ? result.nota : undefined, percentual: vis.nota ? result.percentual : undefined, pontuacao: vis.nota ? result.pontuacao : undefined,
  pontuacao_maxima: vis.nota ? result.pontuacao_maxima : undefined, aprovado: vis.situacao ? result.aprovado === 1 : undefined, tentativas: result.tentativas
 };
 // Detalhe por questão: a tentativa pedida (somente do próprio aluno) ou a considerada no resultado.
 const wanted = url.searchParams.get("tentativa");
 const target = fresh.find(t => t.id === (wanted && isId(wanted) ? wanted : result.tentativa_id) && ["ENVIADA", "EXPIRADA"].includes(t.status) && t.correcao_status === "CONCLUIDA");
 if (!target) return reply(base);
 const snap = await snapshotOf(env, church, target.versao_publicada_id);
 const [items, answers] = await Promise.all([
  env.DB.prepare("SELECT * FROM avaliacao_correcao_itens WHERE igreja_id=? AND tentativa_id=? AND pessoa_id=?").bind(church, target.id, actor.id).all(),
  env.DB.prepare("SELECT questao_id,resposta_json FROM avaliacao_respostas WHERE igreja_id=? AND tentativa_id=?").bind(church, target.id).all()
 ]);
 const itemMap = new Map(items.results.map(i => [i.questao_id, i])), answerMap = new Map(answers.results.map(r => [r.questao_id, json(r.resposta_json, null)]));
 base.tentativa_detalhada = {id: target.id, numero: target.numero, acertos: target.acertos, erros: target.erros, nao_respondidas: target.nao_respondidas, parciais: target.parciais, anuladas: target.anuladas,
  nota: vis.nota ? target.nota : undefined, percentual: vis.nota ? target.percentual : undefined};
 base.questoes = (snap?.questions ?? []).map((q, index) => {
  const item = itemMap.get(q.id);
  const out = {id: q.id, numero: q.numero ?? index + 1, tipo: q.tipo, enunciado: q.enunciado, situacao: item?.situacao, situacao_texto: QUESTION_STATE_TEXT[item?.situacao] ?? ""};
  if (vis.nota) { out.pontuacao = fromCents(item?.pontuacao_cent); out.maximo = fromCents(item?.maximo_cent); }
  if (vis.respostas_aluno || vis.gabarito) out.alternativas = (q.alternativas ?? []).map(alt => ({id: alt.id, texto: alt.texto, ...(vis.gabarito ? {correta: Number(alt.correta) === 1 || alt.correta === true} : {})}));
  if (vis.respostas_aluno) out.resposta = answerMap.get(q.id) ?? null;
  if (vis.gabarito) {
   if (q.tipo === "LACUNAS") out.respostas_aceitas = (q.lacunas?.respostas ?? []).map(r => Array.isArray(r) ? r : [r]);
   if (q.tipo === "DISCURSIVA") out.resposta_esperada = q.resposta_esperada ?? null;
  }
  if (vis.feedback) out.feedback = item?.feedback ?? null;
  if (vis.explicacoes) out.explicacao = q.explicacao ?? null;
  if (vis.referencias) out.referencia_biblica = q.referencia_biblica ?? null;
  return out;
 });
 return reply(base);
}

export async function studentResultsList(env, actor) {
 const church = actor.igreja_id, now = new Date().toISOString();
 const rows = (await env.DB.prepare("SELECT a.*,r.status AS r_status,r.nota AS r_nota,r.percentual AS r_percentual,r.aprovado AS r_aprovado,r.tentativa_id AS r_tentativa,(SELECT max(finalizada_em) FROM avaliacao_tentativas t WHERE t.avaliacao_id=a.id AND t.pessoa_id=? AND t.status IN " + FINISHED + ") AS ultima_entrega FROM avaliacoes a LEFT JOIN avaliacao_resultados r ON r.avaliacao_id=a.id AND r.pessoa_id=? AND r.igreja_id=a.igreja_id WHERE a.igreja_id=? AND a.status IN ('LIBERADA','ENCERRADA') AND EXISTS (SELECT 1 FROM avaliacao_tentativas t WHERE t.avaliacao_id=a.id AND t.pessoa_id=? AND t.status IN " + FINISHED + ") ORDER BY ultima_entrega DESC LIMIT 200").bind(actor.id, actor.id, church, actor.id).all()).results;
 return reply({items: rows.map(r => {
  const result = r.r_status ? {status: r.r_status, nota: r.r_nota, aprovado: r.r_aprovado, tentativa_id: r.r_tentativa} : null;
  const vis = studentVisibility(r, result, now);
  return {id: r.id, titulo: r.titulo, entregue_em: r.ultima_entrega, divulgado: vis.divulgado,
   situacao_resultado: !result || result.status !== "FINAL" ? "EM_CORRECAO" : vis.divulgado ? "DIVULGADO" : "AGUARDANDO_DIVULGACAO",
   divulgacao_prevista: !vis.divulgado && releaseMode(r) === "AGENDADA" ? releaseAt(r) : null,
   nota: vis.nota ? r.r_nota : undefined, percentual: vis.nota ? r.r_percentual : undefined, escala: vis.nota ? Number(r.pontuacao_maxima) : undefined,
   aprovado: vis.situacao ? r.r_aprovado === 1 : undefined};
 })});
}

// Rotas por avaliação. Retorna null quando a rota não pertence a este módulo.
export async function gradingAssessmentRoutes(env, actor, scope, found, parts, method, req, url) {
 const action = parts[3];
 if (actor.perfil === "ALUNO") {
  if (parts.length === 4 && action === "resultado" && method === "GET") return studentResult(env, actor, found, url);
  return null;
 }
 if (action === "resultado") return fail("O resultado individual é exibido na área do aluno.", 403);
 if (parts.length === 4 && action === "resultados" && method === "GET") return assessmentResults(env, actor, scope, found);
 if (parts.length === 4 && action === "divulgacao" && method === "PUT") return saveRelease(env, actor, scope, found, req);
 if (parts.length === 4 && action === "divulgar" && method === "POST") return publishResults(env, actor, scope, found, req, true);
 if (parts.length === 4 && action === "ocultar-resultados" && method === "POST") return publishResults(env, actor, scope, found, req, false);
 if (parts.length === 5 && action === "anulacoes" && parts[4] === "simulacao" && method === "POST") return annul(env, actor, scope, found, req, true);
 if (parts.length === 4 && action === "anulacoes" && method === "POST") return annul(env, actor, scope, found, req, false);
 return null;
}
