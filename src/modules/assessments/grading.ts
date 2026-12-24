// Missão 06: tipos, chamadas e rótulos da correção, notas e resultados.
import type { QuestionType } from "./types";
import { AssessmentApiError } from "./services/AssessmentService";

export type ItemState = "CORRETA" | "INCORRETA" | "PARCIAL" | "EM_BRANCO" | "PENDENTE" | "ANULADA";
export type GradePolicy = "MAIOR" | "ULTIMA" | "MEDIA";
export type ReleaseMode = "AUTOMATICA" | "MANUAL" | "AGENDADA";
export type AnnulPolicy = "PONTUACAO_INTEGRAL" | "DESCONSIDERAR";
export type DashboardFilter = "PENDENTE" | "CORRIGIDA" | "DIVULGADA" | "APROVADO" | "ABAIXO";
export type Answer = string | string[] | null;

export type Indicators = {
  entregues: number; pendentes: number; corrigidas: number; divulgados: number; aprovados: number;
  abaixo_minima: number; media_aproveitamento: number | null; alunos: number;
};
export type DashboardItem = {
  tentativa_id: string; avaliacao_id: string; avaliacao: string; aluno_id: string; aluno: string; classe_id: string | null; classe: string | null;
  numero: number; status: string; finalizacao: string | null; finalizada_em: string | null; correcao_status: "PENDENTE" | "CONCLUIDA";
  pendentes: number | null; nota: number | null; percentual: number | null; aprovado: number | null; considerada_no_resultado: boolean; divulgado: boolean;
};
export type Option = { id: string; nome: string };
// Missão 07: indicadores por agregação no banco e lista paginada (sem os tetos de 300 entregas e 1.000 registros).
export type Dashboard = { indicadores: Indicators; itens: DashboardItem[]; total: number; pagina: number; por_pagina: number; tem_mais: boolean; opcoes: { avaliacoes: Option[]; classes: Option[]; alunos: Option[] } };

export type GradingItem = {
  questao_id: string; numero: number; tipo: QuestionType; maximo: number; pontuacao: number | null; automatica: number | null;
  situacao: ItemState; origem: "AUTOMATICA" | "MANUAL" | "ANULACAO"; considerada: boolean; feedback: string | null; corretor: string | null;
  corrigida_em: string | null; versao: number;
};
export type GradingQuestion = {
  id: string; numero: number; tipo: QuestionType; enunciado: string; pontuacao: number; referencia_biblica: string | null; explicacao: string | null;
  correcao_modo: string; resposta_esperada: string | null; criterios_correcao: string | null;
  lacunas?: { respostas: string[][]; diferenciar_maiusculas?: boolean; diferenciar_acentos?: boolean } | null;
  alternativas: Array<{ id: string; texto: string; correta: boolean }>; resposta: Answer; correcao: GradingItem | null;
  anulacao: { politica: AnnulPolicy; justificativa: string; created_at: string } | null;
};
export type HistoryEntry = {
  id: string; questao_id: string; tipo: string; pontuacao_anterior: number | null; pontuacao_nova: number | null; situacao_anterior: string | null;
  situacao_nova: string | null; feedback_novo: string | null; justificativa: string | null; created_at: string; autor: string | null;
};
export type AttemptGrading = {
  tentativa: {
    id: string; numero: number; status: string; finalizacao: string | null; iniciada_em: string; finalizada_em: string | null; correcao_status: "PENDENTE" | "CONCLUIDA";
    pontuacao_maxima: number | null; pontuacao_obtida: number | null; nota: number | null; percentual: number | null; acertos: number; erros: number;
    nao_respondidas: number; parciais: number; pendentes: number; anuladas: number; aprovado: number | null;
  };
  avaliacao: { id: string; titulo: string; escala: number; nota_minima: number; politica_nota: GradePolicy; pode_gerenciar: boolean };
  aluno: { id: string; nome: string; classe: string | null };
  resultado: { status: string; nota: number | null; aprovado: number | null; tentativa_id: string } | null;
  questoes: GradingQuestion[];
  historico: HistoryEntry[];
  navegacao: { posicao: number; total: number; anterior: string | null; proxima: string | null; proxima_pendente: string | null; alunos: Array<{ tentativa_id: string; nome: string; pendente: boolean }> };
};

export type ReleaseSettings = {
  modo: ReleaseMode; em: string | null; divulgacao_em: string | null; encerra_em: string | null; alcancada: boolean; publicado_em: string | null;
  exibir_nota: boolean; exibir_respostas_aluno: boolean; exibir_respostas: boolean; exibir_comentarios: boolean; exibir_explicacoes: boolean;
  exibir_referencias: boolean; exibir_situacao: boolean;
};
export type VisibilityKey = "exibir_nota" | "exibir_situacao" | "exibir_respostas_aluno" | "exibir_respostas" | "exibir_comentarios" | "exibir_explicacoes" | "exibir_referencias";
export type AssessmentResults = {
  avaliacao: { id: string; titulo: string; versao: number; situacao: string; escala: number; nota_minima: number; politica_nota: GradePolicy; pode_gerenciar: boolean };
  divulgacao: ReleaseSettings;
  indicadores: { alunos: number; finais: number; pendentes: number; divulgados: number; aprovados: number; abaixo_minima: number; media_nota: number | null; media_aproveitamento: number | null };
  alunos: Array<{ pessoa_id: string; nome: string; classe: string | null; status: string; nota: number | null; percentual: number | null; aprovado: number | null; tentativa_id: string; tentativas: number; pendentes: number; divulgado: boolean }>;
  questoes: Array<{ id: string; numero: number; tipo: QuestionType; enunciado: string; pontuacao: number; anulada: boolean }>;
  anulacoes: Array<{ questao_id: string; politica: AnnulPolicy; justificativa: string; created_at: string; autor: string | null; resumo: Partial<Simulation> }>;
};
export type Simulation = {
  questao: { id: string; numero: number; enunciado: string; pontuacao: number }; politica: AnnulPolicy; tentativas: number; alunos_afetados: number;
  media_antes: number | null; media_depois: number | null; aprovados_antes: number; aprovados_depois: number; mudam_situacao: number;
  alunos: Array<{ pessoa_id: string; nome: string; antes: { nota: number | null; aprovado: number | null }; depois: { nota: number | null; aprovado: number | null } }>;
};

export type StudentResultQuestion = {
  id: string; numero: number; tipo: QuestionType; enunciado: string; situacao: ItemState; situacao_texto: string; pontuacao?: number | null; maximo?: number | null;
  alternativas?: Array<{ id: string; texto: string; correta?: boolean }>; resposta?: Answer; respostas_aceitas?: string[][]; resposta_esperada?: string | null;
  feedback?: string | null; explicacao?: string | null; referencia_biblica?: string | null;
};
export type StudentResult = {
  avaliacao: { id: string; titulo: string; escala: number; nota_minima?: number; politica_nota: GradePolicy };
  divulgado: boolean; situacao_resultado: "SEM_ENTREGA" | "EM_CORRECAO" | "AGUARDANDO_DIVULGACAO" | "DIVULGADO"; divulgacao_prevista: string | null;
  exibe: { nota: boolean; situacao: boolean; respostas_aluno: boolean; gabarito: boolean; feedback: boolean; explicacoes: boolean; referencias: boolean };
  tentativas: Array<{ id: string; numero: number; status: string; finalizada_em: string | null; considerada: boolean; nota?: number | null; percentual?: number | null }>;
  resultado?: { nota?: number | null; percentual?: number | null; pontuacao?: number | null; pontuacao_maxima?: number | null; aprovado?: boolean; tentativas: number };
  tentativa_detalhada?: { id: string; numero: number; acertos: number; erros: number; nao_respondidas: number; parciais: number; anuladas: number; nota?: number | null; percentual?: number | null };
  questoes?: StudentResultQuestion[];
};
export type StudentResultSummary = {
  id: string; titulo: string; entregue_em: string | null; divulgado: boolean; situacao_resultado: StudentResult["situacao_resultado"];
  divulgacao_prevista: string | null; nota?: number | null; percentual?: number | null; escala?: number; aprovado?: boolean;
};

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch("/api/avaliacoes" + path, {
    credentials: "same-origin", cache: "no-store", ...init,
    headers: { ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.headers ?? {}) },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const { error, ...extra } = data ?? {};
    throw new AssessmentApiError(typeof error === "string" ? error : "Não foi possível concluir a operação.", response.status, extra);
  }
  return data as T;
}
const enc = encodeURIComponent;

export const GradingService = {
  dashboard: (params: URLSearchParams) => request<Dashboard>("/correcoes" + (params.toString() ? "?" + params.toString() : "")),
  attempt: (id: string) => request<AttemptGrading>("/correcoes/" + enc(id)),
  saveItem: (attemptId: string, questionId: string, body: { versao: number; pontuacao?: number | null; feedback?: string | null; justificativa?: string }) =>
    request<AttemptGrading>("/correcoes/" + enc(attemptId) + "/questoes/" + enc(questionId), { method: "PUT", body: JSON.stringify(body) }),
  results: (id: string) => request<AssessmentResults>("/" + enc(id) + "/resultados"),
  saveRelease: (id: string, body: Record<string, unknown>) => request<AssessmentResults>("/" + enc(id) + "/divulgacao", { method: "PUT", body: JSON.stringify(body) }),
  publish: (id: string, versao: number) => request<AssessmentResults>("/" + enc(id) + "/divulgar", { method: "POST", body: JSON.stringify({ versao, confirmacao: true }) }),
  hide: (id: string, versao: number) => request<AssessmentResults>("/" + enc(id) + "/ocultar-resultados", { method: "POST", body: JSON.stringify({ versao, confirmacao: true }) }),
  simulate: (id: string, questao_id: string, politica: AnnulPolicy) =>
    request<{ simulacao: Simulation }>("/" + enc(id) + "/anulacoes/simulacao", { method: "POST", body: JSON.stringify({ questao_id, politica }) }).then(r => r.simulacao),
  annul: (id: string, questao_id: string, politica: AnnulPolicy, justificativa: string) =>
    request<AssessmentResults>("/" + enc(id) + "/anulacoes", { method: "POST", body: JSON.stringify({ questao_id, politica, justificativa, confirmacao: true }) }),
  studentResult: (id: string, tentativa?: string) => request<StudentResult>("/" + enc(id) + "/resultado" + (tentativa ? "?tentativa=" + enc(tentativa) : "")),
  studentResults: () => request<{ items: StudentResultSummary[] }>("/resultados").then(r => r.items),
};

export const ITEM_STATE: Record<ItemState, { label: string; className: string; dot: string }> = {
  CORRETA: { label: "Correta", className: "bg-emerald-50 text-emerald-700 ring-emerald-200", dot: "bg-emerald-500" },
  PARCIAL: { label: "Parcial", className: "bg-amber-50 text-amber-800 ring-amber-200", dot: "bg-amber-500" },
  INCORRETA: { label: "Incorreta", className: "bg-rose-50 text-rose-700 ring-rose-200", dot: "bg-rose-500" },
  EM_BRANCO: { label: "Em branco", className: "bg-slate-100 text-slate-600 ring-slate-200", dot: "bg-slate-400" },
  PENDENTE: { label: "Aguardando correção", className: "bg-blue-50 text-blue-700 ring-blue-200", dot: "bg-blue-500" },
  ANULADA: { label: "Anulada", className: "bg-zinc-100 text-zinc-600 ring-zinc-200", dot: "bg-zinc-400" },
};
export const POLICY_LABEL: Record<GradePolicy, string> = { MAIOR: "Maior nota", ULTIMA: "Última tentativa", MEDIA: "Média das tentativas" };
export const RELEASE_LABEL: Record<ReleaseMode, string> = { AUTOMATICA: "Automática após a correção", MANUAL: "Manual", AGENDADA: "Agendada" };
export const ANNUL_LABEL: Record<AnnulPolicy, { label: string; hint: string }> = {
  PONTUACAO_INTEGRAL: { label: "Pontuação integral", hint: "Todos os participantes recebem a pontuação da questão." },
  DESCONSIDERAR: { label: "Desconsiderar a questão", hint: "A questão deixa de contar e a nota é recalculada proporcionalmente." },
};
export const VISIBILITY: Array<{ key: VisibilityKey; label: string; hint: string }> = [
  { key: "exibir_nota", label: "Nota e desempenho por questão", hint: "Nota final, aproveitamento e pontos de cada questão." },
  { key: "exibir_situacao", label: "Situação de aprovação", hint: "Aprovado ou abaixo da nota mínima." },
  { key: "exibir_respostas_aluno", label: "Respostas do aluno", hint: "O que o próprio aluno respondeu." },
  { key: "exibir_respostas", label: "Gabarito", hint: "Somente depois do encerramento da avaliação." },
  { key: "exibir_comentarios", label: "Feedback do professor", hint: "Comentários individuais da correção." },
  { key: "exibir_explicacoes", label: "Explicações", hint: "Somente depois do encerramento da avaliação." },
  { key: "exibir_referencias", label: "Referências bíblicas", hint: "Links para o leitor bíblico." },
];
export const DASHBOARD_FILTERS: Array<{ value: DashboardFilter | ""; label: string }> = [
  { value: "", label: "Todas" }, { value: "PENDENTE", label: "Pendentes" }, { value: "CORRIGIDA", label: "Corrigidas" },
  { value: "DIVULGADA", label: "Divulgadas" }, { value: "APROVADO", label: "Aprovados" }, { value: "ABAIXO", label: "Abaixo da mínima" },
];

export const errorText = (e: unknown) => e instanceof Error ? e.message : "Falha de comunicação.";
export const formatNumber = (value: number | null | undefined, digits = 2) =>
  value === null || value === undefined ? "—" : value.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: digits });
export const formatPercent = (value: number | null | undefined) => value === null || value === undefined ? "—" : formatNumber(value, 1) + "%";
