import type { ReactNode } from "react";
import { Check, CircleDashed, X } from "lucide-react";
import type { QuestionType } from "../types";
import { ITEM_STATE, type Answer, type ItemState } from "../grading";

export function ItemBadge({ state }: { state: ItemState }) {
  const s = ITEM_STATE[state] ?? ITEM_STATE.PENDENTE;
  return (
    <span className={"inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset " + s.className}>
      <span className={"h-1.5 w-1.5 rounded-full " + s.dot} aria-hidden />{s.label}
    </span>
  );
}

export function StatCard({ label, value, tone = "text-slate-900", hint }: { label: string; value: ReactNode; tone?: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm sm:p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs">{label}</p>
      <p className={"mt-1 text-2xl font-extrabold tabular-nums sm:text-3xl " + tone}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

type Alt = { id: string; texto: string; correta?: boolean };

// Resposta do aluno legível; com `showCorrect`, marca as alternativas corretas (somente para quem pode ver o gabarito).
export function AnswerView({ tipo, answer, alternatives, showAnswer = true, showCorrect = false, accepted }: {
  tipo: QuestionType; answer: Answer | undefined; alternatives?: Alt[]; showAnswer?: boolean; showCorrect?: boolean; accepted?: string[][];
}) {
  const blank = answer === null || answer === undefined || (Array.isArray(answer) && !answer.some(v => String(v).trim())) || (typeof answer === "string" && !answer.trim());
  if (tipo === "DISCURSIVA") {
    if (!showAnswer) return null;
    return blank
      ? <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm italic text-slate-500">Sem resposta.</p>
      : <p className="whitespace-pre-line rounded-xl bg-slate-50 px-3 py-2.5 text-sm leading-6 text-slate-800 ring-1 ring-inset ring-slate-200">{answer as string}</p>;
  }
  if (tipo === "LACUNAS") {
    const values = Array.isArray(answer) ? answer : [];
    const count = Math.max(values.length, accepted?.length ?? 0);
    return (
      <ol className="space-y-1.5">
        {Array.from({ length: count }, (_, i) => (
          <li key={i} className="flex flex-wrap items-baseline gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm">
            <span className="text-xs font-semibold text-slate-500">Lacuna {i + 1}</span>
            {showAnswer && <span className="font-medium text-slate-800">{values[i]?.trim() ? values[i] : <em className="text-slate-500">em branco</em>}</span>}
            {showCorrect && accepted?.[i] && <span className="text-xs text-emerald-700">Aceitas: {accepted[i].join(" · ")}</span>}
          </li>
        ))}
      </ol>
    );
  }
  const chosen = new Set(Array.isArray(answer) ? answer : answer ? [answer] : []);
  return (
    <ul className="space-y-1.5">
      {(alternatives ?? []).map(a => {
        const picked = showAnswer && chosen.has(a.id);
        const correct = showCorrect && a.correta;
        return (
          <li key={a.id} className={"flex items-start gap-2 rounded-xl px-3 py-2 text-sm ring-1 ring-inset " + (picked ? (showCorrect ? (correct ? "bg-emerald-50 ring-emerald-200" : "bg-rose-50 ring-rose-200") : "bg-blue-50 ring-blue-200") : correct ? "bg-emerald-50/60 ring-emerald-100" : "bg-white ring-slate-200")}>
            <span className="mt-0.5 shrink-0" aria-hidden>
              {picked ? (showCorrect && !correct ? <X size={16} className="text-rose-600" /> : <Check size={16} className={correct ? "text-emerald-600" : "text-blue-600"} />) : correct ? <Check size={16} className="text-emerald-600" /> : <CircleDashed size={16} className="text-slate-300" />}
            </span>
            <span className="flex-1 text-slate-800">{a.texto}</span>
            {picked && <span className="shrink-0 text-[11px] font-semibold text-slate-600">Resposta do aluno</span>}
            {correct && !picked && <span className="shrink-0 text-[11px] font-semibold text-emerald-700">Correta</span>}
          </li>
        );
      })}
      {showAnswer && !chosen.size && <li className="rounded-xl bg-slate-50 px-3 py-2 text-sm italic text-slate-500">Sem resposta.</li>}
    </ul>
  );
}
