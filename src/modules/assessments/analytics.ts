// Missão 07: tipos, chamadas e rótulos da inteligência pedagógica, do ranking e das exportações.
import { useEffect, useState } from "react";
import { AssessmentApiError } from "./services/AssessmentService";
import type { QuestionType } from "./types";

export type Summary = {
  total_avaliacoes: number; total_alunos_avaliados: number; pares_alvo: number; taxa_participacao: number | null; taxa_conclusao: number | null;
  media_geral: number | null; mediana: number | null; maior_nota: number | null; menor_nota: number | null; taxa_aprovacao: number | null; taxa_reprovacao: number | null;
  avaliacoes_nao_realizadas: number; correcoes_pendentes: number; resultados_provisorios: number; resultados_finais: number; aprovados: number; reprovados: number;
  iniciaram: number; entregaram: number; base_participacao: number;
};
export type Bucket = { faixa: string; de: number; ate: number; alunos: number };
export type MonthPoint = { mes: string; resultados: number; avaliacoes?: number; media: number | null; taxa_aprovacao?: number | null };
export type Filters = Partial<Record<"trimestre_id" | "classe_id" | "professor_id" | "avaliacao_id" | "aluno_id" | "de" | "ate", string>>;
export type Panel = { indicadores: Summary; evolucao: MonthPoint[]; distribuicao: Bucket[]; denominadores: Record<string, string>; filtros: Filters };
export type ClassRow = Summary & {
  classe_id: string | null; classe: string; acompanhamento: boolean; motivos: string[]; amostra_insuficiente: boolean; distribuicao: Bucket[]; evolucao: MonthPoint[];
};
export type ClassesData = {
  classes: ClassRow[]; trimestres: Array<{ id: string; nome: string }>; criterios_acompanhamento: string; denominadores: Record<string, string>;
  comparativo: Array<{ classe_id: string | null; trimestre_id: string | null; trimestre: string; resultados: number; media: number | null; taxa_aprovacao: number | null; taxa_participacao: number | null }>;
};
export type StudentRow = {
  aluno_id: string; nome: string; classe: string | null; avaliacoes: number; resultados_finais: number; media: number | null; taxa_participacao: number | null;
  aprovados: number; reprovados: number; nao_realizadas: number; provisorios: number;
};
export type Paged<T> = { itens: T[]; total: number; pagina: number; por_pagina: number; tem_mais: boolean };
export type HistoryRow = { avaliacao_id: string; avaliacao: string; data: string; trimestre: string | null; situacao: string; percentual: number | null; nota: number | null; tentativas: number };
export type Profile = {
  aluno: { id: string; nome: string; classe: string | null; ativo: boolean };
  indicadores: Summary & { media_acumulada: number | null; questoes_em_branco: number; questoes_avaliadas: number };
  historico: HistoryRow[];
  evolucao: Array<{ avaliacao_id: string; avaliacao: string; data: string; percentual: number; media_acumulada: number }>;
  desempenho_por_tipo: Array<{ tipo: QuestionType; rotulo: string; questoes: number; aproveitamento: number | null }>;
  dificuldades: Array<{ conteudo: string; questoes: number; aproveitamento: number }>;
  pontos_fortes: Array<{ conteudo: string; questoes: number; aproveitamento: number }>;
  nao_respondidas: Array<{ avaliacao_id: string; avaliacao: string; numero: number; tipo: QuestionType; enunciado: string; referencia_biblica: string | null }>;
  tentativas: Array<{ id: string; avaliacao_id: string; avaliacao: string; numero: number; status: string; finalizacao: string | null; iniciada_em: string; finalizada_em: string | null; correcao_status: string | null; percentual: number | null; considerada: boolean }>;
  recomendacoes: Array<{ tipo: string; texto: string; base: string }>;
  denominadores: Record<string, string>;
};
export type QuestionRow = {
  avaliacao_id: string; avaliacao: string; questao_id: string; numero: number; tipo: QuestionType; tipo_rotulo: string; enunciado: string; referencia_biblica: string | null;
  respostas: number; taxa_acerto: number | null; taxa_erro: number | null; taxa_branco: number | null; taxa_parcial: number | null; pontuacao_media: number | null; pontuacao_maxima: number | null;
  indice_facilidade: number | null; indice_dificuldade: number | null; classificacao: "FACIL" | "MEDIA" | "DIFICIL" | "AMOSTRA_INSUFICIENTE" | "SEM_DADOS"; amostra_insuficiente: boolean;
  anulada: boolean; politica_anulacao: string | null;
  alternativas: Array<{ letra: string; texto: string; correta: boolean; respostas: number; percentual: number | null }>;
};
export type QuestionsData = Paged<QuestionRow> & {
  resumo: { questoes: number; anuladas: number; amostra_insuficiente: number; amostra_minima: number };
  conteudos_revisar: Array<{ conteudo: string; questoes: number; aproveitamento: number | null }>; criterios: string;
};
export type Options = {
  trimestres: Array<{ id: string; nome: string; ativo: boolean }>; classes: Array<{ id: string; nome: string }>; professores: Array<{ id: string; nome: string }>;
  avaliacoes: Array<{ id: string; nome: string }>; alunos: Array<{ id: string; nome: string }>; escopo_igreja: boolean;
};
export type RankingVisibility = "OCULTO" | "POSICAO_PROPRIA" | "TOP_ANONIMO" | "COMPLETO";
export type RankingConfig = { habilitado: boolean; visibilidade_alunos: RankingVisibility; posicoes: number; desempate_tempo?: boolean; pode_editar?: boolean; criterios?: string[] };
export type RankingType = "igreja" | "avaliacao" | "classe" | "trimestre" | "periodo";
export type RankingRow = { posicao: number; aluno_id?: string; nome: string; classe?: string | null; media: number; avaliacoes: number; tempo_medio?: number | null; empatado: boolean; voce?: boolean };
export type Ranking = {
  tipo: RankingType; perfil: string; configuracao: RankingConfig; criterios: string[]; podio_autorizado: boolean; total: number;
  itens: RankingRow[]; podio?: RankingRow[]; minha_posicao?: { posicao: number; media: number; avaliacoes: number; empatado: boolean } | null;
  pagina?: number; tem_mais?: boolean;
};
export type ReportType = "individual" | "classe" | "avaliacao" | "trimestral" | "ranking" | "questoes" | "participacao";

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
const qs = (p: URLSearchParams) => (p.toString() ? "?" + p.toString() : "");

export const AnalyticsService = {
  options: () => request<Options>("/analises/opcoes"),
  panel: (p: URLSearchParams) => request<Panel>("/analises/painel" + qs(p)),
  classes: (p: URLSearchParams) => request<ClassesData>("/analises/classes" + qs(p)),
  students: (p: URLSearchParams) => request<Paged<StudentRow>>("/analises/alunos" + qs(p)),
  profile: (id: string, p: URLSearchParams) => request<Profile>("/analises/alunos/" + encodeURIComponent(id) + qs(p)),
  questions: (p: URLSearchParams) => request<QuestionsData>("/analises/questoes" + qs(p)),
  ranking: (p: URLSearchParams) => request<Ranking>("/ranking" + qs(p)),
  rankingConfig: () => request<RankingConfig>("/ranking/configuracao"),
  saveRankingConfig: (body: Partial<RankingConfig>) => request<RankingConfig>("/ranking/configuracao", { method: "PUT", body: JSON.stringify(body) }),
  // Baixa o arquivo pelo mesmo cookie de sessão; o servidor valida perfil, escopo e filtros.
  download: async (tipo: ReportType, formato: "pdf" | "xlsx", p: URLSearchParams) => {
    const q = new URLSearchParams(p);
    q.delete("pagina");
    q.set("formato", formato);
    const response = await fetch("/api/avaliacoes/relatorios/" + tipo + "?" + q.toString(), { credentials: "same-origin", cache: "no-store" });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new AssessmentApiError(typeof data?.error === "string" ? data.error : "Não foi possível gerar o arquivo.", response.status);
    }
    const blob = await response.blob();
    const name = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") ?? "")?.[1] ?? "relatorio." + formato;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};

export const FILTER_KEYS = ["trimestre_id", "de", "ate", "classe_id", "professor_id", "avaliacao_id", "aluno_id"] as const;
export type FilterKey = typeof FILTER_KEYS[number];

// Filtros da URL → consulta da API. Datas viram o dia inteiro no horário de Brasília (UTC-3, sem horário de verão).
export function apiParams(params: URLSearchParams, keys: readonly string[] = FILTER_KEYS) {
  const q = new URLSearchParams();
  for (const k of keys) {
    const v = params.get(k);
    if (!v) continue;
    q.set(k, k === "de" ? v + "T00:00:00-03:00" : k === "ate" ? v + "T23:59:59.999-03:00" : v);
  }
  return q;
}

export const SITUATION: Record<string, { label: string; className: string }> = {
  APROVADO: { label: "Aprovado", className: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  ABAIXO_MINIMA: { label: "Abaixo da mínima", className: "bg-rose-50 text-rose-700 ring-rose-200" },
  AGUARDANDO_CORRECAO: { label: "Aguardando correção", className: "bg-blue-50 text-blue-700 ring-blue-200" },
  NAO_REALIZADA: { label: "Não realizada", className: "bg-amber-50 text-amber-800 ring-amber-200" },
  EM_ANDAMENTO: { label: "Em andamento", className: "bg-sky-50 text-sky-700 ring-sky-200" },
  PENDENTE: { label: "Ainda não realizada", className: "bg-slate-100 text-slate-600 ring-slate-200" },
};
export const DIFFICULTY: Record<QuestionRow["classificacao"], { label: string; className: string }> = {
  FACIL: { label: "Fácil", className: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  MEDIA: { label: "Média", className: "bg-amber-50 text-amber-800 ring-amber-200" },
  DIFICIL: { label: "Difícil", className: "bg-rose-50 text-rose-700 ring-rose-200" },
  AMOSTRA_INSUFICIENTE: { label: "Amostra insuficiente", className: "bg-slate-100 text-slate-600 ring-slate-200" },
  SEM_DADOS: { label: "Sem dados", className: "bg-slate-100 text-slate-600 ring-slate-200" },
};
export const RANKING_TYPES: Array<{ value: RankingType; label: string }> = [
  { value: "igreja", label: "Igreja" }, { value: "classe", label: "Classe" }, { value: "avaliacao", label: "Avaliação" },
  { value: "trimestre", label: "Trimestre" }, { value: "periodo", label: "Período" },
];
export const VISIBILITY_LABEL: Record<RankingVisibility, { label: string; hint: string }> = {
  OCULTO: { label: "Oculto para alunos", hint: "Somente professores, superintendentes e administradores veem o ranking." },
  POSICAO_PROPRIA: { label: "Somente a própria posição", hint: "Cada aluno vê apenas a sua colocação e média." },
  TOP_ANONIMO: { label: "Melhores posições anonimizadas", hint: "Alunos veem as primeiras posições sem nomes (e o próprio nome)." },
  COMPLETO: { label: "Melhores posições com nomes", hint: "Alunos veem as primeiras posições com os nomes dos colegas." },
};
export const REPORTS: Array<{ value: ReportType; label: string; needs?: FilterKey }> = [
  { value: "classe", label: "Desempenho por classe" }, { value: "trimestral", label: "Desempenho trimestral" }, { value: "participacao", label: "Participação dos alunos" },
  { value: "questoes", label: "Análise de questões" }, { value: "avaliacao", label: "Resultado por avaliação", needs: "avaliacao_id" },
  { value: "individual", label: "Resultado individual", needs: "aluno_id" }, { value: "ranking", label: "Ranking" },
];
export const monthLabel = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString("pt-BR", { month: "short", year: "2-digit", timeZone: "UTC" }).replace(". de ", "/").replace(" de ", "/");
};

export function useAnalyticsOptions() {
  const [options, setOptions] = useState<Options | null>(null);
  useEffect(() => {
    let active = true;
    AnalyticsService.options().then(o => { if (active) setOptions(o); }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  return options;
}

// Carregamento ligado a uma chave (filtros): o resultado anterior continua visível, esmaecido, até chegar o novo.
export function useKeyedLoad<T>(key: string, loader: () => Promise<T>, enabled = true) {
  const [state, setState] = useState<{ key: string; data: T | null; error: string }>({ key: "", data: null, error: "" });
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    loader()
      .then(data => { if (active) setState({ key, data, error: "" }); })
      .catch(e => { if (active) setState(s => ({ key, data: s.data, error: e instanceof Error ? e.message : "Falha de comunicação." })); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);
  const update = (fn: (d: T) => T) => setState(s => (s.data ? { ...s, data: fn(s.data) } : s));
  return { data: state.data, error: state.key === key ? state.error : "", loading: enabled && state.key !== key, update };
}

export const SERIES = { blue: "#257de0", orange: "#f47230", neutral: "#a3aab5" };
