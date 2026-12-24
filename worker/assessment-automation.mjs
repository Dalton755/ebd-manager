// Missão 08: motor de automações das avaliações, executado pelo Cron Trigger do Worker (scheduled), sem depender
// de usuários conectados. Reaproveita as funções das missões anteriores (syncSchedules, syncAttempts, syncGrading)
// e alimenta a fila persistente de notificações (avaliacao_notificacoes_fila), processada em lotes.
//
// Ordem de cada execução:
//  1. trava global (automacao_travas) para impedir execuções concorrentes; registro em automacao_execucoes;
//  2. transições por igreja: liberação agendada, encerramento, expiração de tentativas, correção automática e divulgação;
//  3. detecção de eventos → fila (INSERT OR IGNORE com chave de idempotência: nunca duplica);
//  4. processamento da fila (assessment-notifications.mjs): revalida e entrega na caixa interna e por Push.
import {ensureAssessmentSchema, ASSESSMENT_CLASS_BACKFILL} from "./assessment-schema.mjs";
import {syncSchedules, churchTimeZone} from "./assessment-lifecycle.mjs";
import {syncAttempts} from "./assessment-attempts.mjs";
import {syncGrading} from "./assessment-grading.mjs";
import {panelData, classesData} from "./assessment-analytics.mjs";
import {processQueue, ensureNotificationColumns, preferencesOf} from "./assessment-notifications.mjs";
import {REMINDERS, localParts, zonedToUtc, digestMessage, newId} from "./assessment-notifications-core.mjs";

const LOCK = "avaliacoes-automacoes";
const LOCK_MINUTES = 4;
const int = (v, d) => { const n = Number.parseInt(v ?? "", 10); return Number.isFinite(n) && n > 0 ? n : d; };
export const limitsOf = env => ({
 igrejas: int(env?.AUTOMACOES_IGREJAS_POR_EXECUCAO, 25),
 fila: int(env?.AUTOMACOES_LOTE_FILA, 40),
 push: int(env?.AUTOMACOES_LOTE_PUSH, 25),
 tempoMs: int(env?.AUTOMACOES_TEMPO_MS, 20000),
 correcoes: int(env?.AUTOMACOES_CORRECOES_POR_IGREJA, 4)
});
const isoMinus = (iso, minutes) => new Date(Date.parse(iso) - minutes * 60000).toISOString();
const maxIso = (...xs) => xs.filter(Boolean).sort().at(-1);

// ---------- Fragmentos SQL ----------

// Aluno elegível (alias a = avaliacoes, p = pessoas), as mesmas regras de STUDENT_ELIGIBLE_SQL.
const ELIGIBLE = "p.igreja_id=a.igreja_id AND p.perfil='ALUNO' AND p.ativo=1 AND p.status='ATIVO'"
 + " AND p.classe_id IN (SELECT ac.classe_id FROM avaliacao_classes ac WHERE ac.avaliacao_id=a.id AND ac.igreja_id=a.igreja_id)"
 + " AND (a.publico_modo<>'ALUNOS' OR EXISTS (SELECT 1 FROM avaliacao_participantes ap WHERE ap.avaliacao_id=a.id AND ap.igreja_id=a.igreja_id AND ap.pessoa_id=p.id AND ap.tipo='INCLUIDO'))"
 + " AND NOT EXISTS (SELECT 1 FROM avaliacao_participantes ap WHERE ap.avaliacao_id=a.id AND ap.igreja_id=a.igreja_id AND ap.pessoa_id=p.id AND ap.tipo='EXCLUIDO')";
const OPEN = "a.status='LIBERADA' AND a.cancelada_em IS NULL AND a.versao_publicada_id IS NOT NULL";
const FINISHED = "('ENVIADA','EXPIRADA','PENDENTE_CORRECAO','CORRIGIDA')";
// Ainda não concluiu, não está com tentativa aberta e tem tentativa disponível.
const PENDING_STUDENT = "NOT EXISTS (SELECT 1 FROM avaliacao_tentativas t WHERE t.avaliacao_id=a.id AND t.pessoa_id=p.id AND t.status IN " + FINISHED + ")"
 + " AND NOT EXISTS (SELECT 1 FROM avaliacao_tentativas t WHERE t.avaliacao_id=a.id AND t.pessoa_id=p.id AND t.status='EM_ANDAMENTO')"
 + " AND (SELECT count(*) FROM avaliacao_tentativas t WHERE t.avaliacao_id=a.id AND t.pessoa_id=p.id AND t.status<>'ANULADA')<a.tentativas_max";
// Professor responsável hoje por alguma classe da avaliação (alias pr), como classScope().
const RESPONSIBLE = "pr.igreja_id=a.igreja_id AND pr.perfil='PROFESSOR' AND pr.ativo=1 AND pr.status='ATIVO' AND EXISTS (SELECT 1 FROM classes c WHERE c.igreja_id=a.igreja_id AND c.ativa=1"
 + " AND c.id IN (SELECT ac.classe_id FROM avaliacao_classes ac WHERE ac.avaliacao_id=a.id AND ac.igreja_id=a.igreja_id)"
 + " AND (c.id=pr.classe_id OR c.id IN (SELECT au.classe_id FROM aulas au JOIN trimestres tr ON tr.id=au.trimestre_id WHERE tr.igreja_id=a.igreja_id AND au.professor_id=pr.id)))";
const PENDING_CORRECTION = "EXISTS (SELECT 1 FROM avaliacao_tentativas t WHERE t.avaliacao_id=a.id AND t.igreja_id=a.igreja_id AND t.status IN ('ENVIADA','EXPIRADA') AND COALESCE(t.correcao_status,'')<>'CONCLUIDA')";
const RELEASE_MODE = "COALESCE(a.divulgacao_modo,CASE a.exibicao_resultado WHEN 'IMEDIATA' THEN 'AUTOMATICA' WHEN 'MANUAL' THEN 'MANUAL' ELSE 'AGENDADA' END)";
const ts = (expr, minutes) => "strftime('%Y-%m-%dT%H:%M:%fZ'," + expr + ",'" + (minutes >= 0 ? "+" : "") + minutes + " minutes')";

const QUEUE_COLUMNS = "INSERT OR IGNORE INTO avaliacao_notificacoes_fila(id,igreja_id,pessoa_id,tipo,categoria,entidade_tipo,entidade_id,titulo,mensagem,url,detalhes_json,agendada_para,expira_em,status,tentativas,max_tentativas,chave_idempotencia,created_at,updated_at) ";
// Uma linha da fila por destinatário (`who` = coluna da pessoa). Parâmetros: agora, agora, agora (agendada, criada, atualizada).
const queueSelect = ({who, tipo, categoria, entidade, titulo, mensagem, url, expira = "NULL", chave, detalhes = "'{}'"}) =>
 "SELECT lower(hex(randomblob(16))),a.igreja_id," + who + ",'" + tipo + "','" + categoria + "','AVALIACAO'," + entidade + "," + titulo + "," + mensagem + "," + url + "," + detalhes + ",?1," + expira + ",'PENDENTE',0,5," + chave + ",?1,?1 ";

// ---------- Estado persistente ----------

async function readState(env) {
 const rows = (await env.DB.prepare("SELECT chave,valor FROM automacao_estado").all()).results;
 return Object.fromEntries(rows.map(r => [r.chave, r.valor]));
}
const setState = (env, chave, valor, now) => env.DB.prepare("INSERT INTO automacao_estado(chave,valor,updated_at) VALUES (?,?,?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor,updated_at=excluded.updated_at").bind(chave, valor, now);

// ---------- Execução ----------

export async function runAutomations(env, {now = new Date(), origem = "CRON", agendadaPara = null, resumos = null} = {}) {
 if (!env?.DB) return {status: "IGNORADA", motivo: "sem banco"};
 await ensureAssessmentSchema(env);
 await ensureNotificationColumns(env);
 const started = Date.now(), nowIso = now.toISOString(), runId = newId(), limits = limitsOf(env);
 const deadline = started + limits.tempoMs;
 const atraso = agendadaPara ? Math.max(0, started - Date.parse(agendadaPara)) : null;
 await env.DB.prepare("INSERT OR IGNORE INTO automacao_travas(nome,dono,expira_em) VALUES (?,NULL,'1970-01-01T00:00:00.000Z')").bind(LOCK).run();
 const lock = await env.DB.prepare("UPDATE automacao_travas SET dono=?,expira_em=? WHERE nome=? AND expira_em<=? RETURNING dono")
  .bind(runId, new Date(Date.parse(nowIso) + LOCK_MINUTES * 60000).toISOString(), LOCK, nowIso).first();
 if (!lock) {
  await env.DB.prepare("INSERT INTO automacao_execucoes(id,origem,agendada_para,iniciada_em,concluida_em,duracao_ms,atraso_ms,status,resumo_json) VALUES (?,?,?,?,?,0,?,'IGNORADA',?)")
   .bind(runId, origem, agendadaPara, nowIso, nowIso, atraso, JSON.stringify({motivo: "Outra execução em andamento (trava ativa)."})).run();
  return {id: runId, status: "IGNORADA"};
 }
 await env.DB.prepare("INSERT INTO automacao_execucoes(id,origem,agendada_para,iniciada_em,atraso_ms,status) VALUES (?,?,?,?,?,'EXECUTANDO')").bind(runId, origem, agendadaPara, nowIso, atraso).run();
 const resumo = {};
 let status = "CONCLUIDA", erro = null;
 try {
  const state = await readState(env);
  if (!state.ativado_em) { state.ativado_em = nowIso; await setState(env, "ativado_em", nowIso, nowIso).run(); }
  if (!state.classes_historicas) {
   // Falha no preenchimento histórico não pode parar o motor: registra e tenta de novo na próxima execução.
   try { await env.DB.batch([...ASSESSMENT_CLASS_BACKFILL.map(sql => env.DB.prepare(sql)), setState(env, "classes_historicas", nowIso, nowIso)]); resumo.classes_historicas = "preenchidas"; }
   catch (e) { resumo.classes_historicas = "adiado: " + String(e?.message ?? e).slice(0, 120); }
  }
  resumo.transicoes = await runTransitions(env, nowIso, limits, deadline);
  const minute = new Date(nowIso).getUTCMinutes();
  // As transições gravam o horário real do servidor (ex.: divulgação): a detecção usa o instante posterior a elas,
  // para que o aviso saia na mesma execução.
  const after = new Date(Math.max(Date.parse(nowIso), Date.now())).toISOString();
  resumo.deteccao = await detect(env, after, state, {resumos: resumos ?? minute % 15 === 0, entregas: minute < 10 || resumos === true});
  resumo.fila = await processQueue(env, {now: after, limits, deadline});
  if (minute === 7) resumo.limpeza = await prune(env, nowIso);
  if (resumo.fila.adiadas || resumo.transicoes.restantes) status = "PARCIAL";
 } catch (e) {
  status = "ERRO"; erro = String(e?.message ?? e).slice(0, 300);
  console.error("automacoes", erro);
 } finally {
  const end = Date.now();
  await env.DB.batch([
   env.DB.prepare("UPDATE automacao_execucoes SET concluida_em=?,duracao_ms=?,status=?,resumo_json=?,erro=? WHERE id=?").bind(new Date(Date.parse(nowIso) + (end - started)).toISOString(), end - started, status, JSON.stringify(resumo), erro, runId),
   env.DB.prepare("UPDATE automacao_travas SET expira_em=? WHERE nome=? AND dono=?").bind("1970-01-01T00:00:00.000Z", LOCK, runId)
  ]);
 }
 return {id: runId, status, resumo, erro, duracao_ms: Date.now() - started};
}

// Execuções e itens da fila concluídos há mais de 90 dias deixam de ser necessários para o diagnóstico.
// As notificações entregues na caixa de cada pessoa (tabela notificacoes) não são removidas.
async function prune(env, nowIso) {
 const old = isoMinus(nowIso, 90 * 1440);
 const r = await env.DB.batch([
  env.DB.prepare("DELETE FROM automacao_execucoes WHERE iniciada_em<?").bind(old)
 ]);
 return {execucoes: r[0].meta?.changes ?? 0};
}

// ---------- Transições ----------

async function runTransitions(env, nowIso, limits, deadline) {
 const churches = (await env.DB.prepare(
  "SELECT igreja_id FROM avaliacoes WHERE status='AGENDADA' AND libera_em<=?1"
  + " UNION SELECT igreja_id FROM avaliacoes WHERE status='LIBERADA' AND encerra_em IS NOT NULL AND encerra_em<=?1"
  + " UNION SELECT igreja_id FROM avaliacao_tentativas WHERE status='EM_ANDAMENTO' AND prazo_em IS NOT NULL AND prazo_em<=?1"
  + " UNION SELECT igreja_id FROM avaliacao_tentativas WHERE status IN ('ENVIADA','EXPIRADA') AND correcao_status IS NULL"
  + " UNION SELECT r.igreja_id FROM avaliacao_resultados r JOIN avaliacoes a ON a.id=r.avaliacao_id AND a.igreja_id=r.igreja_id WHERE r.publicado_em IS NULL AND r.status='FINAL' AND a.cancelada_em IS NULL AND a.status IN ('LIBERADA','ENCERRADA','ARQUIVADA')"
  + " LIMIT ?2").bind(nowIso, limits.igrejas + 1).all()).results.map(r => r.igreja_id);
 const out = {igrejas: 0, liberadas_ou_encerradas: 0, tentativas_expiradas: 0, corrigidas: 0, divulgadas: 0, restantes: churches.length > limits.igrejas ? 1 : 0};
 for (const church of churches.slice(0, limits.igrejas)) {
  if (Date.now() > deadline) { out.restantes = 1; break; }
  const active = await env.DB.prepare("SELECT 1 AS ok FROM igrejas WHERE id=? AND ativa=1").bind(church).first();
  if (!active) continue;
  out.igrejas++;
  out.liberadas_ou_encerradas += await syncSchedules(env, church, nowIso, "AUTOMACAO");
  out.tentativas_expiradas += await syncAttempts(env, church);
  for (let i = 0; i < limits.correcoes && Date.now() <= deadline; i++) {
   const g = await syncGrading(env, church);
   out.corrigidas += g.corrigidas; out.divulgadas += g.divulgadas;
   if (g.corrigidas < 25) break;
  }
 }
 return out;
}

// ---------- Detecção de eventos ----------

async function detect(env, nowIso, state, {resumos, entregas}) {
 const since = maxIso(state.ativado_em, isoMinus(nowIso, 2 * 1440)); // sem envios retroativos em massa
 const db = env.DB;
 const stmts = [];
 const names = [];
 const add = (name, sql, ...args) => { names.push(name); stmts.push(db.prepare(sql).bind(nowIso, ...args)); };

 // Nova avaliação: efetivamente disponível (liberada, publicada, não cancelada, dentro do prazo).
 add("nova", QUEUE_COLUMNS + queueSelect({who: "p.id", tipo: "AV_NOVA", categoria: "AVALIACOES", entidade: "a.id",
  titulo: "'Nova avaliação disponível'", mensagem: "'Uma nova avaliação de '||a.titulo||' está disponível. Confira o prazo e participe.'",
  url: "'/avaliacoes/'||a.id", expira: "a.encerra_em", chave: "'nova:'||a.id||':'||p.id"})
  + "FROM avaliacoes a JOIN igrejas i ON i.id=a.igreja_id AND i.ativa=1 JOIN pessoas p ON " + ELIGIBLE
  + " WHERE " + OPEN + " AND a.liberada_em<=?1 AND (a.encerra_em IS NULL OR a.encerra_em>?1)"
  // Liberada depois da ativação, ou liberada pelo próprio motor depois dela (a liberação agendada registra liberada_em=libera_em,
  // que pode ser anterior à primeira execução do Cron): nunca as liberadas antes da ativação (sem envio retroativo em massa).
  + " AND (a.liberada_em>=?2 OR EXISTS (SELECT 1 FROM avaliacao_eventos e WHERE e.avaliacao_id=a.id AND e.igreja_id=a.igreja_id AND e.tipo='LIBERADA_AUTOMATICAMENTE' AND e.created_at>=?2))", since);

 // Lembretes de prazo (24 h, 2 h, 30 min), conforme a configuração da igreja.
 for (const r of REMINDERS) {
  const at = ts("a.encerra_em", -r.minutos);
  add("lembrete_" + r.minutos, QUEUE_COLUMNS + queueSelect({who: "p.id", tipo: "AV_LEMBRETE", categoria: "LEMBRETES", entidade: "a.id",
   titulo: "'Prazo da avaliação'", mensagem: "'A avaliação '||a.titulo||' encerra em " + r.rotulo + ". Se ainda não participou, conclua antes do prazo.'",
   url: "'/avaliacoes/'||a.id", expira: "a.encerra_em", chave: "'lembrete:" + r.minutos + ":'||a.id||':'||p.id", detalhes: "json_object('antecedencia_minutos'," + r.minutos + ")"})
   + "FROM avaliacoes a JOIN igrejas i ON i.id=a.igreja_id AND i.ativa=1 LEFT JOIN avaliacao_configuracoes cfg ON cfg.igreja_id=a.igreja_id JOIN pessoas p ON " + ELIGIBLE
   + " WHERE " + OPEN + " AND a.encerra_em IS NOT NULL AND COALESCE(cfg." + r.chave + ",1)=1 AND " + at + "<=?1 AND a.encerra_em>?1 AND " + ts("a.encerra_em", -r.minutos + r.tolerancia) + ">?1"
   + " AND COALESCE(a.liberada_em,a.libera_em)<=" + at + " AND " + PENDING_STUDENT);
 }

 // Tentativa iniciada e não entregue, 10 minutos antes do fim (cronômetro individual ou prazo global, o que vier primeiro).
 const end = "(CASE WHEN t.prazo_em IS NULL THEN a.encerra_em WHEN a.encerra_em IS NULL THEN t.prazo_em WHEN t.prazo_em<a.encerra_em THEN t.prazo_em ELSE a.encerra_em END)";
 add("em_andamento", QUEUE_COLUMNS + queueSelect({who: "t.pessoa_id", tipo: "AV_EM_ANDAMENTO", categoria: "LEMBRETES", entidade: "a.id",
  titulo: "'Avaliação em andamento'", mensagem: "'Você começou a avaliação '||a.titulo||' e ainda não entregou. O tempo termina em breve.'",
  url: "'/avaliacoes/'||a.id", expira: end, chave: "'andamento:'||t.id", detalhes: "json_object('tentativa_id',t.id)"})
  + "FROM avaliacao_tentativas t JOIN avaliacoes a ON a.id=t.avaliacao_id AND a.igreja_id=t.igreja_id JOIN igrejas i ON i.id=a.igreja_id AND i.ativa=1"
  + " WHERE t.status='EM_ANDAMENTO' AND a.cancelada_em IS NULL AND " + end + " IS NOT NULL AND " + ts(end, -10) + "<=?1 AND " + end + ">?1 AND t.iniciada_em<=" + ts("?1", -2) + " AND t.iniciada_em>=?2", since);

 // Resultado efetivamente divulgado (o texto nunca contém nota ou gabarito).
 add("resultado", QUEUE_COLUMNS + queueSelect({who: "r.pessoa_id", tipo: "AV_RESULTADO", categoria: "RESULTADOS", entidade: "a.id",
  titulo: "'Resultado disponível'", mensagem: "'O resultado da avaliação '||a.titulo||' já está disponível. Abra o aplicativo para consultar.'",
  url: "'/avaliacoes/'||a.id||'/resultado'", chave: "'resultado:'||a.id||':'||r.pessoa_id"})
  + "FROM avaliacao_resultados r JOIN avaliacoes a ON a.id=r.avaliacao_id AND a.igreja_id=r.igreja_id JOIN igrejas i ON i.id=a.igreja_id AND i.ativa=1"
  + " WHERE r.status='FINAL' AND r.publicado_em IS NOT NULL AND r.publicado_em>=?2 AND r.publicado_em<=?1 AND a.cancelada_em IS NULL", since);

 // Professores: avaliação das suas classes perto do encerramento (24 h).
 add("prof_encerramento", QUEUE_COLUMNS + queueSelect({who: "pr.id", tipo: "AV_PROF_ENCERRAMENTO", categoria: "AVALIACOES", entidade: "a.id",
  titulo: "'Avaliação perto do encerramento'", mensagem: "'A avaliação '||a.titulo||' das suas classes encerra em 24 horas.'",
  url: "'/avaliacoes/'||a.id", expira: "a.encerra_em", chave: "'prof-encerra:'||a.id||':'||pr.id"})
  + "FROM avaliacoes a JOIN igrejas i ON i.id=a.igreja_id AND i.ativa=1 JOIN pessoas pr ON " + RESPONSIBLE
  + " WHERE " + OPEN + " AND a.encerra_em IS NOT NULL AND " + ts("a.encerra_em", -1440) + "<=?1 AND a.encerra_em>?1 AND " + ts("a.encerra_em", -1080) + ">?1 AND COALESCE(a.liberada_em,a.libera_em)<=" + ts("a.encerra_em", -1440));

 // Professores: encerrada com correções pendentes.
 add("prof_encerrada_pendente", QUEUE_COLUMNS + queueSelect({who: "pr.id", tipo: "AV_PROF_ENCERRADA_PENDENTE", categoria: "CORRECOES", entidade: "a.id",
  titulo: "'Correções pendentes'", mensagem: "'A avaliação '||a.titulo||' foi encerrada e ainda tem correções pendentes.'",
  url: "'/avaliacoes/correcoes'", chave: "'prof-encerrada:'||a.id||':'||pr.id"})
  + "FROM avaliacoes a JOIN igrejas i ON i.id=a.igreja_id AND i.ativa=1 JOIN pessoas pr ON " + RESPONSIBLE
  + " WHERE a.status IN ('ENCERRADA','ARQUIVADA') AND a.cancelada_em IS NULL AND a.encerrada_em>=?2 AND a.encerrada_em<=?1 AND " + PENDING_CORRECTION, state.ativado_em);

 // Professores: resultados corrigidos aguardando divulgação manual.
 add("prof_aguardando_divulgacao", QUEUE_COLUMNS + queueSelect({who: "pr.id", tipo: "AV_PROF_AGUARDANDO_DIVULGACAO", categoria: "CORRECOES", entidade: "a.id",
  titulo: "'Resultados aguardando divulgação'", mensagem: "'Os resultados da avaliação '||a.titulo||' estão corrigidos e aguardam a divulgação manual.'",
  url: "'/avaliacoes/'||a.id||'/resultados'", chave: "'prof-divulgar:'||a.id||':'||pr.id"})
  + "FROM avaliacoes a JOIN igrejas i ON i.id=a.igreja_id AND i.ativa=1 JOIN pessoas pr ON " + RESPONSIBLE
  + " WHERE a.status IN ('ENCERRADA','ARQUIVADA') AND a.cancelada_em IS NULL AND a.encerrada_em>=?2 AND a.encerrada_em<=?1 AND " + RELEASE_MODE + "='MANUAL' AND a.resultado_publicado_em IS NULL"
  + " AND NOT " + PENDING_CORRECTION + " AND EXISTS (SELECT 1 FROM avaliacao_resultados r WHERE r.avaliacao_id=a.id AND r.igreja_id=a.igreja_id AND r.status='FINAL')", state.ativado_em);

 // Professores: novas entregas da última hora cheia, consolidadas em um único aviso por professor.
 if (entregas) {
  const hourEnd = nowIso.slice(0, 13) + ":00:00.000Z", hourStart = isoMinus(hourEnd, 60);
  if (hourStart >= state.ativado_em.slice(0, 13) + ":00:00.000Z") {
   const cls = "COALESCE(t.classe_id,(SELECT ps.classe_id FROM pessoas ps WHERE ps.id=t.pessoa_id))";
   add("prof_entregas", QUEUE_COLUMNS + "SELECT lower(hex(randomblob(16))),pr.igreja_id,pr.id,'AV_PROF_ENTREGAS','CORRECOES','PROFESSOR',pr.id,'Novas entregas de avaliações',"
    + "count(DISTINCT t.id)||CASE WHEN count(DISTINCT t.id)=1 THEN ' nova entrega' ELSE ' novas entregas' END||' de avaliações nas suas classes na última hora.','/avaliacoes/correcoes',"
    + "json_object('quantidade',count(DISTINCT t.id),'inicio',?2),?1,NULL,'PENDENTE',0,5,'entregas:'||pr.id||':'||?2,?1,?1"
    + " FROM avaliacao_tentativas t JOIN avaliacoes a ON a.id=t.avaliacao_id AND a.igreja_id=t.igreja_id AND a.cancelada_em IS NULL JOIN igrejas i ON i.id=t.igreja_id AND i.ativa=1"
    + " JOIN pessoas pr ON pr.igreja_id=t.igreja_id AND pr.perfil='PROFESSOR' AND pr.ativo=1 AND pr.status='ATIVO' AND (pr.classe_id=" + cls
    + " OR EXISTS (SELECT 1 FROM aulas au JOIN trimestres tr ON tr.id=au.trimestre_id WHERE tr.igreja_id=t.igreja_id AND au.classe_id=" + cls + " AND au.professor_id=pr.id))"
    + " WHERE t.status IN ('ENVIADA','EXPIRADA') AND t.finalizada_em>=?2 AND t.finalizada_em<?3 GROUP BY pr.igreja_id,pr.id", hourStart, hourEnd);
  }
 }
 const results = await db.batch(stmts);
 const out = Object.fromEntries(names.map((n, i) => [n, results[i].meta?.changes ?? 0]));
 out.alteracoes = await detectAlterations(env, nowIso, state);
 if (resumos) out.resumos = await detectDigests(env, nowIso);
 return out;
}

// Alterações importantes: prazo, cancelamento, revisão e anulação que altera resultado divulgado.
// Agrupadas por aluno e avaliação em janelas de 30 minutos (uma notificação reúne todas as mudanças da janela).
const ALTERATION_EVENTS = ["ENCERRAMENTO_REAGENDADO", "CANCELADA", "CORRECAO_REVISADA", "QUESTAO_ANULADA"];
const GROUP_MINUTES = 30, GROUP_DELAY = 5;

async function detectAlterations(env, nowIso, state) {
 const db = env.DB;
 const cursorAt = state.cursor_eventos_em ?? state.ativado_em, cursorId = state.cursor_eventos_id ?? "";
 const events = (await db.prepare("SELECT e.id,e.igreja_id,e.avaliacao_id,e.tipo,e.detalhes_json,e.created_at,a.titulo FROM avaliacao_eventos e JOIN avaliacoes a ON a.id=e.avaliacao_id AND a.igreja_id=e.igreja_id"
  + " WHERE e.tipo IN (" + ALTERATION_EVENTS.map(() => "?").join(",") + ") AND (e.created_at>? OR (e.created_at=? AND e.id>?)) AND e.created_at<=? ORDER BY e.created_at,e.id LIMIT 100")
  .bind(...ALTERATION_EVENTS, cursorAt, cursorAt, cursorId, nowIso).all()).results;
 let queued = 0;
 const stmts = [];
 for (const e of events) {
  let d = {};
  try { d = JSON.parse(e.detalhes_json || "{}"); } catch { d = {}; }
  let kind = null, recipients = null, args = [];
  if (e.tipo === "ENCERRAMENTO_REAGENDADO") {
   const before = Date.parse(d.antes?.encerra_em ?? ""), after = Date.parse(d.depois?.encerra_em ?? "");
   if (Number.isFinite(before) && Number.isFinite(after) && Math.abs(after - before) < 15 * 60000) continue; // mudança irrelevante
   kind = "PRAZO";
   recipients = "SELECT p.id AS pid FROM avaliacoes a JOIN pessoas p ON " + ELIGIBLE + " WHERE a.id=? AND a.igreja_id=? AND " + OPEN + " AND NOT EXISTS (SELECT 1 FROM avaliacao_tentativas t WHERE t.avaliacao_id=a.id AND t.pessoa_id=p.id AND t.status IN " + FINISHED + ")";
   args = [e.avaliacao_id, e.igreja_id];
  } else if (e.tipo === "CANCELADA") {
   stmts.push(db.prepare("UPDATE avaliacao_notificacoes_fila SET status='CANCELADA',motivo_falha='Avaliação cancelada.',processada_em=?,updated_at=? WHERE igreja_id=? AND entidade_id=? AND status='PENDENTE' AND tipo IN ('AV_NOVA','AV_LEMBRETE','AV_EM_ANDAMENTO','AV_PROF_ENCERRAMENTO')").bind(nowIso, nowIso, e.igreja_id, e.avaliacao_id));
   if (d.situacao_anterior !== "DISPONIVEL") continue; // agendada: os alunos ainda não a viam
   kind = "CANCELADA";
   recipients = "SELECT p.id AS pid FROM avaliacoes a JOIN pessoas p ON " + ELIGIBLE + " WHERE a.id=? AND a.igreja_id=? UNION SELECT t.pessoa_id FROM avaliacao_tentativas t JOIN pessoas p ON p.id=t.pessoa_id AND p.ativo=1 AND p.status='ATIVO' WHERE t.avaliacao_id=? AND t.igreja_id=?";
   args = [e.avaliacao_id, e.igreja_id, e.avaliacao_id, e.igreja_id];
  } else if (e.tipo === "CORRECAO_REVISADA") {
   kind = "REVISAO";
   recipients = "SELECT r.pessoa_id AS pid FROM avaliacao_tentativas t JOIN avaliacao_resultados r ON r.avaliacao_id=t.avaliacao_id AND r.pessoa_id=t.pessoa_id AND r.igreja_id=t.igreja_id WHERE t.id=? AND t.igreja_id=? AND r.publicado_em IS NOT NULL";
   args = [d.tentativa_id ?? "", e.igreja_id];
  } else if (e.tipo === "QUESTAO_ANULADA") {
   kind = "ANULACAO";
   recipients = "SELECT DISTINCT r.pessoa_id AS pid FROM avaliacao_correcao_historico h JOIN avaliacao_tentativas t ON t.id=h.tentativa_id AND t.igreja_id=h.igreja_id JOIN avaliacao_resultados r ON r.avaliacao_id=t.avaliacao_id AND r.pessoa_id=t.pessoa_id AND r.igreja_id=t.igreja_id"
    + " WHERE h.igreja_id=? AND h.avaliacao_id=? AND h.questao_id=? AND h.tipo='ANULACAO' AND r.publicado_em IS NOT NULL AND (? = 'DESCONSIDERAR' OR COALESCE(h.pontuacao_anterior_cent,-1)<>COALESCE(h.pontuacao_nova_cent,-1))";
   args = [e.igreja_id, e.avaliacao_id, d.questao_id ?? "", d.politica ?? ""];
  }
  if (!kind) continue;
  const bucketMs = Math.floor(Date.parse(e.created_at) / (GROUP_MINUTES * 60000)) * GROUP_MINUTES * 60000;
  const bucket = new Date(bucketMs).toISOString();
  const sched = new Date(Math.max(Date.parse(e.created_at) + GROUP_DELAY * 60000, Date.parse(nowIso))).toISOString();
  const prefix = "alteracao:" + e.avaliacao_id + ":";
  const url = kind === "REVISAO" || kind === "ANULACAO" ? "/avaliacoes/" + e.avaliacao_id + "/resultado" : "/avaliacoes/" + e.avaliacao_id;
  const values = "SELECT lower(hex(randomblob(16))),?,x.pid,'AV_ALTERACAO','ALTERACOES','AVALIACAO',?,'Avaliação atualizada','A avaliação foi atualizada.',?,json_object(?,1,'titulo',?),?,NULL,'PENDENTE',0,5,";
  const base = [e.igreja_id, e.avaliacao_id, url, kind, e.titulo, sched];
  stmts.push(db.prepare("INSERT INTO avaliacao_notificacoes_fila(id,igreja_id,pessoa_id,tipo,categoria,entidade_tipo,entidade_id,titulo,mensagem,url,detalhes_json,agendada_para,expira_em,status,tentativas,max_tentativas,chave_idempotencia,created_at,updated_at) "
   + values + "?||x.pid||':'||?,?,? FROM (" + recipients + ") x WHERE true"
   + " ON CONFLICT(chave_idempotencia) DO UPDATE SET detalhes_json=json_set(avaliacao_notificacoes_fila.detalhes_json,'$.'||?,1),updated_at=excluded.updated_at WHERE avaliacao_notificacoes_fila.status='PENDENTE'")
   .bind(...base, prefix, bucket, nowIso, nowIso, ...args, kind));
  // Janela já entregue: a nova alteração gera outra notificação (nunca é perdida nem reenviada a anterior).
  stmts.push(db.prepare("INSERT OR IGNORE INTO avaliacao_notificacoes_fila(id,igreja_id,pessoa_id,tipo,categoria,entidade_tipo,entidade_id,titulo,mensagem,url,detalhes_json,agendada_para,expira_em,status,tentativas,max_tentativas,chave_idempotencia,created_at,updated_at) "
   + values + "?||x.pid||':'||?||':'||?,?,? FROM (" + recipients + ") x WHERE EXISTS (SELECT 1 FROM avaliacao_notificacoes_fila f WHERE f.chave_idempotencia=?||x.pid||':'||? AND f.status<>'PENDENTE')")
   .bind(...base, prefix, bucket, e.id, nowIso, nowIso, ...args, prefix, bucket));
 }
 if (events.length) {
  const last = events.at(-1);
  stmts.push(setState(env, "cursor_eventos_em", last.created_at, nowIso), setState(env, "cursor_eventos_id", last.id, nowIso));
 }
 if (stmts.length) {
  const res = await db.batch(stmts);
  queued = res.reduce((n, r) => n + (r.meta?.changes ?? 0), 0);
 }
 return {eventos: events.length, alteracoes: queued};
}

// Resumos consolidados no horário preferencial de cada pessoa (fuso da igreja):
// professor: correções pendentes das classes sob a responsabilidade atual (diário);
// administrador e superintendente: resumo pedagógico diário e/ou semanal (segunda-feira) com os indicadores da Missão 07.
async function detectDigests(env, nowIso) {
 const db = env.DB;
 const churches = (await db.prepare("SELECT i.id FROM igrejas i WHERE i.ativa=1 AND EXISTS (SELECT 1 FROM avaliacoes a WHERE a.igreja_id=i.id AND a.versao_publicada_id IS NOT NULL) LIMIT 200").all()).results.map(r => r.id);
 let queued = 0;
 for (const church of churches) {
  const zone = await churchTimeZone(env, church);
  const local = localParts(nowIso, zone);
  const people = (await db.prepare("SELECT p.id,p.perfil FROM pessoas p WHERE p.igreja_id=? AND p.ativo=1 AND p.status='ATIVO' AND p.perfil IN ('PROFESSOR','ADMIN','SUPERINTENDENTE')").bind(church).all()).results;
  if (!people.length) continue;
  const prefs = await preferencesOf(env, church, people);
  const due = [];
  for (const p of people) {
   const pref = prefs.get(p.id);
   if (nowIso < zonedToUtc(local.date, pref.horario_preferencial, zone)) continue;
   if (p.perfil === "PROFESSOR" && pref.resumo_diario && pref.correcoes) due.push({p, tipo: "AV_PROF_CORRECOES", chave: "resumo-correcoes:" + p.id + ":" + local.date});
   if (p.perfil !== "PROFESSOR" && pref.resumo_diario) due.push({p, tipo: "AV_RESUMO_DIARIO", chave: "resumo-diario:" + p.id + ":" + local.date, dias: 1});
   if (p.perfil !== "PROFESSOR" && pref.resumo_semanal && local.weekday === 1) due.push({p, tipo: "AV_RESUMO_SEMANAL", chave: "resumo-semanal:" + p.id + ":" + local.date, dias: 7});
  }
  if (!due.length) continue;
  const existing = new Set((await db.prepare("SELECT chave_idempotencia AS c FROM avaliacao_notificacoes_fila WHERE chave_idempotencia IN (" + due.map(() => "?").join(",") + ")").bind(...due.map(d => d.chave)).all()).results.map(r => r.c));
  const todo = due.filter(d => !existing.has(d.chave));
  if (!todo.length) continue;
  const items = [];
  // Correções pendentes por classe (classe da tentativa; sem registro, a classe atual do aluno).
  let pendingByClass = null, profClasses = null;
  if (todo.some(d => d.tipo === "AV_PROF_CORRECOES")) {
   pendingByClass = new Map((await db.prepare("SELECT COALESCE(t.classe_id,p.classe_id) AS cls,count(*) AS n FROM avaliacao_tentativas t JOIN avaliacoes a ON a.id=t.avaliacao_id AND a.igreja_id=t.igreja_id AND a.cancelada_em IS NULL JOIN pessoas p ON p.id=t.pessoa_id WHERE t.igreja_id=? AND t.status IN ('ENVIADA','EXPIRADA') AND COALESCE(t.correcao_status,'')<>'CONCLUIDA' GROUP BY cls").bind(church).all()).results.map(r => [r.cls, r.n]));
   profClasses = new Map();
   for (const r of (await db.prepare("SELECT pr.id AS prof,c.id AS cls FROM pessoas pr JOIN classes c ON c.igreja_id=pr.igreja_id AND c.ativa=1 AND (c.id=pr.classe_id OR c.id IN (SELECT au.classe_id FROM aulas au JOIN trimestres tr ON tr.id=au.trimestre_id WHERE tr.igreja_id=pr.igreja_id AND au.professor_id=pr.id)) WHERE pr.igreja_id=? AND pr.perfil='PROFESSOR' AND pr.ativo=1 AND pr.status='ATIVO'").bind(church).all()).results) {
    if (!profClasses.has(r.prof)) profClasses.set(r.prof, new Set());
    profClasses.get(r.prof).add(r.cls);
   }
  }
  const digestCache = new Map();
  for (const d of todo) {
   if (d.tipo === "AV_PROF_CORRECOES") {
    const n = [...(profClasses.get(d.p.id) ?? [])].reduce((s, c) => s + (pendingByClass.get(c) ?? 0), 0);
    if (!n) continue;
    items.push({...d, titulo: "Correções pendentes", mensagem: "Você tem " + n + (n === 1 ? " correção pendente" : " correções pendentes") + " nas suas classes.", url: "/avaliacoes/correcoes", detalhes: {quantidade: n}});
   } else {
    if (!digestCache.has(d.dias)) digestCache.set(d.dias, await pedagogicalDigest(env, church, nowIso, d.dias));
    const data = digestCache.get(d.dias);
    const msg = digestMessage(d.dias === 7 ? "SEMANAL" : "DIARIO", data);
    items.push({...d, ...msg, url: "/avaliacoes/analises", detalhes: data});
   }
  }
  const stmts = items.map(it => db.prepare("INSERT OR IGNORE INTO avaliacao_notificacoes_fila(id,igreja_id,pessoa_id,tipo,categoria,entidade_tipo,entidade_id,titulo,mensagem,url,detalhes_json,agendada_para,status,tentativas,max_tentativas,chave_idempotencia,created_at,updated_at) VALUES (?,?,?,?,?,?,NULL,?,?,?,?,?,'PENDENTE',0,5,?,?,?)")
   .bind(newId(), church, it.p.id, it.tipo, it.tipo === "AV_PROF_CORRECOES" ? "RESUMOS" : "RESUMOS", "RESUMO", it.titulo, it.mensagem, it.url, JSON.stringify(it.detalhes ?? {}), nowIso, it.chave, nowIso, nowIso));
  if (stmts.length) queued += (await db.batch(stmts)).reduce((n, r) => n + (r.meta?.changes ?? 0), 0);
 }
 return {enfileirados: queued, igrejas: churches.length};
}

// Resumo pedagógico com os indicadores reais da Missão 07 (mesmas funções e fórmulas do painel).
export async function pedagogicalDigest(env, church, nowIso, dias) {
 const actor = {igreja_id: church, perfil: "ADMIN", id: ""};
 const de = isoMinus(nowIso, dias * 1440);
 const ctx = {filters: {de}, classes: null};
 const [panel, cls, counts] = await Promise.all([
  panelData(env, actor, ctx),
  classesData(env, actor, ctx),
  env.DB.prepare("SELECT (SELECT count(*) FROM avaliacoes a WHERE a.igreja_id=?1 AND " + OPEN + " AND (a.encerra_em IS NULL OR a.encerra_em>?2)) AS disponiveis,"
   + "(SELECT count(*) FROM avaliacoes a WHERE a.igreja_id=?1 AND a.cancelada_em IS NULL AND a.encerrada_em>=?3 AND a.encerrada_em<=?2) AS encerradas,"
   + "(SELECT count(*) FROM avaliacao_tentativas t JOIN avaliacoes a ON a.id=t.avaliacao_id AND a.igreja_id=t.igreja_id AND a.cancelada_em IS NULL WHERE t.igreja_id=?1 AND t.status IN ('ENVIADA','EXPIRADA') AND COALESCE(t.correcao_status,'')<>'CONCLUIDA') AS pendentes,"
   + "(SELECT count(*) FROM avaliacoes a WHERE a.igreja_id=?1 AND a.status IN ('ENCERRADA','ARQUIVADA') AND a.cancelada_em IS NULL AND " + RELEASE_MODE + "='MANUAL' AND a.resultado_publicado_em IS NULL AND NOT " + PENDING_CORRECTION
   + " AND EXISTS (SELECT 1 FROM avaliacao_resultados r WHERE r.avaliacao_id=a.id AND r.igreja_id=a.igreja_id AND r.status='FINAL')) AS aguardando").bind(church, nowIso, de).first()
 ]);
 return {
  periodo_dias: dias, de, ate: nowIso,
  disponiveis: counts.disponiveis ?? 0, encerradas: counts.encerradas ?? 0,
  participacao: panel.indicadores.taxa_participacao, media_geral: panel.indicadores.media_geral,
  correcoes_pendentes: counts.pendentes ?? 0, aguardando_divulgacao: counts.aguardando ?? 0,
  classes_acompanhamento: cls.classes.filter(c => c.acompanhamento).length
 };
}
