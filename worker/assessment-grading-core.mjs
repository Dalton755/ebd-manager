// Missão 06: regras puras de correção, notas e divulgação (sem acesso ao banco).
// Toda pontuação é calculada em centésimos inteiros para evitar erros de ponto flutuante.

export const GRADE_POLICIES = ["MAIOR", "ULTIMA", "MEDIA"];
export const RELEASE_MODES = ["AUTOMATICA", "MANUAL", "AGENDADA"];
export const ANNUL_POLICIES = ["PONTUACAO_INTEGRAL", "DESCONSIDERAR"];
export const ITEM_STATES = ["CORRETA", "INCORRETA", "PARCIAL", "EM_BRANCO", "PENDENTE", "ANULADA"];
// Tipos corrigidos automaticamente. Discursivas sempre vão para correção humana (sem inteligência artificial).
export const AUTO_TYPES = ["MULTIPLA_UMA", "MULTIPLA_VARIAS", "VERDADEIRO_FALSO", "LACUNAS"];
export const VISIBILITY_FLAGS = ["exibir_nota", "exibir_respostas_aluno", "exibir_respostas", "exibir_comentarios", "exibir_explicacoes", "exibir_referencias", "exibir_situacao"];

export const toCents = value => Math.round(Number(value) * 100);
export const fromCents = cents => cents === null || cents === undefined ? null : Math.round(cents) / 100;
const clamp = (value, max) => Math.min(max, Math.max(0, value));

// Normalização das lacunas: espaços sempre (início, fim e repetidos); maiúsculas e acentos conforme a questão.
export function normalizeText(value, {diferenciar_maiusculas = false, diferenciar_acentos = false} = {}) {
 let text = String(value ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
 if (!diferenciar_acentos) text = text.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC");
 if (!diferenciar_maiusculas) text = text.toLocaleLowerCase("pt-BR");
 return text;
}

export function isBlank(answer) {
 if (answer === null || answer === undefined) return true;
 if (typeof answer === "string") return !answer.trim();
 if (Array.isArray(answer)) return !answer.length || answer.every(v => typeof v !== "string" || !v.trim());
 return false;
}

const stateFor = (cents, max) => cents >= max ? "CORRETA" : cents <= 0 ? "INCORRETA" : "PARCIAL";

// Corrige uma questão do snapshot imutável. Retorna pontuação em centésimos e a situação do item.
// Discursiva respondida fica PENDENTE (pontuação nula) até a correção humana.
export function gradeQuestion(question, answer) {
 const max = toCents(question.pontuacao);
 if (isBlank(answer)) return {maximo_cent: max, pontuacao_cent: 0, situacao: "EM_BRANCO", fracao: 0};
 if (question.tipo === "DISCURSIVA") return {maximo_cent: max, pontuacao_cent: null, situacao: "PENDENTE", fracao: null};
 let fraction = 0;
 const alternatives = Array.isArray(question.alternativas) ? question.alternativas : [];
 const correct = new Set(alternatives.filter(a => Number(a.correta) === 1 || a.correta === true).map(a => a.id));
 if (question.tipo === "MULTIPLA_UMA" || question.tipo === "VERDADEIRO_FALSO") {
  fraction = typeof answer === "string" && correct.has(answer) ? 1 : 0;
 } else if (question.tipo === "MULTIPLA_VARIAS") {
  const chosen = new Set(Array.isArray(answer) ? answer : []);
  const hits = [...chosen].filter(id => correct.has(id)).length;
  const wrong = chosen.size - hits;
  const exact = hits === correct.size && wrong === 0 && correct.size > 0;
  // Proporcional: cada alternativa correta marcada vale 1/total de corretas; cada incorreta marcada desconta o mesmo valor.
  fraction = question.correcao_modo === "PROPORCIONAL" && correct.size ? Math.max(0, (hits - wrong) / correct.size) : exact ? 1 : 0;
 } else if (question.tipo === "LACUNAS") {
  const config = question.lacunas ?? {};
  const accepted = Array.isArray(config.respostas) ? config.respostas : [];
  const given = Array.isArray(answer) ? answer : [];
  const total = accepted.length;
  const matches = accepted.filter((options, i) => {
   const value = normalizeText(given[i], config);
   return !!value && (Array.isArray(options) ? options : [options]).some(option => normalizeText(option, config) === value);
  }).length;
  // A forma de correção configurada na questão decide: INTEGRAL (todas as lacunas) ou PROPORCIONAL (por lacuna).
  fraction = !total ? 0 : question.correcao_modo === "PROPORCIONAL" ? matches / total : matches === total ? 1 : 0;
 } else {
  return {maximo_cent: max, pontuacao_cent: null, situacao: "PENDENTE", fracao: null};
 }
 const cents = clamp(Math.round(max * fraction), max);
 return {maximo_cent: max, pontuacao_cent: cents, situacao: stateFor(cents, max), fracao: fraction};
}

// Correção manual (ou revisão): valida a pontuação atribuída dentro de [0, máximo], com até duas casas.
export function manualScore(value, maxCents) {
 if (typeof value !== "number" || !Number.isFinite(value)) return {error: "Informe a pontuação atribuída."};
 const cents = toCents(value);
 if (Math.abs(cents / 100 - value) > 1e-9) return {error: "Use no máximo duas casas decimais."};
 if (cents < 0) return {error: "A pontuação não pode ser negativa."};
 if (cents > maxCents) return {error: "A pontuação não pode superar o valor da questão (" + fromCents(maxCents).toLocaleString("pt-BR") + ")."};
 return {cents, situacao: stateFor(cents, maxCents)};
}

// Aplica uma anulação ao item: pontuação integral para todos os participantes, ou questão desconsiderada.
export function annulItem(item, politica) {
 if (politica === "PONTUACAO_INTEGRAL") return {...item, pontuacao_cent: item.maximo_cent, situacao: "ANULADA", considerada: 1};
 return {...item, pontuacao_cent: 0, situacao: "ANULADA", considerada: 0};
}

// Totais da tentativa. A nota é proporcional à pontuação máxima da avaliação (escala) sobre as questões consideradas.
export function summarize(items, {escala, nota_minima}) {
 const counted = items.filter(i => Number(i.considerada ?? 1) === 1);
 const count = state => items.filter(i => i.situacao === state).length;
 const max = counted.reduce((s, i) => s + i.maximo_cent, 0);
 const obtained = counted.reduce((s, i) => s + (i.pontuacao_cent ?? 0), 0);
 const pending = count("PENDENTE");
 const scale = toCents(escala);
 const nota = max > 0 ? Math.round(obtained * scale / max) : null;
 const percent = max > 0 ? Math.round(obtained * 10000 / max) : null;
 return {
  pontuacao_maxima_cent: max, pontuacao_cent: obtained, nota_cent: nota, percentual_cent: percent,
  acertos: count("CORRETA"), erros: count("INCORRETA"), nao_respondidas: count("EM_BRANCO"), parciais: count("PARCIAL"),
  pendentes: pending, anuladas: count("ANULADA"),
  completa: pending === 0,
  // Enquanto houver discursiva pendente a nota é provisória e a aprovação não é definida.
  aprovado: pending === 0 && nota !== null ? (nota >= toCents(nota_minima ?? 0) ? 1 : 0) : null
 };
}

// Política de nota entre várias tentativas. Cada tentativa: {id, numero, nota_cent, percentual_cent, pontuacao_cent, pontuacao_maxima_cent, completa}.
export function applyPolicy(attempts, politica = "MAIOR", nota_minima = 0) {
 const done = attempts.filter(a => a.nota_cent !== null && a.nota_cent !== undefined).sort((a, b) => a.numero - b.numero);
 if (!done.length) return null;
 const last = done[done.length - 1];
 let chosen, relevant;
 if (politica === "ULTIMA") { chosen = last; relevant = [last]; }
 else if (politica === "MEDIA") {
  relevant = done;
  const avg = key => Math.round(done.reduce((s, a) => s + a[key], 0) / done.length);
  chosen = {...last, nota_cent: avg("nota_cent"), percentual_cent: avg("percentual_cent"), pontuacao_cent: avg("pontuacao_cent"), pontuacao_maxima_cent: avg("pontuacao_maxima_cent")};
 } else {
  relevant = done;
  chosen = done.reduce((best, a) => a.nota_cent > best.nota_cent ? a : best, done[0]); // empate: a primeira tentativa
 }
 const completa = relevant.every(a => a.completa);
 return {
  tentativa_id: chosen.id, nota_cent: chosen.nota_cent, percentual_cent: chosen.percentual_cent,
  pontuacao_cent: chosen.pontuacao_cent, pontuacao_maxima_cent: chosen.pontuacao_maxima_cent,
  status: completa ? "FINAL" : "PARCIAL", tentativas: done.length,
  aprovado: completa ? (chosen.nota_cent >= toCents(nota_minima ?? 0) ? 1 : 0) : null
 };
}

// Modo efetivo de divulgação. Avaliações anteriores à Missão 06 herdam a "forma de exibição" já configurada.
export function releaseMode(row) {
 if (RELEASE_MODES.includes(row.divulgacao_modo)) return row.divulgacao_modo;
 if (row.exibicao_resultado === "IMEDIATA") return "AUTOMATICA";
 if (row.exibicao_resultado === "MANUAL") return "MANUAL";
 return "AGENDADA"; // APOS_ENCERRAMENTO: divulga no encerramento
}

// Missão 08: sem data própria, a divulgação "após o encerramento" usa o encerramento efetivo
// (encerrada_em, quando a avaliação foi encerrada manualmente antes do prazo previsto).
export function effectiveClose(row) {
 if (row.encerrada_em && (!row.encerra_em || row.encerrada_em < row.encerra_em)) return row.encerrada_em;
 return row.encerra_em ?? null;
}
export function releaseAt(row) {
 return row.divulgacao_em ?? effectiveClose(row);
}

const closed = (row, now) => row.status === "ARQUIVADA" || (row.status === "ENCERRADA" && !row.cancelada_em) || (row.status === "LIBERADA" && !!row.encerra_em && row.encerra_em <= now);

// A divulgação da avaliação foi alcançada? (o resultado individual ainda precisa estar com correção completa)
export function releaseReached(row, now) {
 if (row.cancelada_em) return false;
 const mode = releaseMode(row);
 if (mode === "AUTOMATICA") return true;
 if (mode === "MANUAL") return !!row.resultado_publicado_em;
 const at = releaseAt(row);
 return at ? at <= now : closed(row, now);
}

// O que o aluno pode ver. Gabarito e explicações só depois do encerramento, para não favorecer quem ainda fará a prova.
export function studentVisibility(row, result, now) {
 const released = !!result && result.status === "FINAL" && releaseReached(row, now);
 const on = key => Number(row[key] ?? 0) === 1;
 const isClosed = closed(row, now);
 return {
  divulgado: released,
  nota: released && on("exibir_nota"),
  situacao: released && on("exibir_situacao"),
  respostas_aluno: released && on("exibir_respostas_aluno"),
  gabarito: released && on("exibir_respostas") && isClosed,
  feedback: released && on("exibir_comentarios"),
  explicacoes: released && on("exibir_explicacoes") && isClosed,
  referencias: released && on("exibir_referencias")
 };
}

// SQL equivalente a releaseReached (para indicadores e marcação de publicação), sobre a tabela com alias a.
// Missão 08: "após o encerramento" usa a data efetiva. Encerrada manualmente antes do prazo, vale encerrada_em.
// Resultados com correções pendentes continuam protegidos: só resultados FINAL recebem publicado_em (syncGrading).
const EFFECTIVE_CLOSE = "(CASE WHEN a.encerrada_em IS NOT NULL AND (a.encerra_em IS NULL OR a.encerrada_em<a.encerra_em) THEN a.encerrada_em ELSE a.encerra_em END)";
export const RELEASE_REACHED_SQL = (now = "?") => "(a.cancelada_em IS NULL AND (" +
 "COALESCE(a.divulgacao_modo,CASE a.exibicao_resultado WHEN 'IMEDIATA' THEN 'AUTOMATICA' WHEN 'MANUAL' THEN 'MANUAL' ELSE 'AGENDADA' END)='AUTOMATICA'" +
 " OR (COALESCE(a.divulgacao_modo,CASE a.exibicao_resultado WHEN 'IMEDIATA' THEN 'AUTOMATICA' WHEN 'MANUAL' THEN 'MANUAL' ELSE 'AGENDADA' END)='MANUAL' AND a.resultado_publicado_em IS NOT NULL)" +
 " OR (COALESCE(a.divulgacao_modo,CASE a.exibicao_resultado WHEN 'IMEDIATA' THEN 'AUTOMATICA' WHEN 'MANUAL' THEN 'MANUAL' ELSE 'AGENDADA' END)='AGENDADA' AND (CASE WHEN COALESCE(a.divulgacao_em," + EFFECTIVE_CLOSE + ") IS NOT NULL THEN COALESCE(a.divulgacao_em," + EFFECTIVE_CLOSE + ")<=" + now +
 " ELSE (a.status='ARQUIVADA' OR a.status='ENCERRADA') END))))";

// Simulação de anulação: compara nota e aprovação antes/depois para cada tentativa finalizada.
export function simulateAnnulment(attemptItems, questionId, politica, settings) {
 return attemptItems.map(({tentativa, items}) => {
  const before = summarize(items, settings);
  const after = summarize(items.map(i => i.questao_id === questionId ? annulItem(i, politica) : i), settings);
  return {tentativa, antes: before, depois: after};
 });
}

export function validateReleaseSettings(body, current) {
 const errors = [];
 const data = {};
 const mode = body.divulgacao_modo ?? releaseMode(current);
 if (!RELEASE_MODES.includes(mode)) errors.push("Modo de divulgação inválido.");
 data.divulgacao_modo = mode;
 let at = Object.hasOwn(body, "divulgacao_em") ? body.divulgacao_em : current.divulgacao_em ?? null;
 if (at !== null) {
  const d = typeof at === "string" && at.length <= 40 ? new Date(at) : null;
  if (!d || !Number.isFinite(d.getTime())) errors.push("Data de divulgação inválida.");
  else at = d.toISOString();
 }
 if (mode === "AGENDADA" && !at && !current.encerra_em) errors.push("Informe a data e o horário da divulgação agendada.");
 data.divulgacao_em = mode === "AGENDADA" ? at : null;
 for (const key of VISIBILITY_FLAGS) {
  const value = Object.hasOwn(body, key) ? body[key] : Number(current[key] ?? 0) === 1;
  if (typeof value !== "boolean") errors.push("Valor inválido em " + key + ".");
  data[key] = value ? 1 : 0;
 }
 return errors.length ? {errors} : {data};
}
