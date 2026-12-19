import { AlertCircle, Loader2 } from "lucide-react";
import type { AssessmentStatus, Situation } from "../types";
import { SITUATION_STYLE } from "../situation";

const STATUS_STYLE: Record<AssessmentStatus, { label: string; className: string }> = {
  RASCUNHO: { label: "Rascunho", className: "bg-slate-100 text-slate-700 ring-slate-200" },
  AGENDADA: { label: "Agendada", className: "bg-amber-50 text-amber-800 ring-amber-200" },
  LIBERADA: { label: "Disponível", className: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  ENCERRADA: { label: "Encerrada", className: "bg-blue-50 text-blue-700 ring-blue-200" },
  ARQUIVADA: { label: "Arquivada", className: "bg-zinc-100 text-zinc-500 ring-zinc-200" },
};

export function StatusBadge({ status }: { status: AssessmentStatus }) {
  const style = STATUS_STYLE[status] ?? STATUS_STYLE.RASCUNHO;
  return (
    <span className={"inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset " + style.className}>
      {style.label}
    </span>
  );
}

export function SituationBadge({ situation }: { situation: Situation }) {
  const style = SITUATION_STYLE[situation] ?? SITUATION_STYLE.RASCUNHO;
  return (
    <span className={"inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset " + style.className}>
      <span className={"h-1.5 w-1.5 rounded-full " + style.dot} aria-hidden />
      {style.label}
    </span>
  );
}

export function LoadingBlock({ label = "Carregando..." }: { label?: string }) {
  return (
    <div className="flex min-h-[40vh] items-center justify-center text-slate-500" role="status">
      <Loader2 className="mr-2 h-5 w-5 animate-spin text-blue-600" aria-hidden />
      <span className="text-sm font-medium">{label}</span>
    </div>
  );
}

export function ErrorBlock({ message }: { message: string }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
      <AlertCircle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <span>{message}</span>
    </div>
  );
}
