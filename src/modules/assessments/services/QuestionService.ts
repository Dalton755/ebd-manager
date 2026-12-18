import { AssessmentApiError } from "./AssessmentService";
import type { AssessmentPreview, BankFilters, DistributionMode, Question, QuestionInput, QuestionList } from "../types";

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch("/api/avaliacoes" + path, {
    credentials: "same-origin",
    cache: "no-store",
    ...init,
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
const post = <T>(path: string, body?: unknown) => request<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
const q = (assessmentId: string) => "/" + enc(assessmentId) + "/questoes";

export const QuestionService = {
  list: (assessmentId: string) => request<QuestionList>(q(assessmentId)),
  create: (assessmentId: string, input: QuestionInput) => post<QuestionList>(q(assessmentId), input),
  update: (assessmentId: string, id: string, input: Partial<QuestionInput> & { versao: number }) =>
    request<QuestionList>(q(assessmentId) + "/" + enc(id), { method: "PATCH", body: JSON.stringify(input) }),
  remove: (assessmentId: string, id: string, versao: number) =>
    request<QuestionList>(q(assessmentId) + "/" + enc(id), { method: "DELETE", body: JSON.stringify({ versao }) }),
  duplicate: (assessmentId: string, id: string) => post<QuestionList>(q(assessmentId) + "/" + enc(id) + "/duplicar"),
  reorder: (assessmentId: string, ids: string[]) => post<QuestionList>(q(assessmentId) + "/ordem", { ids }),
  saveToBank: (assessmentId: string, id: string) => post<{ banco_questao_id: string; ja_existia: boolean }>(q(assessmentId) + "/" + enc(id) + "/banco"),
  importFromBank: (assessmentId: string, ids: string[]) => post<QuestionList>(q(assessmentId) + "/importar", { ids }),
  distribution: (assessmentId: string, modo: DistributionMode, igualar = false) =>
    post<QuestionList>("/" + enc(assessmentId) + "/distribuicao", { modo, igualar }),
  preview: (assessmentId: string, gabarito: boolean) =>
    request<AssessmentPreview>("/" + enc(assessmentId) + "/previa" + (gabarito ? "?gabarito=1" : "")),
};

export const BankService = {
  list: (filters: BankFilters = {}) => {
    const params = new URLSearchParams(Object.entries(filters).filter(([, v]) => v) as [string, string][]);
    const qs = params.toString();
    return request<{ items: Question[]; categorias: string[] }>("/banco" + (qs ? "?" + qs : ""));
  },
  get: (id: string) => request<Question>("/banco/" + enc(id)),
  create: (input: QuestionInput) => post<Question>("/banco", input),
  update: (id: string, input: Partial<QuestionInput> & { versao: number }) =>
    request<Question>("/banco/" + enc(id), { method: "PATCH", body: JSON.stringify(input) }),
  duplicate: (id: string) => post<Question>("/banco/" + enc(id) + "/duplicar"),
  archive: (id: string, versao: number, arquivar: boolean) => post<Question>("/banco/" + enc(id) + "/arquivar", { versao, arquivar }),
};
