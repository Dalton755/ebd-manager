// Missão 08: regras puras das notificações de avaliações (sem acesso ao banco).
// Tipos, categorias, textos, horário local da igreja, horário de silêncio, lembretes e retentativas.

export const DEFAULT_TIME_ZONE = "America/Sao_Paulo";

// Tipo → categoria exibida na central e preferência que o controla.
export const NOTIFICATION_TYPES = {
 AV_NOVA: {categoria: "AVALIACOES", preferencia: "avaliacoes"},
 AV_LEMBRETE: {categoria: "LEMBRETES", preferencia: "lembretes"},
 AV_EM_ANDAMENTO: {categoria: "LEMBRETES", preferencia: "lembretes"},
 AV_RESULTADO: {categoria: "RESULTADOS", preferencia: "resultados"},
 AV_ALTERACAO: {categoria: "ALTERACOES", preferencia: "avaliacoes"},
 AV_PROF_ENTREGAS: {categoria: "CORRECOES", preferencia: "entregas"},
 AV_PROF_CORRECOES: {categoria: "RESUMOS", preferencia: "resumo_diario", tambem: "correcoes"},
 AV_PROF_ENCERRAMENTO: {categoria: "AVALIACOES", preferencia: "avaliacoes"},
 AV_PROF_ENCERRADA_PENDENTE: {categoria: "CORRECOES", preferencia: "correcoes"},
 AV_PROF_AGUARDANDO_DIVULGACAO: {categoria: "CORRECOES", preferencia: "correcoes"},
 AV_RESUMO_DIARIO: {categoria: "RESUMOS", preferencia: "resumo_diario"},
 AV_RESUMO_SEMANAL: {categoria: "RESUMOS", preferencia: "resumo_semanal"},
 AV_TESTE: {categoria: "TESTE", preferencia: null}
};

// Categorias da central (inclui as notificações já existentes de aulas, check-in e comunicados).
export const INBOX_CATEGORIES = ["AVALIACOES", "LEMBRETES", "RESULTADOS", "ALTERACOES", "CORRECOES", "RESUMOS", "AULAS", "COMUNICADOS", "OUTROS"];
const LEGACY_CATEGORY = {
 AULAS: ["NOVA_AULA", "NOVA_AULA_PROFESSOR", "NOVA_AULA_SEM_PROFESSOR", "LEMBRETE_AULA_24H", "INICIO_AULA", "AULA_REAGENDADA", "AULA_REAGENDADA_PROFESSOR", "AULA_CANCELADA", "AULA_CANCELADA_PROFESSOR", "AULA_REMOVIDA_CLASSE", "AULA_REMOVIDA_PROFESSOR", "CHECKIN_ABERTO", "LEMBRETE_PROFESSOR", "CHAMADA_PENDENTE", "SEM_PROFESSOR"],
 COMUNICADOS: ["CAMPANHA"]
};

// CASE SQL que deriva a categoria de uma notificação da caixa pelo tipo (alias n = notificacoes).
export function categorySql(column = "n.tipo") {
 const whens = [];
 for (const [tipo, def] of Object.entries(NOTIFICATION_TYPES)) whens.push("WHEN '" + tipo + "' THEN '" + def.categoria + "'");
 for (const [cat, tipos] of Object.entries(LEGACY_CATEGORY)) for (const t of tipos) whens.push("WHEN '" + t + "' THEN '" + cat + "'");
 return "(CASE " + column + " " + whens.join(" ") + " ELSE 'OUTROS' END)";
}
export const typesOfCategory = categoria => [
 ...Object.entries(NOTIFICATION_TYPES).filter(([, d]) => d.categoria === categoria).map(([t]) => t),
 ...(LEGACY_CATEGORY[categoria] ?? [])
];

// Preferências padrão quando a pessoa ainda não salvou nenhuma.
// Resumo diário: ligado para professores (correções pendentes); para gestores, o padrão é o resumo semanal.
export function defaultPreferences(perfil) {
 return {
  avaliacoes: 1, lembretes: 1, resultados: 1, correcoes: 1, entregas: 1,
  resumo_diario: perfil === "PROFESSOR" ? 1 : 0, resumo_semanal: ["ADMIN", "SUPERINTENDENTE"].includes(perfil) ? 1 : 0,
  horario_preferencial: "07:00", silencio_inicio: null, silencio_fim: null, push: 1, interna: 1, push_recusado_em: null
 };
}
export const PREFERENCE_FLAGS = ["avaliacoes", "lembretes", "resultados", "correcoes", "entregas", "resumo_diario", "resumo_semanal", "push", "interna"];

export const isHm = v => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

export function validatePreferences(body, current) {
 const out = {...current};
 for (const k of PREFERENCE_FLAGS) {
  if (body[k] === undefined) continue;
  if (typeof body[k] !== "boolean" && body[k] !== 0 && body[k] !== 1) return {error: "Preferência inválida: " + k + "."};
  out[k] = body[k] ? 1 : 0;
 }
 if (body.horario_preferencial !== undefined) {
  if (!isHm(body.horario_preferencial)) return {error: "Horário preferencial inválido (use HH:MM)."};
  out.horario_preferencial = body.horario_preferencial;
 }
 for (const k of ["silencio_inicio", "silencio_fim"]) {
  if (body[k] === undefined) continue;
  if (body[k] !== null && body[k] !== "" && !isHm(body[k])) return {error: "Horário de silêncio inválido (use HH:MM)."};
  out[k] = body[k] || null;
 }
 if (Boolean(out.silencio_inicio) !== Boolean(out.silencio_fim)) return {error: "Informe o início e o fim do horário de silêncio."};
 if (out.silencio_inicio && out.silencio_inicio === out.silencio_fim) return {error: "O início e o fim do horário de silêncio devem ser diferentes."};
 if (body.push_recusado !== undefined) out.push_recusado_em = body.push_recusado ? (current.push_recusado_em ?? new Date().toISOString()) : null;
 return {data: out};
}

// ---------- Horário local da igreja ----------

export function validTimeZone(zone) {
 try { new Intl.DateTimeFormat("en-US", {timeZone: zone}); return true; } catch { return false; }
}

export function localParts(iso, zone = DEFAULT_TIME_ZONE) {
 const f = new Intl.DateTimeFormat("en-CA", {timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short"});
 const p = Object.fromEntries(f.formatToParts(new Date(iso)).map(x => [x.type, x.value]));
 const weekdays = {Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6};
 return {date: p.year + "-" + p.month + "-" + p.day, hm: p.hour + ":" + p.minute, weekday: weekdays[p.weekday] ?? 0};
}

function offsetMinutes(ms, zone) {
 const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23"}).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
 const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
 return Math.round((asUtc - ms) / 60000);
}

// Data e hora locais (YYYY-MM-DD + HH:MM no fuso da igreja) → instante ISO em UTC.
export function zonedToUtc(date, hm, zone = DEFAULT_TIME_ZONE) {
 const [y, m, d] = date.split("-").map(Number), [h, mi] = hm.split(":").map(Number);
 const guess = Date.UTC(y, m - 1, d, h, mi);
 let ms = guess - offsetMinutes(guess, zone) * 60000;
 ms = guess - offsetMinutes(ms, zone) * 60000;
 return new Date(ms).toISOString();
}

export const addDays = (date, n) => new Date(Date.parse(date + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);

// Horário de silêncio [início, fim) no fuso da igreja; aceita janelas que atravessam a meia-noite.
export function inQuietHours(iso, zone, start, end) {
 if (!start || !end || start === end) return false;
 const {hm} = localParts(iso, zone);
 return start < end ? hm >= start && hm < end : hm >= start || hm < end;
}
export function quietHoursEnd(iso, zone, start, end) {
 const {date, hm} = localParts(iso, zone);
 const day = start < end || hm < end ? date : addDays(date, 1);
 return zonedToUtc(day, end, zone);
}

// ---------- Lembretes ----------

// Antecedência, tolerância (atraso máximo aceito para ainda enviar) e configuração da igreja que liga cada lembrete.
export const REMINDERS = [
 {minutos: 1440, tolerancia: 360, chave: "lembrete_24h", rotulo: "24 horas"},
 {minutos: 120, tolerancia: 60, chave: "lembrete_2h", rotulo: "2 horas"},
 {minutos: 30, tolerancia: 15, chave: "lembrete_30min", rotulo: "30 minutos"}
];

// Um lembrete é devido quando o momento (encerramento − antecedência) já chegou, ainda está dentro da tolerância,
// o encerramento não passou e a avaliação já estava disponível naquele momento (sem lembretes retroativos em massa
// para avaliações criadas com prazo curto: nesses casos vale apenas o aviso de nova avaliação).
export function reminderDue({liberada_em, encerra_em}, reminder, nowIso) {
 if (!encerra_em) return false;
 const end = Date.parse(encerra_em), now = Date.parse(nowIso), at = end - reminder.minutos * 60000;
 const released = Date.parse(liberada_em ?? "");
 if (!Number.isFinite(released) || released > at) return false;
 return now >= at && now < end && now < at + reminder.tolerancia * 60000;
}

// ---------- Retentativas ----------

export const MAX_ATTEMPTS = 5;
export const STALE_MINUTES = 5;
// Intervalo progressivo: 1, 2, 4, 8, 16 minutos (teto de 60).
export const backoffMs = tentativas => Math.min(60, 2 ** Math.max(0, tentativas - 1)) * 60000;

// Situação HTTP do serviço Push → decisão.
export function classifyPushStatus(status) {
 if (status >= 200 && status < 300) return "ACEITO";
 if (status === 404 || status === 410) return "INVALIDA";
 if (status === 400 || status === 403 || status === 413) return "RECUSADO";
 return "TEMPORARIA"; // 0 (rede), 429, 5xx
}

// ---------- Textos ----------

const clip = (s, n) => Array.from(String(s ?? "")).slice(0, n).join("");

export const ALTERATION_LABELS = {PRAZO: "o prazo foi alterado", CANCELADA: "a avaliação foi cancelada", REVISAO: "seu resultado foi revisado", ANULACAO: "uma questão foi anulada e seu resultado foi atualizado"};

// Mensagens de alteração agrupadas: uma notificação por aluno e avaliação dentro da janela de agrupamento.
export function alterationMessage(titulo, kinds) {
 const list = ["CANCELADA", "PRAZO", "REVISAO", "ANULACAO"].filter(k => kinds?.[k]);
 if (list.includes("CANCELADA")) return {titulo: "Avaliação cancelada", mensagem: clip("A avaliação " + titulo + " foi cancelada. Confira os detalhes no aplicativo.", 600)};
 if (!list.length) return {titulo: "Avaliação atualizada", mensagem: clip("A avaliação " + titulo + " foi atualizada.", 600)};
 const text = list.map(k => ALTERATION_LABELS[k]);
 const joined = text.length > 1 ? text.slice(0, -1).join(", ") + " e " + text[text.length - 1] : text[0];
 return {titulo: list.length > 1 ? "Alterações em avaliação" : list[0] === "PRAZO" ? "Prazo alterado" : "Resultado atualizado", mensagem: clip("Na avaliação " + titulo + ", " + joined + ". Abra o aplicativo para conferir.", 600)};
}

export function digestMessage(kind, d) {
 const pct = v => v === null || v === undefined ? "sem dados" : String(v).replace(".", ",") + "%";
 const parts = [
  "Disponíveis: " + d.disponiveis, "Encerradas: " + d.encerradas, "Participação: " + pct(d.participacao),
  "Correções pendentes: " + d.correcoes_pendentes, "Aguardando divulgação: " + d.aguardando_divulgacao, "Classes em acompanhamento: " + d.classes_acompanhamento
 ];
 return {titulo: kind === "SEMANAL" ? "Resumo pedagógico da semana" : "Resumo pedagógico do dia", mensagem: clip(parts.join(" · ") + ".", 600)};
}

// Somente caminhos internos conhecidos podem ser abertos a partir de uma notificação.
export function safeUrl(url) {
 if (typeof url !== "string" || !url.startsWith("/") || url.startsWith("//") || url.length > 300) return "/notificacoes";
 return /^\/(avaliacoes(\/[A-Za-z0-9_-]+){0,3}|notificacoes(\/preferencias)?|inicio)(\?[A-Za-z0-9=&_-]*)?$/.test(url) ? url : "/notificacoes";
}

export const pushPayload = item => ({title: clip(item.titulo, 100), body: clip(item.mensagem, 300), url: safeUrl(item.url), id: item.id, tag: "ebd-av-" + (item.entidade_id ?? item.id).slice(0, 40)});

export const newId = () => crypto.randomUUID().replaceAll("-", "");
