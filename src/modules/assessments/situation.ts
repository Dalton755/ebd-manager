import type { Situation } from "./types";

// Missão 04: as seis situações exibidas.
export const SITUATION_STYLE: Record<Situation, { label: string; plural: string; className: string; dot: string }> = {
  RASCUNHO: { label: "Rascunho", plural: "Rascunhos", className: "bg-slate-100 text-slate-700 ring-slate-200", dot: "bg-slate-400" },
  AGENDADA: { label: "Agendada", plural: "Agendadas", className: "bg-amber-50 text-amber-800 ring-amber-200", dot: "bg-amber-500" },
  DISPONIVEL: { label: "Disponível", plural: "Disponíveis", className: "bg-emerald-50 text-emerald-700 ring-emerald-200", dot: "bg-emerald-500" },
  ENCERRADA: { label: "Encerrada", plural: "Encerradas", className: "bg-blue-50 text-blue-700 ring-blue-200", dot: "bg-blue-500" },
  CANCELADA: { label: "Cancelada", plural: "Canceladas", className: "bg-red-50 text-red-700 ring-red-200", dot: "bg-red-500" },
  ARQUIVADA: { label: "Arquivada", plural: "Arquivadas", className: "bg-zinc-100 text-zinc-500 ring-zinc-200", dot: "bg-zinc-400" },
};

