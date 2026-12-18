import type { Assessment, AssessmentEvent, AssessmentScope, AssessmentSettings, AssessmentStatus, StudentAssessment } from "../types";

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

export type AssessmentInput = Partial<AssessmentSettings> & { classes?: string[]; versao?: number };

export const AssessmentService = {
  scope: () => request<AssessmentScope>("/escopo"),
  list: (status?: AssessmentStatus[]) =>
    request<{ items: Array<Assessment | StudentAssessment> }>(status?.length ? "?status=" + status.join(",") : "").then(r => r.items),
  get: (id: string) => request<Assessment | StudentAssessment>("/" + encodeURIComponent(id)),
  create: (input: AssessmentInput, idempotencyKey: string) =>
    request<Assessment>("", { method: "POST", body: JSON.stringify(input), headers: { "Idempotency-Key": idempotencyKey } }),
  update: (id: string, input: AssessmentInput) =>
    request<Assessment>("/" + encodeURIComponent(id), { method: "PATCH", body: JSON.stringify(input) }),
  archive: (id: string, versao: number) =>
    request<Assessment>("/" + encodeURIComponent(id) + "/arquivar", { method: "POST", body: JSON.stringify({ versao }) }),
  events: (id: string) => request<{ items: AssessmentEvent[] }>("/" + encodeURIComponent(id) + "/eventos").then(r => r.items),
};

export const newIdempotencyKey = () => crypto.randomUUID().replace(/-/g, "");
