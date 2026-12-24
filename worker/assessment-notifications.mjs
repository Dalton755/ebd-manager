// Missão 08: fila de notificações das avaliações (processamento, revalidação, entrega interna e Push),
// preferências, central, configuração da igreja e diagnóstico operacional.
//
// Rotas (todas exigem sessão; validação de igreja, perfil e escopo no servidor):
//   GET|PUT /api/avaliacoes/notificacoes/preferencias   preferências da própria pessoa
//   POST    /api/avaliacoes/notificacoes/teste          notificação de teste (interna e Push), sem texto livre
//   POST    /api/avaliacoes/notificacoes/recebida       confirmação do dispositivo (Service Worker) ou abertura
//   GET     /api/avaliacoes/notificacoes/destino?id=    destino seguro, conferindo as permissões atuais
//   GET|PUT /api/avaliacoes/notificacoes/configuracao   lembretes, exportação por professores e desempate (gravação: ADMIN)
//   GET     /api/avaliacoes/automacoes/diagnostico      painel operacional (ADMIN e SUPERINTENDENTE)
//   POST    /api/avaliacoes/automacoes/reprocessar      devolve falhas recuperáveis à fila (ADMIN, com confirmação)
import {reply, fail, readBody, findForActor} from "./assessments-preview.mjs";
import {isId, CHURCH_WIDE_ROLES} from "./assessment-core.mjs";
import {churchTimeZone, STUDENT_ELIGIBLE_SQL} from "./assessment-lifecycle.mjs";
import {keys as vapidKeys, send as sendPush} from "./push-preview.mjs";
import {
 NOTIFICATION_TYPES, defaultPreferences, validatePreferences, PREFERENCE_FLAGS, inQuietHours, quietHoursEnd,
 backoffMs, classifyPushStatus, alterationMessage, pushPayload, safeUrl, newId, STALE_MINUTES, MAX_ATTEMPTS
} from "./assessment-notifications-core.mjs";

const FINISHED = "('ENVIADA','EXPIRADA','PENDENTE_CORRECAO','CORRIGIDA')";
const OPEN = "a.status='LIBERADA' AND a.cancelada_em IS NULL AND a.versao_publicada_id IS NOT NULL";
const RESPONSIBLE_OF = "EXISTS (SELECT 1 FROM classes c WHERE c.igreja_id=a.igreja_id AND c.ativa=1 AND c.id IN (SELECT ac.classe_id FROM avaliacao_classes ac WHERE ac.avaliacao_id=a.id AND ac.igreja_id=a.igreja_id)"
 + " AND (c.id=?3 OR c.id IN (SELECT au.classe_id FROM aulas au JOIN trimestres tr ON tr.id=au.trimestre_id WHERE tr.igreja_id=a.igreja_id AND au.professor_id=?2)))";
const PENDING_CORRECTION = "EXISTS (SELECT 1 FROM avaliacao_tentativas t WHERE t.avaliacao_id=a.id AND t.igreja_id=a.igreja_id AND t.status IN ('ENVIADA','EXPIRADA') AND COALESCE(t.correcao_status,'')<>'CONCLUIDA')";

// ---------- Esquema auxiliar ----------

let columnsReady = false;
// p256dh/auth existem no banco de produção (criadas fora das migrations) e faltam em bancos novos.
export async function ensureNotificationColumns(env) {
 if (columnsReady) return;
 const info = await env.DB.prepare("PRAGMA table_info(push_dispositivos)").all().catch(() => ({results: []}));
 const cols = new Set((info.results ?? []).map(c => c.name));
 if (cols.size) for (const c of ["p256dh", "auth"]) if (!cols.has(c)) {
  try { await env.DB.prepare("ALTER TABLE push_dispositivos ADD COLUMN " + c + " TEXT").run(); }
  catch (e) { if (!/duplicate column/i.test(String(e?.message))) throw e; }
 }
 columnsReady = true;
}
export function resetNotificationColumnsCache() { columnsReady = false; }

// ---------- Preferências ----------

export async function preferencesOf(env, church, people) {
 const out = new Map();
 if (!people.length) return out;
 const rows = (await env.DB.prepare("SELECT * FROM avaliacao_notificacao_preferencias WHERE igreja_id=? AND pessoa_id IN (" + people.map(() => "?").join(",") + ")").bind(church, ...people.map(p => p.id)).all()).results;
 const byId = new Map(rows.map(r => [r.pessoa_id, r]));
 for (const p of people) {
  const row = byId.get(p.id), def = defaultPreferences(p.perfil);
  out.set(p.id, row ? {...def, ...Object.fromEntries(Object.keys(def).map(k => [k, row[k] ?? def[k]])), salvo: true} : {...def, salvo: false});
 }
 return out;
}

async function savePreferences(env, actor, req) {
 const body = await readBody(req);
 if (!body || typeof body !== "object") return fail("Dados inválidos.", 400);
 const current = (await preferencesOf(env, actor.igreja_id, [actor])).get(actor.id);
 const v = validatePreferences(body, current);
 if (v.error) return fail(v.error, 400);
 const d = v.data, now = new Date().toISOString();
 await env.DB.prepare("INSERT INTO avaliacao_notificacao_preferencias(igreja_id,pessoa_id," + PREFERENCE_FLAGS.join(",") + ",horario_preferencial,silencio_inicio,silencio_fim,push_recusado_em,updated_at) VALUES (?,?," + PREFERENCE_FLAGS.map(() => "?").join(",") + ",?,?,?,?,?)"
  + " ON CONFLICT(igreja_id,pessoa_id) DO UPDATE SET " + [...PREFERENCE_FLAGS, "horario_preferencial", "silencio_inicio", "silencio_fim", "push_recusado_em", "updated_at"].map(k => k + "=excluded." + k).join(","))
  .bind(actor.igreja_id, actor.id, ...PREFERENCE_FLAGS.map(k => d[k]), d.horario_preferencial, d.silencio_inicio, d.silencio_fim, d.push_recusado_em, now).run();
 return preferencesView(env, actor);
}

async function preferencesView(env, actor) {
 const pref = (await preferencesOf(env, actor.igreja_id, [actor])).get(actor.id);
 const k = await vapidKeys(env).catch(() => null);
 const devices = await env.DB.prepare("SELECT count(*) AS n FROM push_dispositivos WHERE igreja_id=? AND pessoa_id=?").bind(actor.igreja_id, actor.id).first().catch(() => ({n: 0}));
 const manager = actor.perfil !== "ALUNO";
 return reply({
  preferencias: pref, padrao: defaultPreferences(actor.perfil), fuso_horario: await churchTimeZone(env, actor.igreja_id),
  push: {configurado: !!k, chave_publica: k?.publicKey ?? null, dispositivos: devices?.n ?? 0},
  opcoes: {
   avaliacoes: true, lembretes: true, resultados: actor.perfil === "ALUNO", correcoes: actor.perfil === "PROFESSOR", entregas: actor.perfil === "PROFESSOR",
   resumo_diario: manager, resumo_semanal: CHURCH_WIDE_ROLES.includes(actor.perfil)
  }
 });
}

// ---------- Configuração da igreja ----------

export async function churchSettings(env, church) {
 const row = await env.DB.prepare("SELECT lembrete_24h,lembrete_2h,lembrete_30min,exportacao_professores,ranking_desempate_tempo FROM avaliacao_configuracoes WHERE igreja_id=?").bind(church).first().catch(() => null);
 return {
  lembrete_24h: (row?.lembrete_24h ?? 1) === 1, lembrete_2h: (row?.lembrete_2h ?? 1) === 1, lembrete_30min: (row?.lembrete_30min ?? 1) === 1,
  exportacao_professores: row?.exportacao_professores === 1, ranking_desempate_tempo: row?.ranking_desempate_tempo === 1
 };
}
const SETTING_KEYS = ["lembrete_24h", "lembrete_2h", "lembrete_30min", "exportacao_professores", "ranking_desempate_tempo"];

async function saveSettings(env, actor, req) {
 if (actor.perfil !== "ADMIN") return fail("Somente o administrador altera estas configurações.", 403);
 const body = await readBody(req);
 if (!body) return fail("Dados inválidos.", 400);
 const cur = await churchSettings(env, actor.igreja_id), next = {...cur};
 for (const k of SETTING_KEYS) {
  if (body[k] === undefined) continue;
  if (typeof body[k] !== "boolean") return fail("Valor inválido: " + k + ".", 400);
  next[k] = body[k];
 }
 const changed = SETTING_KEYS.filter(k => cur[k] !== next[k]);
 if (!changed.length) return reply(next);
 const now = new Date().toISOString();
 // Linha nova: ranking desabilitado por padrão (privacidade para igrejas novas). Linha existente: preserva o ranking.
 await env.DB.batch([
  env.DB.prepare("INSERT INTO avaliacao_configuracoes(igreja_id,ranking_habilitado," + SETTING_KEYS.join(",") + ",atualizado_por,updated_at) VALUES (?,0," + SETTING_KEYS.map(() => "?").join(",") + ",?,?)"
   + " ON CONFLICT(igreja_id) DO UPDATE SET " + SETTING_KEYS.map(k => k + "=excluded." + k).join(",") + ",atualizado_por=excluded.atualizado_por,updated_at=excluded.updated_at")
   .bind(actor.igreja_id, ...SETTING_KEYS.map(k => next[k] ? 1 : 0), actor.id, now),
  env.DB.prepare("INSERT INTO avaliacao_eventos(id,igreja_id,avaliacao_id,pessoa_id,tipo,detalhes_json,created_at) VALUES (?,?,NULL,?,?,?,?)")
   .bind(newId(), actor.igreja_id, actor.id, changed.includes("exportacao_professores") ? "EXPORTACAO_PROFESSORES_" + (next.exportacao_professores ? "AUTORIZADA" : "REVOGADA") : "AUTOMACOES_CONFIGURADAS",
    JSON.stringify({campos: changed, antes: Object.fromEntries(changed.map(k => [k, cur[k]])), depois: Object.fromEntries(changed.map(k => [k, next[k]]))}), now)
 ]);
 return reply(next);
}

// ---------- Revalidação imediatamente antes do envio ----------

async function revalidate(env, item, person, now) {
 const db = env.DB, church = item.igreja_id, av = item.entidade_id;
 let d = {};
 try { d = JSON.parse(item.detalhes_json || "{}"); } catch { d = {}; }
 const one = (sql, ...args) => db.prepare(sql).bind(...args).first();
 const student = person.perfil === "ALUNO";
 const eligible = async () => student && person.classe_id && await one("SELECT 1 AS ok FROM avaliacoes a WHERE a.id=? AND a.igreja_id=? AND " + STUDENT_ELIGIBLE_SQL, av, church, person.classe_id, person.id, person.id);
 const responsible = async (extra = "1=1") => person.perfil === "PROFESSOR" && await one("SELECT 1 AS ok FROM avaliacoes a WHERE a.id=?1 AND a.igreja_id=?4 AND " + RESPONSIBLE_OF + " AND " + extra, av, person.id, person.classe_id ?? "", church);
 switch (item.tipo) {
  case "AV_NOVA":
   if (!await eligible()) return {ok: false, motivo: "Aluno não está mais elegível."};
   if (!await one("SELECT 1 AS ok FROM avaliacoes a WHERE a.id=? AND a.igreja_id=? AND " + OPEN + " AND (a.encerra_em IS NULL OR a.encerra_em>?)", av, church, now)) return {ok: false, motivo: "Avaliação não está mais disponível."};
   if (await one("SELECT 1 AS ok FROM avaliacao_tentativas WHERE avaliacao_id=? AND pessoa_id=? AND status IN " + FINISHED, av, person.id)) return {ok: false, motivo: "Aluno já concluiu a avaliação."};
   return {ok: true};
  case "AV_LEMBRETE":
   if (!await eligible()) return {ok: false, motivo: "Aluno não está mais elegível."};
   if (!await one("SELECT 1 AS ok FROM avaliacoes a WHERE a.id=? AND a.igreja_id=? AND " + OPEN + " AND a.encerra_em>?", av, church, now)) return {ok: false, motivo: "Avaliação encerrada ou indisponível."};
   if (await one("SELECT 1 AS ok FROM avaliacao_tentativas WHERE avaliacao_id=? AND pessoa_id=? AND (status IN " + FINISHED + " OR status='EM_ANDAMENTO')", av, person.id)) return {ok: false, motivo: "Aluno já concluiu ou está respondendo."};
   if (!await one("SELECT 1 AS ok FROM avaliacoes a WHERE a.id=? AND (SELECT count(*) FROM avaliacao_tentativas t WHERE t.avaliacao_id=a.id AND t.pessoa_id=? AND t.status<>'ANULADA')<a.tentativas_max", av, person.id)) return {ok: false, motivo: "Sem tentativa disponível."};
   return {ok: true};
  case "AV_EM_ANDAMENTO":
   if (!await one("SELECT 1 AS ok FROM avaliacao_tentativas t JOIN avaliacoes a ON a.id=t.avaliacao_id WHERE t.id=? AND t.pessoa_id=? AND t.igreja_id=? AND t.status='EM_ANDAMENTO' AND a.cancelada_em IS NULL AND (t.prazo_em IS NULL OR t.prazo_em>?4) AND (a.encerra_em IS NULL OR a.encerra_em>?4)", d.tentativa_id ?? "", person.id, church, now)) return {ok: false, motivo: "Tentativa já entregue ou encerrada."};
   return {ok: true};
  case "AV_RESULTADO":
   if (!await one("SELECT 1 AS ok FROM avaliacao_resultados r JOIN avaliacoes a ON a.id=r.avaliacao_id AND a.igreja_id=r.igreja_id WHERE r.avaliacao_id=? AND r.pessoa_id=? AND r.igreja_id=? AND r.status='FINAL' AND r.publicado_em IS NOT NULL AND a.cancelada_em IS NULL", av, person.id, church)) return {ok: false, motivo: "Resultado não está divulgado."};
   return {ok: true};
  case "AV_ALTERACAO": {
   const a = await one("SELECT titulo,cancelada_em FROM avaliacoes WHERE id=? AND igreja_id=?", av, church);
   if (!a) return {ok: false, motivo: "Avaliação não encontrada."};
   if ((d.REVISAO || d.ANULACAO) && !d.CANCELADA && !await one("SELECT 1 AS ok FROM avaliacao_resultados WHERE avaliacao_id=? AND pessoa_id=? AND igreja_id=? AND publicado_em IS NOT NULL", av, person.id, church)) return {ok: false, motivo: "Resultado não está mais divulgado."};
   return {ok: true, ...alterationMessage(d.titulo ?? a.titulo, d)};
  }
  case "AV_PROF_ENCERRAMENTO":
   return await responsible(OPEN + " AND a.encerra_em>'" + now + "'") ? {ok: true} : {ok: false, motivo: "Professor sem responsabilidade atual pela classe ou avaliação encerrada."};
  case "AV_PROF_ENCERRADA_PENDENTE":
   return await responsible(PENDING_CORRECTION) ? {ok: true} : {ok: false, motivo: "Sem correções pendentes ou professor sem responsabilidade atual."};
  case "AV_PROF_AGUARDANDO_DIVULGACAO":
   return await responsible("a.resultado_publicado_em IS NULL AND a.cancelada_em IS NULL AND NOT " + PENDING_CORRECTION) ? {ok: true} : {ok: false, motivo: "Resultados já divulgados ou professor sem responsabilidade atual."};
  case "AV_PROF_ENTREGAS":
  case "AV_PROF_CORRECOES":
   return person.perfil === "PROFESSOR" ? {ok: true} : {ok: false, motivo: "Destinatário não é mais professor."};
  case "AV_RESUMO_DIARIO":
  case "AV_RESUMO_SEMANAL":
   return CHURCH_WIDE_ROLES.includes(person.perfil) ? {ok: true} : {ok: false, motivo: "Destinatário não é mais gestor da igreja."};
  case "AV_TESTE":
   return {ok: true};
  default:
   return {ok: false, motivo: "Tipo de notificação desconhecido."};
 }
}

// ---------- Processamento da fila ----------

const sha256 = async s => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))).map(x => x.toString(16).padStart(2, "0")).join("");

export async function processQueue(env, {now = new Date().toISOString(), limits = {fila: 40, push: 25}, deadline = Infinity, onlyId = null} = {}) {
 const db = env.DB;
 const stats = {recuperadas: 0, processadas: 0, enviadas: 0, ignoradas: 0, falhas: 0, retentativas: 0, adiadas: 0, push_aceitos: 0, push_invalidos: 0, silencio: 0};
 // Recuperação de itens abandonados (execução interrompida): voltam à fila ou, no limite de tentativas, viram FALHA.
 const stale = new Date(Date.parse(now) - STALE_MINUTES * 60000).toISOString();
 const rec = await db.batch([
  db.prepare("UPDATE avaliacao_notificacoes_fila SET status='PENDENTE',lote_id=NULL,processando_desde=NULL,proxima_tentativa_em=?,motivo_falha='Processamento interrompido; devolvido à fila.',updated_at=? WHERE status='PROCESSANDO' AND processando_desde<? AND tentativas<max_tentativas").bind(now, now, stale),
  db.prepare("UPDATE avaliacao_notificacoes_fila SET status='FALHA',lote_id=NULL,processada_em=?,motivo_falha='Processamento interrompido repetidamente; limite de tentativas atingido.',updated_at=? WHERE status='PROCESSANDO' AND processando_desde<? AND tentativas>=max_tentativas").bind(now, now, stale)
 ]);
 stats.recuperadas = (rec[0].meta?.changes ?? 0) + (rec[1].meta?.changes ?? 0);
 // Reserva atômica do lote: só itens PENDENTE vencidos; cada item é reservado por um único processador.
 const lote = newId();
 const claimed = (await db.prepare("UPDATE avaliacao_notificacoes_fila SET status='PROCESSANDO',lote_id=?1,processando_desde=?2,tentativas=tentativas+1,updated_at=?2 WHERE id IN (SELECT id FROM avaliacao_notificacoes_fila WHERE status='PENDENTE' AND agendada_para<=?2 AND (proxima_tentativa_em IS NULL OR proxima_tentativa_em<=?2)"
  + (onlyId ? " AND id=?4" : "") + " ORDER BY agendada_para LIMIT ?3) AND status='PENDENTE' RETURNING *").bind(...[lote, now, limits.fila, ...(onlyId ? [onlyId] : [])]).all()).results;
 if (!claimed.length) return stats;
 const vapid = await vapidKeys(env).catch(e => { console.error("vapid", e?.message); return null; });
 const zones = new Map();
 let pushBudget = limits.push;
 const finish = (item, sets, args) => db.prepare("UPDATE avaliacao_notificacoes_fila SET " + sets + ",lote_id=NULL,processando_desde=NULL,updated_at=? WHERE id=? AND lote_id=?").bind(...args, now, item.id, lote).run();
 for (const item of claimed.sort((a, b) => a.agendada_para.localeCompare(b.agendada_para))) {
  if (Date.now() > deadline) {
   await finish(item, "status='PENDENTE',tentativas=tentativas-1", []); stats.adiadas++; continue;
  }
  stats.processadas++;
  try {
   const ignore = async motivo => { await finish(item, "status='IGNORADA',processada_em=?,motivo_falha=?", [now, motivo]); stats.ignoradas++; };
   const person = await db.prepare("SELECT p.id,p.perfil,p.classe_id FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id AND i.ativa=1 WHERE p.id=? AND p.igreja_id=? AND p.ativo=1 AND p.status='ATIVO'").bind(item.pessoa_id, item.igreja_id).first();
   if (!person) { await ignore("Destinatário inativo ou fora da igreja."); continue; }
   if (item.expira_em && item.expira_em <= now) { await ignore("O prazo do aviso terminou antes do envio."); continue; }
   const v = await revalidate(env, item, person, now);
   if (!v.ok) { await ignore(v.motivo); continue; }
   const pref = (await preferencesOf(env, item.igreja_id, [person])).get(person.id);
   const def = NOTIFICATION_TYPES[item.tipo] ?? {};
   if ((def.preferencia && !pref[def.preferencia]) || (def.tambem && !pref[def.tambem])) { await ignore("Desativada nas preferências do destinatário."); continue; }
   if (!pref.push && !pref.interna) { await ignore("Notificações internas e Push desativadas pelo destinatário."); continue; }
   const titulo = v.titulo ?? item.titulo, mensagem = v.mensagem ?? item.mensagem, url = safeUrl(item.url);
   // Canal interno (caixa do sino): id da notificação = id do item, então nunca é gravada duas vezes.
   let interno = item.canal_interno;
   if (!interno) {
    if (pref.interna) {
     await db.prepare("INSERT OR IGNORE INTO notificacoes(id,igreja_id,pessoa_id,tipo,titulo,mensagem,aula_id,url,lida,created_at) VALUES (?,?,?,?,?,?,NULL,?,0,?)").bind(item.id, item.igreja_id, person.id, item.tipo, titulo, mensagem, url, now).run();
     interno = "ENTREGUE";
    } else interno = "DESATIVADO";
   }
   // Canal Push.
   let push = item.canal_push === "FALHA" ? null : item.canal_push, motivo = null;
   if (!push) {
    if (!pref.push) push = "DESATIVADO";
    else if (!vapid) push = "NAO_CONFIGURADO";
    else {
     if (!zones.has(item.igreja_id)) zones.set(item.igreja_id, await churchTimeZone(env, item.igreja_id));
     const zone = zones.get(item.igreja_id);
     if (item.tipo !== "AV_TESTE" && inQuietHours(now, zone, pref.silencio_inicio, pref.silencio_fim)) {
      const until = quietHoursEnd(now, zone, pref.silencio_inicio, pref.silencio_fim);
      if (item.expira_em && until >= item.expira_em) { push = "DESATIVADO"; motivo = "Push não enviado: horário de silêncio até o fim do prazo."; }
      else {
       await finish(item, "status='PENDENTE',tentativas=tentativas-1,agendada_para=?,canal_interno=?,notificacao_id=?,motivo_falha=?", [until, interno, interno === "ENTREGUE" ? item.id : null, "Push adiado pelo horário de silêncio."]);
       stats.silencio++; continue;
      }
     } else {
      const devices = (await db.prepare("SELECT endpoint,p256dh,auth FROM push_dispositivos WHERE igreja_id=? AND pessoa_id=? ORDER BY criado_em DESC LIMIT 5").bind(item.igreja_id, person.id).all()).results;
      if (!devices.length) push = "SEM_DISPOSITIVO";
      else if (pushBudget < devices.length) {
       await finish(item, "status='PENDENTE',tentativas=tentativas-1,canal_interno=?,notificacao_id=?", [interno, interno === "ENTREGUE" ? item.id : null]);
       stats.adiadas++; continue;
      } else {
       pushBudget -= devices.length;
       const outcome = {ACEITO: 0, INVALIDA: 0, RECUSADO: 0, TEMPORARIA: 0}, codes = [];
       const payload = pushPayload({...item, titulo, mensagem, url});
       const logs = [];
       for (const dev of devices) {
        let status = 0;
        try { status = await sendPush(env, vapid, dev.endpoint, dev, payload, {ttl: item.expira_em ? Math.max(60, Math.floor((Date.parse(item.expira_em) - Date.parse(now)) / 1000)) : 86400, topic: payload.tag.slice(0, 32).replace(/[^A-Za-z0-9_-]/g, "")}); } catch { status = 0; }
        const kind = classifyPushStatus(status);
        outcome[kind]++; codes.push(status);
        logs.push(db.prepare("INSERT INTO notificacoes_push_envios(id,igreja_id,pessoa_id,notificacao_id,campanha_id,dispositivo_hash,status,codigo_http,criado_em) VALUES (?,?,?,?,NULL,?,?,?,?)")
         .bind(newId(), item.igreja_id, person.id, item.id, await sha256(dev.endpoint), kind === "ACEITO" ? "ACEITO" : kind === "INVALIDA" ? "INVALIDA" : kind === "RECUSADO" ? "RECUSADO" : "FALHA", status || null, now));
        // Inscrição inválida (404/410): removida, como já fazia o despacho existente.
        if (kind === "INVALIDA") logs.push(db.prepare("DELETE FROM push_dispositivos WHERE endpoint=? AND igreja_id=? AND pessoa_id=?").bind(dev.endpoint, item.igreja_id, person.id));
       }
       await db.batch(logs);
       stats.push_aceitos += outcome.ACEITO; stats.push_invalidos += outcome.INVALIDA;
       if (outcome.ACEITO) push = "ACEITO";
       else if (outcome.TEMPORARIA) {
        if (item.tentativas < (item.max_tentativas ?? MAX_ATTEMPTS)) {
         const next = new Date(Date.parse(now) + backoffMs(item.tentativas)).toISOString();
         await finish(item, "status='PENDENTE',proxima_tentativa_em=?,canal_interno=?,notificacao_id=?,canal_push='FALHA',motivo_falha=?", [next, interno, interno === "ENTREGUE" ? item.id : null, "Serviço Push indisponível (HTTP " + codes.join(", ") + "). Nova tentativa programada."]);
         stats.retentativas++; continue;
        }
        await finish(item, "status='FALHA',processada_em=?,canal_interno=?,notificacao_id=?,canal_push='FALHA',motivo_falha=?", [now, interno, interno === "ENTREGUE" ? item.id : null, "Serviço Push indisponível após " + item.tentativas + " tentativas (HTTP " + codes.join(", ") + ")."]);
        stats.falhas++; continue;
       } else push = outcome.INVALIDA && !outcome.RECUSADO ? "SEM_DISPOSITIVO" : "RECUSADO";
       if (push !== "ACEITO") motivo = "Push: " + (outcome.INVALIDA ? outcome.INVALIDA + " inscrição(ões) inválida(s) removida(s)" : "") + (outcome.RECUSADO ? " recusado pelo serviço (HTTP " + codes.join(", ") + ")" : "");
      }
     }
    }
   }
   if (interno !== "ENTREGUE" && push !== "ACEITO") {
    await finish(item, "status='IGNORADA',processada_em=?,canal_interno=?,canal_push=?,motivo_falha=?", [now, interno, push, motivo ?? "Nenhum canal disponível para o destinatário (sem caixa interna e sem Push aceito)."]);
    stats.ignoradas++; continue;
   }
   await finish(item, "status='ENVIADA',processada_em=?,canal_interno=?,canal_push=?,notificacao_id=?,push_aceito_em=?,titulo=?,mensagem=?,motivo_falha=?", [now, interno, push, interno === "ENTREGUE" ? item.id : null, push === "ACEITO" ? now : null, titulo, mensagem, motivo]);
   stats.enviadas++;
  } catch (e) {
   console.error("fila_notificacoes", e?.message);
   const last = item.tentativas >= (item.max_tentativas ?? MAX_ATTEMPTS);
   await finish(item, last ? "status='FALHA',processada_em=?,motivo_falha=?" : "status='PENDENTE',proxima_tentativa_em=?,motivo_falha=?",
    [last ? now : new Date(Date.parse(now) + backoffMs(item.tentativas)).toISOString(), "Erro interno: " + String(e?.message ?? e).slice(0, 200)]).catch(() => {});
   if (last) stats.falhas++; else stats.retentativas++;
  }
 }
 return stats;
}

// ---------- Teste, confirmação e destino ----------

async function sendTest(env, actor) {
 const now = new Date().toISOString(), bucket = Math.floor(Date.now() / 30000);
 const id = newId();
 const ins = await env.DB.prepare("INSERT OR IGNORE INTO avaliacao_notificacoes_fila(id,igreja_id,pessoa_id,tipo,categoria,entidade_tipo,entidade_id,titulo,mensagem,url,agendada_para,status,tentativas,max_tentativas,chave_idempotencia,created_at,updated_at) VALUES (?,?,?,'AV_TESTE','TESTE','TESTE',NULL,'Teste de notificações','As notificações de avaliações estão funcionando neste dispositivo.','/notificacoes',?,'PENDENTE',0,1,?,?,?)")
  .bind(id, actor.igreja_id, actor.id, now, "teste:" + actor.id + ":" + bucket, now, now).run();
 if (!ins.meta?.changes) return fail("Aguarde 30 segundos entre testes.", 429);
 await processQueue(env, {now, limits: {fila: 1, push: 5}, onlyId: id});
 const row = await env.DB.prepare("SELECT status,canal_interno,canal_push,motivo_falha FROM avaliacao_notificacoes_fila WHERE id=?").bind(id).first();
 return reply({id, ...row, observacao: row?.canal_push === "ACEITO" ? "O serviço Push aceitou o envio. A entrega no aparelho é confirmada quando o aplicativo registrar o recebimento." : null});
}

async function markReceipt(env, actor, req) {
 const body = await readBody(req);
 if (!body || typeof body.id !== "string" || !/^[a-f0-9]{32}$/.test(body.id) || !["recebida", "aberta"].includes(body.evento)) return fail("Confirmação inválida.", 400);
 const col = body.evento === "aberta" ? "aberta_em" : "recebida_em";
 const now = new Date().toISOString();
 const r = await env.DB.prepare("UPDATE avaliacao_notificacoes_fila SET " + col + "=COALESCE(" + col + ",?),recebida_em=COALESCE(recebida_em,?) WHERE id=? AND igreja_id=? AND pessoa_id=?").bind(now, now, body.id, actor.igreja_id, actor.id).run();
 return r.meta?.changes ? reply({ok: true}) : fail("Notificação não encontrada.", 404);
}

// Destino conferido com as permissões atuais: quem perdeu o acesso volta à lista, sem expor o item.
async function destination(env, actor, scope, url) {
 const id = url.searchParams.get("id") ?? "";
 if (!/^[a-f0-9]{32}$/.test(id)) return fail("Notificação inválida.", 400);
 const n = await env.DB.prepare("SELECT id,tipo,url FROM notificacoes WHERE id=? AND igreja_id=? AND pessoa_id=?").bind(id, actor.igreja_id, actor.id).first();
 if (!n) return fail("Notificação não encontrada.", 404);
 const item = await env.DB.prepare("SELECT entidade_id,tipo FROM avaliacao_notificacoes_fila WHERE id=? AND igreja_id=? AND pessoa_id=?").bind(id, actor.igreja_id, actor.id).first();
 const now = new Date().toISOString();
 await env.DB.prepare("UPDATE avaliacao_notificacoes_fila SET aberta_em=COALESCE(aberta_em,?) WHERE id=? AND pessoa_id=?").bind(now, id, actor.id).run();
 const target = safeUrl(n.url);
 const denied = msg => reply({url: actor.perfil === "ALUNO" ? "/avaliacoes" : "/avaliacoes", permitido: false, aviso: msg});
 if (!item?.entidade_id || !isId(item.entidade_id)) return reply({url: target, permitido: true});
 const found = await findForActor(env, actor, scope, item.entidade_id);
 if (!found) return denied("Você não tem mais acesso a esta avaliação.");
 if (actor.perfil !== "ALUNO" && scope !== null && !found.ids.some(c => scope.has(c))) return denied("Esta avaliação não pertence mais às suas classes.");
 if (actor.perfil === "ALUNO" && /\/resultado$/.test(target)) {
  const ok = await env.DB.prepare("SELECT 1 AS ok FROM avaliacao_resultados WHERE avaliacao_id=? AND pessoa_id=? AND igreja_id=? AND publicado_em IS NOT NULL").bind(item.entidade_id, actor.id, actor.igreja_id).first();
  if (!ok) return denied("O resultado ainda não está disponível.");
 }
 return reply({url: target, permitido: true});
}

// ---------- Diagnóstico ----------

async function diagnostics(env, actor) {
 if (!CHURCH_WIDE_ROLES.includes(actor.perfil)) return fail("Diagnóstico restrito a administradores e superintendentes.", 403);
 const db = env.DB, church = actor.igreja_id, now = new Date().toISOString();
 const day = new Date(Date.now() - 86400000).toISOString(), month = new Date(Date.now() - 30 * 86400000).toISOString();
 const [last, runs, queue, recent, devices, pushes, failures, delays] = await Promise.all([
  db.prepare("SELECT origem,agendada_para,iniciada_em,concluida_em,duracao_ms,atraso_ms,status,erro FROM automacao_execucoes WHERE status<>'IGNORADA' ORDER BY iniciada_em DESC LIMIT 1").first(),
  db.prepare("SELECT count(*) AS execucoes,SUM(status='ERRO') AS erros,SUM(status='IGNORADA') AS ignoradas,AVG(duracao_ms) AS duracao_media,MAX(duracao_ms) AS duracao_max,AVG(atraso_ms) AS atraso_medio,MAX(atraso_ms) AS atraso_max FROM automacao_execucoes WHERE iniciada_em>=?").bind(day).first(),
  db.prepare("SELECT status,count(*) AS n,SUM(tentativas>1) AS retentadas FROM avaliacao_notificacoes_fila WHERE igreja_id=? GROUP BY status").bind(church).all(),
  db.prepare("SELECT count(*) AS enviadas,SUM(canal_push='ACEITO') AS push_aceitos,SUM(recebida_em IS NOT NULL) AS confirmadas_dispositivo,SUM(aberta_em IS NOT NULL) AS abertas FROM avaliacao_notificacoes_fila WHERE igreja_id=? AND status='ENVIADA' AND processada_em>=?").bind(church, day).first(),
  db.prepare("SELECT count(*) AS validas,SUM(falhas>0) AS com_falhas FROM push_dispositivos WHERE igreja_id=?").bind(church).first(),
  db.prepare("SELECT SUM(status='INVALIDA') AS invalidas,SUM(status='ACEITO') AS aceitos,SUM(status IN ('FALHA','RECUSADO')) AS falhas FROM notificacoes_push_envios WHERE igreja_id=? AND criado_em>=?").bind(church, month).first(),
  db.prepare("SELECT f.id,f.tipo,f.status,f.tentativas,f.max_tentativas,f.motivo_falha,f.proxima_tentativa_em,f.updated_at,p.nome FROM avaliacao_notificacoes_fila f LEFT JOIN pessoas p ON p.id=f.pessoa_id WHERE f.igreja_id=? AND (f.status='FALHA' OR (f.status='PENDENTE' AND f.tentativas>0 AND f.canal_push='FALHA')) ORDER BY f.updated_at DESC LIMIT 20").bind(church).all(),
  db.prepare("SELECT count(*) AS atrasadas,MIN(agendada_para) AS mais_antiga FROM avaliacao_notificacoes_fila WHERE igreja_id=? AND status='PENDENTE' AND agendada_para<? AND (proxima_tentativa_em IS NULL OR proxima_tentativa_em<?)").bind(church, new Date(Date.now() - 5 * 60000).toISOString(), now).first()
 ]);
 const byStatus = Object.fromEntries(["PENDENTE", "PROCESSANDO", "ENVIADA", "FALHA", "CANCELADA", "IGNORADA"].map(s => [s, 0]));
 let retentadas = 0;
 for (const r of queue.results) { byStatus[r.status] = r.n; retentadas += r.retentadas ?? 0; }
 const next = new Date(Math.floor(Date.now() / 60000) * 60000 + 60000).toISOString();
 return reply({
  agora: now, cron: {expressao: "* * * * *", ultima_execucao: last ?? null, proxima_prevista: next, ultimas_24h: {execucoes: runs?.execucoes ?? 0, erros: runs?.erros ?? 0, sobrepostas_ignoradas: runs?.ignoradas ?? 0,
   duracao_media_ms: runs?.duracao_media ? Math.round(runs.duracao_media) : null, duracao_max_ms: runs?.duracao_max ?? null, atraso_medio_ms: runs?.atraso_medio ? Math.round(runs.atraso_medio) : null, atraso_max_ms: runs?.atraso_max ?? null}},
  fila: {por_status: byStatus, retentadas, atrasadas: delays?.atrasadas ?? 0, mais_antiga_atrasada: delays?.mais_antiga ?? null},
  ultimas_24h: {enviadas: recent?.enviadas ?? 0, push_aceitos: recent?.push_aceitos ?? 0, confirmadas_dispositivo: recent?.confirmadas_dispositivo ?? 0, abertas: recent?.abertas ?? 0},
  push: {configurado: !!(await vapidKeys(env).catch(() => null)), inscricoes_validas: devices?.validas ?? 0, inscricoes_com_falhas: devices?.com_falhas ?? 0, inscricoes_invalidas_removidas_30d: pushes?.invalidas ?? 0, envios_aceitos_30d: pushes?.aceitos ?? 0, envios_falhos_30d: pushes?.falhas ?? 0},
  falhas_recentes: failures.results.map(f => ({...f, recuperavel: f.status === "FALHA"})),
  observacao: "Aceito pelo serviço Push significa que o serviço recebeu a mensagem; a entrega no aparelho só é confirmada quando o aplicativo instalado registra o recebimento."
 });
}

async function reprocess(env, actor, req) {
 if (actor.perfil !== "ADMIN") return fail("Somente o administrador pode reprocessar falhas.", 403);
 const body = await readBody(req);
 if (!body || body.confirmacao !== true) return fail("Confirme o reprocessamento.", 400);
 const ids = Array.isArray(body.ids) ? body.ids.filter(x => typeof x === "string" && /^[a-f0-9]{32}$/.test(x)).slice(0, 100) : null;
 const now = new Date().toISOString();
 const where = "igreja_id=? AND status='FALHA'" + (ids?.length ? " AND id IN (" + ids.map(() => "?").join(",") + ")" : "");
 const r = await env.DB.batch([
  env.DB.prepare("UPDATE avaliacao_notificacoes_fila SET status='PENDENTE',tentativas=0,proxima_tentativa_em=?,processada_em=NULL,canal_push=CASE WHEN canal_push='FALHA' THEN NULL ELSE canal_push END,motivo_falha='Reprocessamento autorizado pelo administrador.',updated_at=? WHERE " + where).bind(now, now, actor.igreja_id, ...(ids ?? [])),
  env.DB.prepare("INSERT INTO avaliacao_eventos(id,igreja_id,avaliacao_id,pessoa_id,tipo,detalhes_json,created_at) VALUES (?,?,NULL,?,'NOTIFICACOES_REPROCESSADAS',?,?)").bind(newId(), actor.igreja_id, actor.id, JSON.stringify({ids: ids ?? "todas as falhas"}), now)
 ]);
 return reply({reprocessadas: r[0].meta?.changes ?? 0});
}

// ---------- Roteamento ----------

export async function notificationRoutes(env, actor, scope, parts, method, req, url) {
 await ensureNotificationColumns(env);
 const [area, action] = parts;
 if (area === "notificacoes") {
  if (action === "preferencias" && method === "GET") return preferencesView(env, actor);
  if (action === "preferencias" && method === "PUT") return savePreferences(env, actor, req);
  if (action === "teste" && method === "POST") return sendTest(env, actor);
  if (action === "recebida" && method === "POST") return markReceipt(env, actor, req);
  if (action === "destino" && method === "GET") return destination(env, actor, scope, url);
  if (action === "configuracao" && method === "GET") {
   if (actor.perfil === "ALUNO") return fail("Configuração restrita aos responsáveis.", 403);
   return reply(await churchSettings(env, actor.igreja_id));
  }
  if (action === "configuracao" && method === "PUT") return saveSettings(env, actor, req);
 }
 if (area === "automacoes") {
  if (action === "diagnostico" && method === "GET") return diagnostics(env, actor);
  if (action === "reprocessar" && method === "POST") return reprocess(env, actor, req);
 }
 return fail("Operação indisponível.", 404);
}
