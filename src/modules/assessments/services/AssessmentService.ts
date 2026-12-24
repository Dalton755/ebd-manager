import type { Assessment, AssessmentEvent, AssessmentScope, AssessmentSettings, AssessmentStatus, Person, PublicationCheck, PublishedVersion, Situation, StudentAssessment } from "../types";

export class AssessmentApiError extends Error {
  status: number;
  extra: Record<string, unknown>;
  constructor(message: string, status: number, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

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

export type AssessmentInput = Partial<AssessmentSettings> & { classes?: string[]; alunos?: string[]; exclusoes?: string[]; versao?: number };
const post = <T,>(id: string, action: string, body: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  request<T>("/" + encodeURIComponent(id) + "/" + action, { method: "POST", body: JSON.stringify(body), headers });

export const AssessmentService = {
  scope: () => request<AssessmentScope>("/escopo"),
  list: (status?: AssessmentStatus[]) =>
    request<{ items: Array<Assessment | StudentAssessment> }>(status?.length ? "?status=" + status.join(",") : "").then(r => r.items),
  listInProgress: () => request<{ items: Array<Assessment | StudentAssessment> }>("?andamento=1").then(r => r.items),
  get: (id: string) => request<Assessment | StudentAssessment>("/" + encodeURIComponent(id)),
  create: (input: AssessmentInput, idempotencyKey: string) =>
    request<Assessment>("", { method: "POST", body: JSON.stringify(input), headers: { "Idempotency-Key": idempotencyKey } }),
  update: (id: string, input: AssessmentInput) =>
    request<Assessment>("/" + encodeURIComponent(id), { method: "PATCH", body: JSON.stringify(input) }),
  archive: (id: string, versao: number) =>
    request<Assessment>("/" + encodeURIComponent(id) + "/arquivar", { method: "POST", body: JSON.stringify({ versao }) }),
  events: (id: string) => request<{ items: AssessmentEvent[] }>("/" + encodeURIComponent(id) + "/eventos").then(r => r.items),
  // Missão 04: ciclo de vida.
  listBySituation: (situacoes: Situation[]) =>
    request<{ items: Array<Assessment | StudentAssessment> }>("?situacao=" + situacoes.join(",")).then(r => r.items),
  publication: (id: string) => request<PublicationCheck>("/" + encodeURIComponent(id) + "/publicacao"),
  publish: (id: string, versao: number) => post<{ ok: true; situacao: Situation }>(id, "publicar", { versao, confirmacao: true }),
  reschedule: (id: string, versao: number, libera_em: string | null, encerra_em: string | null) => post<{ ok: true }>(id, "reagendar", { versao, libera_em, encerra_em }),
  releaseNow: (id: string, versao: number) => post<{ ok: true }>(id, "liberar", { versao }),
  unschedule: (id: string, versao: number) => post<{ ok: true }>(id, "cancelar-agendamento", { versao }),
  close: (id: string, versao: number) => post<{ ok: true }>(id, "encerrar", { versao, confirmacao: true }),
  cancel: (id: string, versao: number, motivo: string) => post<{ ok: true }>(id, "cancelar", { versao, confirmacao: true, motivo }),
  duplicate: (id: string, idempotencyKey: string) => post<Assessment>(id, "duplicar", {}, { "Idempotency-Key": idempotencyKey }),
  versions: (id: string) => request<{ items: PublishedVersion[] }>("/" + encodeURIComponent(id) + "/versoes").then(r => r.items),
  students: (classes?: string[]) => request<{ items: Person[] }>("/alunos" + (classes?.length ? "?classes=" + classes.join(",") : "")).then(r => r.items),
  settings: () => request<{ fuso_horario: string; padrao: string; pode_alterar: boolean }>("/configuracoes"),
  saveTimeZone: (fuso_horario: string) => request<{ fuso_horario: string }>("/configuracoes", { method: "PUT", body: JSON.stringify({ fuso_horario }) }),
};

export const newIdempotencyKey = () => crypto.randomUUID().replace(/-/g, "");
