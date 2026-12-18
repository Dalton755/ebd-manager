// Regras puras das questões (Missão 02): validação, pendências, distribuição de pontos
// e visões com e sem gabarito. Sem acesso ao banco; testável com node --test.

export const QUESTION_TYPES = ["MULTIPLA_UMA", "MULTIPLA_VARIAS", "VERDADEIRO_FALSO", "DISCURSIVA", "LACUNAS"];
export const DIFFICULTIES = ["FACIL", "MEDIO", "DIFICIL"];
export const GRADING_MODES = ["INTEGRAL", "PROPORCIONAL"];
export const DISTRIBUTION_MODES = ["AUTOMATICA", "MANUAL"];
export const MAX_ALTERNATIVES = 10;
export const MAX_QUESTIONS = 200;
export const TRUE_FALSE = ["Verdadeiro", "Falso"];
// Lacuna: três ou mais sublinhados seguidos no texto ("Jesus nasceu em ___.").
export const BLANK = /_{3,}/g;

const CHOICE_TYPES = ["MULTIPLA_UMA", "MULTIPLA_VARIAS", "VERDADEIRO_FALSO"];
const text = value => typeof value === "string" ? value.trim() : value;
const optionalText = (value, max, label, errors) => {
 if (value === undefined || value === null) return null;
 if (typeof value !== "string") { errors.push(label + " inválido."); return null; }
 const v = value.trim();
 if (v.length > max) errors.push(label + " deve ter até " + max + " caracteres.");
 return v || null;
};

export const toCents = value => Math.round(value * 100);
export const fromCents = cents => cents / 100;
export const countBlanks = statement => (String(statement || "").match(BLANK) || []).length;

// Normaliza a configuração de lacunas: respostas aceitas por lacuna (com variações) e sensibilidade.
function validateBlanks(value, errors) {
 if (!value || typeof value !== "object" || Array.isArray(value) || !Array.isArray(value.respostas)) {
  errors.push("Informe as respostas aceitas para cada lacuna.");
  return null;
 }
 if (value.respostas.length > 30) errors.push("Use no máximo 30 lacunas por questão.");
 const respostas = value.respostas.slice(0, 30).map((list, i) => {
  if (!Array.isArray(list)) { errors.push("Respostas da lacuna " + (i + 1) + " inválidas."); return []; }
  const clean = [...new Set(list.map(text).filter(v => typeof v === "string" && v.length))];
  if (list.length > 20 || clean.some(v => v.length > 200)) errors.push("Lacuna " + (i + 1) + ": até 20 respostas aceitas de até 200 caracteres.");
  return clean.slice(0, 20);
 });
 return {
  respostas,
  diferenciar_maiusculas: value.diferenciar_maiusculas === true,
  diferenciar_acentos: value.diferenciar_acentos === true
 };
}

function validateAlternatives(tipo, value, errors) {
 if (tipo === "VERDADEIRO_FALSO") {
  // As alternativas são sempre Verdadeiro e Falso; só a resposta correta vem do cliente.
  // Posição 0 = Verdadeiro, 1 = Falso; os textos enviados pelo cliente são ignorados.
  const marked = Array.isArray(value) ? value : [];
  const correct = TRUE_FALSE.map((_, i) => marked[i]?.correta === true);
  if (correct.filter(Boolean).length > 1) errors.push("Marque apenas uma resposta correta: Verdadeiro ou Falso.");
  return TRUE_FALSE.map((texto, i) => ({texto, correta: correct[i] ? 1 : 0}));
 }
 if (!Array.isArray(value)) { errors.push("Informe as alternativas."); return []; }
 if (value.length > MAX_ALTERNATIVES) errors.push("Use no máximo " + MAX_ALTERNATIVES + " alternativas.");
 const list = value.slice(0, MAX_ALTERNATIVES).map((a, i) => {
  const texto = text(a?.texto);
  if (typeof texto !== "string" || !texto.length || texto.length > 2000) errors.push("A alternativa " + String.fromCharCode(65 + i) + " precisa de um texto de até 2000 caracteres.");
  if (a?.correta !== undefined && typeof a.correta !== "boolean") errors.push("Valor inválido para alternativa correta.");
  return {texto: typeof texto === "string" ? texto : "", correta: a?.correta === true ? 1 : 0};
 });
 const seen = new Set();
 for (const a of list) {
  const key = a.texto.toLocaleLowerCase("pt-BR");
  if (a.texto && seen.has(key)) { errors.push("Há alternativas repetidas."); break; }
  seen.add(key);
 }
 if (tipo === "MULTIPLA_UMA" && list.filter(a => a.correta).length > 1) errors.push("Na múltipla escolha, marque apenas uma resposta correta.");
 return list;
}

// Valida e normaliza uma questão. Erros estruturais impedem o salvamento;
// configurações incompletas (ex.: sem resposta correta) são salvas e aparecem como pendências.
export function validateQuestion(body) {
 const errors = [];
 if (!body || typeof body !== "object" || Array.isArray(body)) return {errors: ["Dados inválidos."]};
 const tipo = body.tipo;
 if (!QUESTION_TYPES.includes(tipo)) return {errors: ["Tipo de questão inválido."]};
 const enunciado = text(body.enunciado);
 if (typeof enunciado !== "string" || !enunciado.length || enunciado.length > 10000) errors.push("Informe o enunciado (até 10.000 caracteres).");
 let pontuacao = body.pontuacao ?? 1;
 if (typeof pontuacao !== "number" || !Number.isFinite(pontuacao) || pontuacao < 0 || pontuacao > 1000) errors.push("A pontuação deve estar entre 0 e 1000.");
 else pontuacao = fromCents(toCents(pontuacao));
 const dificuldade = body.dificuldade ?? null;
 if (dificuldade !== null && !DIFFICULTIES.includes(dificuldade)) errors.push("Nível de dificuldade inválido.");
 const correcao_modo = body.correcao_modo ?? "INTEGRAL";
 if (!GRADING_MODES.includes(correcao_modo)) errors.push("Forma de correção inválida.");
 if (body.obrigatoria !== undefined && typeof body.obrigatoria !== "boolean") errors.push("Valor inválido para obrigatoriedade.");
 const data = {
  tipo,
  enunciado: typeof enunciado === "string" ? enunciado : "",
  pontuacao,
  referencia_biblica: optionalText(body.referencia_biblica, 200, "Referência bíblica", errors),
  explicacao: optionalText(body.explicacao, 10000, "Explicação", errors),
  categoria: optionalText(body.categoria, 80, "Categoria", errors),
  dificuldade,
  obrigatoria: body.obrigatoria === false ? 0 : 1,
  correcao_modo: tipo === "MULTIPLA_VARIAS" ? correcao_modo : "INTEGRAL",
  resposta_esperada: null,
  criterios_correcao: null,
  lacunas: null,
  alternativas: []
 };
 if (CHOICE_TYPES.includes(tipo)) data.alternativas = validateAlternatives(tipo, body.alternativas, errors);
 if (tipo === "DISCURSIVA") {
  data.resposta_esperada = optionalText(body.resposta_esperada, 10000, "Resposta esperada", errors);
  data.criterios_correcao = optionalText(body.criterios_correcao, 5000, "Critérios de correção", errors);
 }
 if (tipo === "LACUNAS") data.lacunas = validateBlanks(body.lacunas, errors);
 return errors.length ? {errors} : {data};
}

// Pendências que não impedem salvar o rascunho, mas impedirão a futura liberação.
export function questionIssues(q) {
 const issues = [];
 const alternatives = q.alternativas ?? [];
 const correct = alternatives.filter(a => a.correta === true || a.correta === 1).length;
 if (!(q.pontuacao > 0)) issues.push("Pontuação zerada.");
 if (q.tipo === "MULTIPLA_UMA" || q.tipo === "MULTIPLA_VARIAS") {
  if (alternatives.length < 2) issues.push("Cadastre pelo menos duas alternativas.");
  if (correct === 0) issues.push("Marque a resposta correta.");
  if (q.tipo === "MULTIPLA_UMA" && correct > 1) issues.push("Marque apenas uma resposta correta.");
  if (q.tipo === "MULTIPLA_VARIAS" && correct === alternatives.length && alternatives.length > 0) issues.push("Nem todas as alternativas podem estar corretas.");
 }
 if (q.tipo === "VERDADEIRO_FALSO" && correct !== 1) issues.push("Indique se a afirmação é verdadeira ou falsa.");
 if (q.tipo === "LACUNAS") {
  const blanks = countBlanks(q.enunciado);
  const answers = q.lacunas?.respostas ?? [];
  if (!blanks) issues.push("Insira ao menos uma lacuna (___) no texto.");
  else if (blanks !== answers.length) issues.push("O texto tem " + blanks + " lacuna(s) e " + answers.length + " grupo(s) de respostas.");
  if (answers.some(list => !list.length)) issues.push("Informe ao menos uma resposta aceita para cada lacuna.");
 }
 return issues;
}

// Divide a pontuação máxima igualmente, em centavos; a sobra do arredondamento vai para as primeiras questões.
// Ex.: 10 pontos em 3 questões → 3,34 + 3,33 + 3,33 (soma exata 10).
export function distributePoints(total, count) {
 if (!count) return [];
 const cents = toCents(total), base = Math.floor(cents / count), rest = cents - base * count;
 return Array.from({length: count}, (_, i) => fromCents(base + (i < rest ? 1 : 0)));
}

export function assessmentSummary(maxScore, questions) {
 const distributed = fromCents(questions.reduce((sum, q) => sum + toCents(q.pontuacao), 0));
 const remaining = fromCents(toCents(maxScore) - toCents(distributed));
 const pendencias = [];
 if (!questions.length) pendencias.push("Adicione pelo menos uma questão.");
 if (remaining > 0) pendencias.push("Ainda faltam " + remaining.toLocaleString("pt-BR") + " ponto(s) para distribuir.");
 if (remaining < 0) pendencias.push("A soma das questões ultrapassa a pontuação máxima em " + (-remaining).toLocaleString("pt-BR") + " ponto(s).");
 const incompletas = questions.filter(q => questionIssues(q).length).length;
 if (incompletas) pendencias.push(incompletas + " questão(ões) com configuração incompleta.");
 return {total_questoes: questions.length, pontuacao_maxima: maxScore, pontuacao_distribuida: distributed, pontuacao_restante: remaining, completa: pendencias.length === 0, pendencias};
}

// Visão do gestor: tudo, inclusive gabarito.
export function questionManagerView(row, alternatives = []) {
 const q = {
  id: row.id,
  avaliacao_id: row.avaliacao_id ?? null,
  origem_questao_id: row.origem_questao_id ?? null,
  tipo: row.tipo,
  enunciado: row.enunciado,
  pontuacao: Number(row.pontuacao),
  referencia_biblica: row.referencia_biblica ?? null,
  explicacao: row.explicacao ?? null,
  categoria: row.categoria ?? null,
  dificuldade: row.dificuldade ?? null,
  obrigatoria: Number(row.obrigatoria) === 1,
  correcao_modo: row.correcao_modo ?? "INTEGRAL",
  resposta_esperada: row.resposta_esperada ?? null,
  criterios_correcao: row.criterios_correcao ?? null,
  lacunas: row.lacunas_json ? JSON.parse(row.lacunas_json) : null,
  ordem: Number(row.ordem),
  versao: Number(row.versao),
  trimestre_id: row.trimestre_id ?? null,
  arquivada: !!row.arquivada_em,
  criado_por: row.criado_por,
  criador_nome: row.criador_nome ?? null,
  created_at: row.created_at,
  updated_at: row.updated_at,
  alternativas: alternatives.map(a => ({id: a.id, texto: a.texto, correta: Number(a.correta) === 1, ordem: Number(a.ordem)}))
 };
 q.pendencias = questionIssues(q);
 return q;
}

// Visão do aluno (e da pré-visualização sem gabarito): nunca inclui respostas corretas,
// resposta esperada, critérios, respostas das lacunas nem explicação.
export function questionStudentView(q) {
 return {
  id: q.id,
  tipo: q.tipo,
  enunciado: q.enunciado,
  pontuacao: q.pontuacao,
  obrigatoria: q.obrigatoria,
  referencia_biblica: q.referencia_biblica,
  lacunas: q.tipo === "LACUNAS" ? countBlanks(q.enunciado) : undefined,
  alternativas: q.alternativas.map(a => ({id: a.id, texto: a.texto}))
 };
}
