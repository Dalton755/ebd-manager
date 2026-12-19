// Missão 04: regras puras do ciclo de vida das avaliações (sem acesso ao banco), testáveis com node --test.
//
// Situações exibidas: RASCUNHO, AGENDADA, DISPONIVEL, ENCERRADA, CANCELADA e ARQUIVADA.
// No banco, DISPONIVEL continua gravada como status 'LIBERADA' (compatibilidade com a Missão 01) e
// CANCELADA é status 'ENCERRADA' com cancelada_em preenchido (o CHECK de status da Missão 01 não prevê
// CANCELADA, e reconstruir a tabela exigiria apagar e recriar dados referenciados por outras tabelas).
//
// O horário do servidor decide a disponibilidade: `situacao(row, agora)` considera libera_em e encerra_em
// mesmo que a sincronização gravada ainda não tenha ocorrido.

export const SITUACOES = ["RASCUNHO", "AGENDADA", "DISPONIVEL", "ENCERRADA", "CANCELADA", "ARQUIVADA"];
export const DEFAULT_TIME_ZONE = "America/Sao_Paulo";
export const MAX_SCHEDULE_DAYS = 366;

const ms = iso => (iso ? Date.parse(iso) : NaN);

export function situacao(row, now = new Date().toISOString()) {
 if (row.status === "ARQUIVADA") return "ARQUIVADA";
 if (row.cancelada_em) return "CANCELADA";
 if (row.status === "RASCUNHO") return "RASCUNHO";
 if (row.status === "ENCERRADA") return "ENCERRADA";
 const closed = row.encerra_em && row.encerra_em <= now;
 if (row.status === "AGENDADA") {
  if (!row.libera_em || row.libera_em > now) return "AGENDADA";
  return closed ? "ENCERRADA" : "DISPONIVEL";
 }
 if (row.status === "LIBERADA") return closed ? "ENCERRADA" : "DISPONIVEL";
 return "RASCUNHO";
}

// Filtro SQL equivalente à situação gravada (após a sincronização feita no início de cada requisição).
export const SITUACAO_SQL = {
 RASCUNHO: "a.status='RASCUNHO'",
 AGENDADA: "a.status='AGENDADA'",
 DISPONIVEL: "a.status='LIBERADA'",
 ENCERRADA: "a.status='ENCERRADA' AND a.cancelada_em IS NULL",
 CANCELADA: "a.status='ENCERRADA' AND a.cancelada_em IS NOT NULL",
 ARQUIVADA: "a.status='ARQUIVADA'"
};

// Ações oferecidas por situação. A API valida cada uma novamente (estado, permissão e versão).
const ACTIONS = {
 RASCUNHO: ["editar", "publicar", "duplicar", "arquivar"],
 AGENDADA: ["reagendar", "liberar", "cancelar_agendamento", "cancelar", "duplicar"],
 DISPONIVEL: ["reagendar", "encerrar", "cancelar", "duplicar"],
 ENCERRADA: ["arquivar", "duplicar"],
 CANCELADA: ["arquivar", "duplicar"],
 ARQUIVADA: ["duplicar"]
};

export function acoes(sit, podeEditar) {
 return podeEditar ? [...(ACTIONS[sit] ?? []), "historico"] : ["historico"];
}

export function isValidTimeZone(tz) {
 if (typeof tz !== "string" || tz.length < 3 || tz.length > 64 || !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(tz)) return false;
 try { new Intl.DateTimeFormat("en-US", {timeZone: tz}); return true; } catch { return false; }
}

const addMinutes = (iso, minutes) => new Date(ms(iso) + minutes * 60000).toISOString();

// Datas efetivas da publicação: liberação imediata usa o horário do servidor.
export function scheduleFor(row, now) {
 const imediata = row.modo_liberacao !== "AGENDADA";
 return {modo: imediata ? "IMEDIATA" : "AGENDADA", libera_em: imediata ? now : row.libera_em, encerra_em: row.encerra_em ?? null};
}

// Valida datas de publicação ou reagendamento. Retorna mensagens (vazio = ok).
export function scheduleIssues({modo, libera_em, encerra_em, duracao_minutos}, now) {
 const issues = [];
 const start = ms(libera_em), end = encerra_em ? ms(encerra_em) : null, current = ms(now);
 if (!Number.isFinite(start)) return ["Informe uma data e um horário de liberação válidos."];
 if (encerra_em && !Number.isFinite(end)) return ["Informe uma data e um horário de encerramento válidos."];
 if (modo === "AGENDADA" && start <= current) issues.push("A liberação agendada precisa estar no futuro.");
 if (start - current > MAX_SCHEDULE_DAYS * 86400000) issues.push("A liberação pode ser agendada para no máximo um ano à frente.");
 if (end !== null) {
  if (end <= current) issues.push("O encerramento precisa estar no futuro.");
  else if (end <= start) issues.push("O encerramento deve ser posterior à liberação.");
  else if (duracao_minutos && end - start < duracao_minutos * 60000) issues.push("O período entre liberação e encerramento (" + Math.round((end - start) / 60000) + " min) é menor que a duração da avaliação (" + duracao_minutos + " min).");
 }
 return issues;
}

// Pendências que impedem a publicação, com orientação de correção e a seção onde corrigir.
export function publicationIssues({row, summary, questions, eligible, authorized, now}) {
 const out = [];
 const add = (codigo, secao, mensagem, orientacao) => out.push({codigo, secao, mensagem, orientacao});
 if (!authorized) add("sem_permissao", "permissao", "Você não possui permissão para publicar esta avaliação.", "Peça ao administrador, ao superintendente ou ao professor responsável por todas as classes selecionadas.");
 if (row.status !== "RASCUNHO" || row.cancelada_em) add("situacao", "situacao", "Somente rascunhos podem ser publicados.", "Use Duplicar para criar um novo rascunho a partir desta avaliação.");
 if (!questions.length) add("sem_questoes", "questoes", "A avaliação não tem questões.", "Adicione questões no editor, importe do banco ou importe um documento.");
 const semGabarito = questions.filter(q => q.tipo !== "DISCURSIVA" && q.pendencias.some(p => /correta|verdadeira|resposta aceita|lacuna/i.test(p)));
 if (semGabarito.length) add("sem_gabarito", "questoes", semGabarito.length + " questão(ões) objetiva(s) sem gabarito válido: " + semGabarito.slice(0, 5).map(q => "nº " + (questions.indexOf(q) + 1)).join(", ") + (semGabarito.length > 5 ? "..." : "") + ".", "Abra cada questão e marque a resposta correta (ou as respostas aceitas das lacunas).");
 const outras = questions.filter(q => !semGabarito.includes(q) && q.pendencias.length);
 if (outras.length) add("questao_incompleta", "questoes", outras.length + " questão(ões) com configuração incompleta: " + outras.slice(0, 5).map(q => "nº " + (questions.indexOf(q) + 1) + " (" + q.pendencias[0] + ")").join("; ") + ".", "Corrija as questões indicadas no editor.");
 if (questions.length && summary.pontuacao_restante !== 0) add("pontuacao", "regras", summary.pontuacao_restante > 0 ? "Ainda faltam " + summary.pontuacao_restante.toLocaleString("pt-BR") + " ponto(s) para atingir a pontuação máxima." : "A soma das questões ultrapassa a pontuação máxima em " + (-summary.pontuacao_restante).toLocaleString("pt-BR") + " ponto(s).", "Ajuste a pontuação das questões ou use a distribuição automática.");
 if (Number(row.nota_minima) > Number(row.pontuacao_maxima)) add("nota_minima", "regras", "A nota mínima é maior que a pontuação máxima.", "Reduza a nota mínima ou aumente a pontuação máxima.");
 if (!eligible) add("sem_participantes", "publico", "Nenhum aluno ativo está apto a realizar a avaliação.", "Selecione classes com alunos ativos, inclua alunos específicos ou revise as exclusões.");
 const schedule = scheduleFor(row, now);
 for (const msg of scheduleIssues({...schedule, duracao_minutos: row.duracao_minutos}, now)) add("datas", "disponibilidade", msg, "Ajuste as datas na seção Disponibilidade.");
 if (Number(row.permite_revisar) === 1 && Number(row.permite_voltar) === 0) add("config_revisao", "regras", "Revisar respostas antes de finalizar exige permitir retornar às questões anteriores.", "Ative “Permitir retornar às questões anteriores” ou desative a revisão.");
 if (Number(row.exibir_respostas) === 1 && row.exibicao_resultado === "IMEDIATA" && Number(row.tentativas_max) > 1) add("config_gabarito", "divulgacao", "Exibir as respostas corretas logo após a correção permitiria usar o gabarito nas tentativas seguintes.", "Use uma única tentativa, divulgue após o encerramento ou não exiba as respostas corretas.");
 if (Number(row.exibir_ranking) === 1 && row.exibicao_resultado === "IMEDIATA") add("config_ranking", "divulgacao", "A classificação no ranking só é definitiva após o encerramento.", "Divulgue após o encerramento ou mediante liberação do professor.");
 return out;
}

// Configuração congelada na publicação (regras, público e critérios relevantes para a realização e a correção).
export const SNAPSHOT_FIELDS = [
 "titulo", "descricao", "instrucoes", "trimestre_id", "aula_id", "duracao_minutos", "tentativas_max", "pontuacao_maxima",
 "nota_minima", "embaralhar_questoes", "embaralhar_alternativas", "permite_biblia", "permite_voltar", "permite_revisar",
 "exigir_todas", "exibicao_resultado", "exibir_nota", "exibir_respostas", "exibir_comentarios", "exibir_ranking", "publico_modo",
 "distribuicao_pontos"
];

export function buildSnapshot(row, {classes, participantes, questions, schedule, eligible}) {
 const configuracao = Object.fromEntries(SNAPSHOT_FIELDS.map(k => [k, row[k] ?? null]));
 configuracao.classes = classes.map(c => c.id);
 configuracao.participantes = participantes;
 configuracao.alunos_elegiveis = eligible;
 configuracao.modo_liberacao = schedule.modo;
 configuracao.libera_em = schedule.libera_em;
 configuracao.encerra_em = schedule.encerra_em;
 const questoes = questions.map((q, i) => ({
  numero: i + 1, id: q.id, origem_questao_id: q.origem_questao_id, tipo: q.tipo, enunciado: q.enunciado, pontuacao: q.pontuacao,
  obrigatoria: q.obrigatoria, referencia_biblica: q.referencia_biblica, explicacao: q.explicacao, correcao_modo: q.correcao_modo,
  resposta_esperada: q.resposta_esperada, criterios_correcao: q.criterios_correcao, lacunas: q.lacunas,
  alternativas: q.alternativas.map(a => ({id: a.id, texto: a.texto, correta: a.correta, ordem: a.ordem}))
 }));
 return {configuracao, questoes};
}

export async function sha256Hex(text) {
 const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
 return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}

export {addMinutes};
