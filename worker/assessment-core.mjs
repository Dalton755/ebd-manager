// Regras puras do módulo de Avaliações (sem acesso ao banco), testáveis com node --test.

export const MANAGER_ROLES = ["ADMIN", "SUPERINTENDENTE", "PROFESSOR"];
export const CHURCH_WIDE_ROLES = ["ADMIN", "SUPERINTENDENTE"];
export const STATUSES = ["RASCUNHO", "AGENDADA", "LIBERADA", "ENCERRADA", "ARQUIVADA"];
// Missão 04: depois de publicada (agendada ou disponível), a avaliação fica congelada. Para alterar uma
// agendada, cancela-se o agendamento (ela volta a rascunho); disponíveis só aceitam reagendar o encerramento.
export const EDITABLE_STATUSES = ["RASCUNHO"];
// Agendadas aparecem ao aluno como "Próximas" (sem questões); canceladas nunca aparecem.
export const STUDENT_VISIBLE_STATUSES = ["AGENDADA", "LIBERADA", "ENCERRADA"];
const AUDIENCE_MODES = ["TODAS", "CLASSES", "ALUNOS"];
const BOOL_FIELDS = ["embaralhar_questoes", "embaralhar_alternativas", "permite_biblia", "permite_voltar", "permite_revisar", "exigir_todas", "exibir_nota", "exibir_respostas", "exibir_comentarios", "exibir_ranking", "exibir_respostas_aluno", "exibir_explicacoes", "exibir_referencias", "exibir_situacao"];
const GRADE_POLICIES = ["MAIOR", "ULTIMA", "MEDIA"];
const RESULT_MODES = ["IMEDIATA", "APOS_ENCERRAMENTO", "MANUAL"];
const RELEASE_MODES = ["MANUAL", "AGENDADA"];
// Aceita UUIDs e os identificadores textuais usados pelo seed ADVE-HML
// (ex.: "classe-hml-jovens"). Espaços, aspas e pontuação continuam rejeitados.
const ID = /^[A-Za-z0-9_-]{1,64}$/;

export const isId = value => typeof value === "string" && ID.test(value);

// Itens do menu de Avaliações. "missao" indica em qual etapa o recurso é entregue.
export const MENU = [
 {chave: "nova", titulo: "Nova avaliação", missao: 1, perfis: MANAGER_ROLES},
 {chave: "importar", titulo: "Importar documento", missao: 3, perfis: MANAGER_ROLES},
 {chave: "banco", titulo: "Banco de questões", missao: 2, perfis: MANAGER_ROLES},
 {chave: "disponiveis", titulo: "Avaliações disponíveis", missao: 1, perfis: [...MANAGER_ROLES, "ALUNO"]},
 {chave: "calendario", titulo: "Calendário de avaliações", missao: 4, perfis: [...MANAGER_ROLES, "ALUNO"]},
 // Acompanhamento de tentativas em andamento depende do ambiente de resolução (Missão 05).
 {chave: "andamento", titulo: "Avaliações em andamento", missao: 5, perfis: [...MANAGER_ROLES, "ALUNO"]},
 {chave: "correcoes", titulo: "Correções pendentes", missao: 6, perfis: MANAGER_ROLES},
 {chave: "resultados", titulo: "Resultados", missao: 6, perfis: [...MANAGER_ROLES, "ALUNO"]},
 {chave: "analises", titulo: "Inteligência pedagógica", missao: 7, perfis: MANAGER_ROLES},
 {chave: "ranking", titulo: "Ranking", missao: 7, perfis: [...MANAGER_ROLES, "ALUNO"]},
 {chave: "notificacoes", titulo: "Notificações", missao: 8, perfis: [...MANAGER_ROLES, "ALUNO"]},
 {chave: "automacoes", titulo: "Automações e diagnóstico", missao: 8, perfis: CHURCH_WIDE_ROLES},
 {chave: "historico", titulo: "Histórico", missao: 1, perfis: [...MANAGER_ROLES, "ALUNO"]}
];

export function capabilities(perfil) {
 const manager = MANAGER_ROLES.includes(perfil);
 const student = perfil === "ALUNO";
 return {
  acesso: manager || student,
  gerenciar: manager,
  escopo_igreja: CHURCH_WIDE_ROLES.includes(perfil),
  criar: manager,
  importar: manager,
  banco_questoes: manager,
  liberar: manager,
  corrigir: manager,
  resultados: manager,
  ranking: manager,
  exportar: CHURCH_WIDE_ROLES.includes(perfil),
  responder: student,
  historico_pessoal: student
 };
}

export const menuFor = perfil => MENU.filter(item => item.perfis.includes(perfil)).map(({perfis, ...item}) => item);

// Professor só altera o que criou e quando todas as classes estão sob sua responsabilidade.
export function canEdit(actor, assessment, classIds, scope) {
 if (!MANAGER_ROLES.includes(actor.perfil)) return false;
 if (CHURCH_WIDE_ROLES.includes(actor.perfil)) return true;
 return assessment.criado_por === actor.id && classIds.every(id => scope.has(id));
}

const bool = (value, fallback) => typeof value === "boolean" ? (value ? 1 : 0) : fallback;
const text = value => typeof value === "string" ? value.trim() : value;
const isoUtc = value => {
 if (value === null) return null;
 if (typeof value !== "string" || value.length > 40) return undefined;
 const date = new Date(value);
 return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
};

export const DEFAULTS = {
 descricao: "", instrucoes: "", congregacao_id: null, trimestre_id: null, aula_id: null,
 modo_liberacao: "MANUAL", libera_em: null, encerra_em: null, duracao_minutos: 30,
 tentativas_max: 1, pontuacao_maxima: 10, nota_minima: 6, embaralhar_questoes: 0,
 embaralhar_alternativas: 0, exibicao_resultado: "APOS_ENCERRAMENTO", permite_biblia: 1,
 publico_modo: "CLASSES", permite_voltar: 1, permite_revisar: 1, exigir_todas: 0,
 exibir_nota: 1, exibir_respostas: 0, exibir_comentarios: 1, exibir_ranking: 0,
 // Missão 06: política de nota entre tentativas e controles de exibição do resultado.
 politica_nota: "MAIOR", exibir_respostas_aluno: 1, exibir_explicacoes: 0, exibir_referencias: 1, exibir_situacao: 1
};

export const SETTINGS_FIELDS = ["titulo", ...Object.keys(DEFAULTS)];

// Valida e normaliza as configurações. Com `current`, campos ausentes mantêm o valor atual.
export function validateSettings(body, current = null) {
 const errors = [];
 if (!body || typeof body !== "object" || Array.isArray(body)) return {errors: ["Dados inválidos."]};
 const base = current ? Object.fromEntries(SETTINGS_FIELDS.map(k => [k, current[k]])) : {titulo: undefined, ...DEFAULTS};
 const pick = key => Object.hasOwn(body, key) ? body[key] : base[key];
 const data = {};

 data.titulo = text(pick("titulo"));
 if (typeof data.titulo !== "string" || data.titulo.length < 3 || data.titulo.length > 200) errors.push("Informe um título entre 3 e 200 caracteres.");
 for (const key of ["descricao", "instrucoes"]) {
  data[key] = text(pick(key) ?? "");
  if (typeof data[key] !== "string" || data[key].length > 5000) errors.push("O campo " + key + " deve ter até 5000 caracteres.");
 }
 for (const key of ["congregacao_id", "trimestre_id", "aula_id"]) {
  const value = pick(key) || null;
  if (value !== null && !isId(value)) errors.push("Identificador inválido em " + key + ".");
  data[key] = value;
 }
 data.modo_liberacao = pick("modo_liberacao");
 if (!RELEASE_MODES.includes(data.modo_liberacao)) errors.push("Modo de liberação inválido.");
 data.exibicao_resultado = pick("exibicao_resultado");
 if (!RESULT_MODES.includes(data.exibicao_resultado)) errors.push("Forma de exibição do resultado inválida.");
 for (const key of ["libera_em", "encerra_em"]) {
  const value = isoUtc(pick(key) ?? null);
  if (value === undefined) errors.push("Data e horário inválidos em " + key + ".");
  data[key] = value ?? null;
 }
 if (data.modo_liberacao === "AGENDADA" && !data.libera_em) errors.push("Informe a data e o horário de liberação agendada.");
 if (data.libera_em && data.encerra_em && data.encerra_em <= data.libera_em) errors.push("O encerramento deve ser posterior à liberação.");

 data.duracao_minutos = pick("duracao_minutos") ?? null;
 if (data.duracao_minutos !== null && (!Number.isInteger(data.duracao_minutos) || data.duracao_minutos < 1 || data.duracao_minutos > 600)) errors.push("A duração deve estar entre 1 e 600 minutos.");
 data.tentativas_max = pick("tentativas_max");
 if (!Number.isInteger(data.tentativas_max) || data.tentativas_max < 1 || data.tentativas_max > 10) errors.push("A quantidade de tentativas deve estar entre 1 e 10.");
 data.pontuacao_maxima = pick("pontuacao_maxima");
 if (typeof data.pontuacao_maxima !== "number" || !Number.isFinite(data.pontuacao_maxima) || data.pontuacao_maxima <= 0 || data.pontuacao_maxima > 1000) errors.push("A pontuação máxima deve estar entre 0,01 e 1000.");
 data.nota_minima = pick("nota_minima");
 if (typeof data.nota_minima !== "number" || !Number.isFinite(data.nota_minima) || data.nota_minima < 0) errors.push("A nota mínima deve ser zero ou maior.");
 else if (typeof data.pontuacao_maxima === "number" && data.nota_minima > data.pontuacao_maxima) errors.push("A nota mínima não pode superar a pontuação máxima.");
 data.politica_nota = pick("politica_nota") ?? "MAIOR";
 if (!GRADE_POLICIES.includes(data.politica_nota)) errors.push("Política de nota inválida.");
 data.publico_modo = pick("publico_modo");
 if (!AUDIENCE_MODES.includes(data.publico_modo)) errors.push("Forma de seleção do público inválida.");
 for (const key of BOOL_FIELDS) {
  const value = Object.hasOwn(body, key) ? bool(body[key], undefined) : base[key];
  if (value !== 0 && value !== 1) errors.push("Valor inválido em " + key + ".");
  data[key] = value;
 }
 return errors.length ? {errors} : {data};
}

export function validateClassIds(value, max = 50) {
 if (!Array.isArray(value) || value.length < 1 || value.length > max) return {errors: ["Selecione de 1 a " + max + " classes."]};
 const ids = [...new Set(value)];
 if (!ids.every(isId)) return {errors: ["Classe inválida."]};
 return {ids};
}

// Lista de pessoas (alunos incluídos ou excluídos). Vazia é permitida quando `min` = 0.
export function validatePersonIds(value, {min = 0, max = 500, label = "alunos"} = {}) {
 if (value === undefined || value === null) value = [];
 if (!Array.isArray(value) || value.length < min || value.length > max) return {errors: [min ? "Selecione de " + min + " a " + max + " " + label + "." : "Informe no máximo " + max + " " + label + "."]};
 const ids = [...new Set(value)];
 if (!ids.every(isId)) return {errors: ["Aluno inválido."]};
 return {ids};
}

export function changedFields(before, after) {
 return SETTINGS_FIELDS.filter(key => (before[key] ?? null) !== (after[key] ?? null));
}

const boolView = value => Number(value) === 1;

export function managerView(row, extra = {}) {
 const {chave_idempotencia, operacao_id, ...rest} = row;
 return {
  ...rest,
  ...Object.fromEntries(BOOL_FIELDS.map(k => [k, boolView(row[k])])),
  ...extra
 };
}

// O aluno nunca recebe gabarito, questões ou dados de outros alunos por este caminho.
export function studentView(row, extra = {}) {
 return {
  id: row.id,
  titulo: row.titulo,
  descricao: row.descricao,
  instrucoes: row.instrucoes,
  status: row.status,
  libera_em: row.libera_em,
  encerra_em: row.encerra_em,
  duracao_minutos: row.duracao_minutos,
  tentativas_max: row.tentativas_max,
  pontuacao_maxima: row.pontuacao_maxima,
  nota_minima: row.nota_minima,
  permite_biblia: boolView(row.permite_biblia),
  permite_voltar: boolView(row.permite_voltar),
  permite_revisar: boolView(row.permite_revisar),
  exigir_todas: boolView(row.exigir_todas),
  professor: row.criador_nome ?? null,
  ...extra
 };
}
