import { Fragment, useState } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, Check, CheckCircle2, Combine, Pencil, Plus, Scissors, Trash2, X } from "lucide-react";
import type { QuestionInput } from "../types";
import { TYPE_LABEL, emptyQuestion, letter } from "../questionFormat";
import { formatScore } from "../format";
import { iconButton, primaryButton, secondaryButton } from "../ui";
import { QuestionEditor } from "./QuestionEditor";
import { BibleReferenceChips } from "./BibleReference";
import { parseSingle } from "../import/questionParser";
import { extrairReferenciasBiblicas } from "@/modules/lessons/utils/bibleReferenceParser";
import { blockingProblem, reviewStats, reviewWarnings, type ReviewQuestion } from "../import/draft";

const findRefs = (t: string) => extrairReferenciasBiblicas(t);
const newUid = () => "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export function ImportStatsBar({ questions }: { questions: ReviewQuestion[] }) {
  const s = reviewStats(questions);
  const items: Array<[string, string | number, string]> = [
    ["Identificadas", s.identificadas, "text-slate-900"],
    ["Completas", s.completas, "text-emerald-700"],
    ["Revisar", s.revisao, s.revisao ? "text-amber-700" : "text-slate-400"],
    ["Sem gabarito", s.sem_gabarito, s.sem_gabarito ? "text-rose-700" : "text-slate-400"],
    ["Pontos", formatScore(s.pontuacao_total), "text-blue-700"],
  ];
  return (
    <dl className="grid grid-cols-5 gap-1 rounded-2xl border border-slate-200/80 bg-white p-2 shadow-sm sm:gap-2 sm:p-3" aria-label="Resumo da importação">
      {items.map(([label, value, tone]) => (
        <div key={label} className="min-w-0 text-center">
          <dt className="truncate text-[10px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs">{label}</dt>
          <dd className={"text-lg font-extrabold sm:text-2xl " + tone}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

type Props = {
  questions: ReviewQuestion[];
  onChange: (next: ReviewQuestion[]) => void;
  categories?: string[];
};

// Revisão das questões reconhecidas: editar, dividir, unir, excluir, reordenar e adicionar.
export function ImportReview({ questions, onChange, categories = [] }: Props) {
  const [editing, setEditing] = useState<string | null>(null);
  const [splitting, setSplitting] = useState<string | null>(null);
  const [filter, setFilter] = useState<"todas" | "revisar">("todas");
  const update = (uid: string, patch: Partial<ReviewQuestion>) => onChange(questions.map(q => (q.uid === uid ? { ...q, ...patch } : q)));
  const move = (i: number, delta: number) => {
    const next = questions.slice();
    const [item] = next.splice(i, 1);
    next.splice(i + delta, 0, item);
    onChange(next);
  };
  const remove = (uid: string) => onChange(questions.filter(q => q.uid !== uid));
  const add = () => {
    const q: ReviewQuestion = { ...emptyQuestion("MULTIPLA_UMA"), uid: newUid(), numero: null, linhas: [], avisos: [], pontuacao_informada: false, revisada: true };
    onChange([...questions, q]);
    setEditing(q.uid);
  };
  const merge = (i: number) => {
    const a = questions[i], b = questions[i + 1];
    if (!a || !b) return;
    let merged: ReviewQuestion;
    if (!a.revisada && !b.revisada && a.linhas.length) {
      // Sem edições: reprocessa o texto original das duas partes como uma questão só.
      const tail = b.numero !== null && b.linhas.length ? [b.numero + ") " + b.linhas[0], ...b.linhas.slice(1)] : b.linhas;
      merged = { ...parseSingle([...a.linhas, ...tail], a.numero, findRefs), uid: a.uid };
    } else {
      merged = {
        ...a,
        enunciado: [a.enunciado, b.enunciado].filter(Boolean).join(" "),
        alternativas: a.tipo === "VERDADEIRO_FALSO" ? a.alternativas : [...a.alternativas, ...b.alternativas.filter(x => x.texto)],
        linhas: [...a.linhas, ...b.linhas],
        avisos: ["Questões unidas: confira enunciado e alternativas."],
        revisada: false,
      };
    }
    onChange([...questions.slice(0, i), merged, ...questions.slice(i + 2)]);
  };
  const split = (uid: string, at: number) => {
    const i = questions.findIndex(q => q.uid === uid);
    const q = questions[i];
    const first = { ...parseSingle(q.linhas.slice(0, at), q.numero, findRefs), uid: q.uid };
    const second = { ...parseSingle(q.linhas.slice(at), null, findRefs), uid: newUid() };
    onChange([...questions.slice(0, i), first, second, ...questions.slice(i + 1)]);
    setSplitting(null);
  };

  const editingQuestion = questions.find(q => q.uid === editing) ?? null;
  const splittingQuestion = questions.find(q => q.uid === splitting) ?? null;
  const visible = questions.map((q, i) => ({ q, i })).filter(({ q }) => filter === "todas" || reviewWarnings(q).length || blockingProblem(q));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Filtrar questões" className="inline-flex rounded-xl bg-slate-100 p-1">
          {(["todas", "revisar"] as const).map(f => (
            <button key={f} type="button" role="radio" aria-checked={filter === f} onClick={() => setFilter(f)} className={"min-h-[36px] rounded-lg px-3 text-sm font-semibold " + (filter === f ? "bg-white text-blue-700 shadow-sm" : "text-slate-600")}>
              {f === "todas" ? "Todas" : "Precisam de revisão"}
            </button>
          ))}
        </div>
        <button type="button" onClick={add} className={secondaryButton + " ml-auto"}><Plus size={16} aria-hidden /> Adicionar questão</button>
      </div>

      {!visible.length && (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
          {questions.length ? "Nenhuma questão precisa de revisão." : "Nenhuma questão. Adicione manualmente ou volte e ajuste o texto."}
        </p>
      )}

      <ol className="space-y-3">
        {visible.map(({ q, i }) => {
          const warnings = reviewWarnings(q);
          const problem = blockingProblem(q);
          const ok = !warnings.length && !problem;
          return (
            <li key={q.uid} className={"rounded-2xl border bg-white p-4 shadow-sm " + (problem ? "border-rose-300" : ok ? "border-slate-200/80" : "border-amber-300")}>
              <div className="flex items-start gap-2">
                <span className="flex h-8 min-w-8 items-center justify-center rounded-lg bg-slate-100 px-2 text-sm font-bold text-slate-700">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">{TYPE_LABEL[q.tipo]}</span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{formatScore(q.pontuacao)} pt{q.pontuacao_informada ? " (do documento)" : ""}</span>
                    {ok ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700"><CheckCircle2 size={12} aria-hidden /> Completa</span>
                    ) : (
                      <span className={"inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold " + (problem ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800")}><AlertTriangle size={12} aria-hidden /> {problem ? "Corrigir" : "Revisar"}</span>
                    )}
                    {q.numero !== null && <span className="text-[11px] text-slate-400">nº {q.numero} no documento</span>}
                  </div>
                </div>
              </div>

              <ReviewBody q={q} />

              {(problem || warnings.length > 0) && (
                <ul className="mt-3 space-y-1 rounded-xl bg-amber-50/70 p-3 text-xs leading-5 text-amber-900">
                  {problem && <li className="font-semibold text-rose-700">{problem}</li>}
                  {warnings.map(w => <li key={w}>• {w}</li>)}
                </ul>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-3">
                <button type="button" onClick={() => setEditing(q.uid)} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-50 px-3 text-sm font-semibold text-blue-700 hover:bg-blue-100"><Pencil size={15} aria-hidden /> Editar</button>
                {!q.revisada && warnings.length > 0 && !problem && (
                  <button type="button" onClick={() => update(q.uid, { revisada: true })} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-emerald-700 hover:bg-emerald-50"><Check size={15} aria-hidden /> Marcar revisada</button>
                )}
                <span className="ml-auto flex items-center">
                  <button type="button" aria-label={"Dividir questão " + (i + 1)} title="Dividir" disabled={q.linhas.length < 2} onClick={() => setSplitting(q.uid)} className={iconButton}><Scissors size={17} aria-hidden /></button>
                  <button type="button" aria-label={"Unir questão " + (i + 1) + " com a próxima"} title="Unir com a próxima" disabled={i === questions.length - 1} onClick={() => merge(i)} className={iconButton}><Combine size={17} aria-hidden /></button>
                  <button type="button" aria-label={"Mover questão " + (i + 1) + " para cima"} disabled={i === 0} onClick={() => move(i, -1)} className={iconButton}><ArrowUp size={17} aria-hidden /></button>
                  <button type="button" aria-label={"Mover questão " + (i + 1) + " para baixo"} disabled={i === questions.length - 1} onClick={() => move(i, 1)} className={iconButton}><ArrowDown size={17} aria-hidden /></button>
                  <button type="button" aria-label={"Excluir questão " + (i + 1)} onClick={() => remove(q.uid)} className={iconButton + " hover:!bg-rose-50 hover:!text-rose-600"}><Trash2 size={17} aria-hidden /></button>
                </span>
              </div>
            </li>
          );
        })}
      </ol>

      {editingQuestion && (
        <EditSheet
          question={editingQuestion}
          index={questions.indexOf(editingQuestion)}
          categories={categories}
          onClose={() => setEditing(null)}
          onSave={value => { update(editingQuestion.uid, { ...value, revisada: true }); setEditing(null); }}
        />
      )}
      {splittingQuestion && <SplitSheet question={splittingQuestion} onClose={() => setSplitting(null)} onSplit={at => split(splittingQuestion.uid, at)} />}
    </div>
  );
}

function ReviewBody({ q }: { q: ReviewQuestion }) {
  const parts = q.enunciado.split(/_{3,}/);
  return (
    <div className="mt-3 space-y-2.5">
      <p className="whitespace-pre-line text-[15px] font-medium leading-7 text-slate-900">
        {q.enunciado ? parts.map((p, i) => (
          <Fragment key={i}>{p}{i < parts.length - 1 && <span className="mx-0.5 inline-flex min-w-[56px] justify-center rounded-md border-b-2 border-violet-400 bg-violet-50 px-2 text-sm font-bold text-violet-700">{q.lacunas?.respostas[i]?.join(" / ") || "?"}</span>}</Fragment>
        )) : <span className="italic text-slate-400">Sem enunciado</span>}
      </p>
      {q.alternativas.length > 0 && (
        <ul className={q.tipo === "VERDADEIRO_FALSO" ? "grid grid-cols-2 gap-2" : "space-y-1.5"}>
          {q.alternativas.map((a, i) => (
            <li key={i} className={"flex items-center gap-2.5 rounded-xl border px-3 py-2 text-sm " + (a.correta ? "border-emerald-300 bg-emerald-50 font-semibold text-emerald-900" : "border-slate-200 text-slate-700")}>
              {q.tipo !== "VERDADEIRO_FALSO" && <span className={"flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold " + (a.correta ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-600")}>{a.correta ? <Check size={13} aria-hidden /> : letter(i)}</span>}
              <span className="min-w-0 flex-1 break-words">{a.texto || <span className="italic text-slate-400">vazia</span>}</span>
              {a.correta && <span className="sr-only">(correta)</span>}
            </li>
          ))}
        </ul>
      )}
      {q.tipo === "DISCURSIVA" && q.resposta_esperada && <p className="rounded-xl bg-emerald-50/70 p-3 text-sm text-emerald-950"><span className="font-bold">Resposta esperada:</span> {q.resposta_esperada}</p>}
      {q.explicacao && <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700"><span className="font-bold">Explicação:</span> {q.explicacao}</p>}
      {q.referencia_biblica && <BibleReferenceChips text={q.referencia_biblica} compact />}
    </div>
  );
}

function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="flex max-h-[92dvh] w-full max-w-3xl flex-col rounded-t-3xl bg-slate-50 shadow-2xl sm:rounded-3xl">
        <div className="flex items-center gap-2 border-b border-slate-200 bg-white px-4 py-3 sm:rounded-t-3xl">
          <h2 className="flex-1 text-base font-bold text-slate-900">{title}</h2>
          <button type="button" aria-label="Fechar" onClick={onClose} className={iconButton}><X size={20} aria-hidden /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">{children}</div>
        <div className="flex gap-2 border-t border-slate-200 bg-white p-3 sm:rounded-b-3xl">{footer}</div>
      </div>
    </div>
  );
}

function EditSheet({ question, index, categories, onClose, onSave }: { question: ReviewQuestion; index: number; categories: string[]; onClose: () => void; onSave: (q: QuestionInput) => void }) {
  const [value, setValue] = useState<QuestionInput>(question);
  return (
    <Sheet
      title={"Editar questão " + (index + 1)}
      onClose={onClose}
      footer={<>
        <button type="button" onClick={onClose} className={secondaryButton + " flex-1 sm:flex-none"}>Cancelar</button>
        <button type="button" onClick={() => onSave(value)} className={primaryButton + " flex-1 sm:ml-auto sm:flex-none"}><Check size={17} aria-hidden /> Concluir revisão</button>
      </>}
    >
      <QuestionEditor value={value} onChange={setValue} categories={categories} />
    </Sheet>
  );
}

function SplitSheet({ question, onClose, onSplit }: { question: ReviewQuestion; onClose: () => void; onSplit: (at: number) => void }) {
  const [at, setAt] = useState(1);
  return (
    <Sheet
      title="Dividir questão"
      onClose={onClose}
      footer={<>
        <button type="button" onClick={onClose} className={secondaryButton + " flex-1 sm:flex-none"}>Cancelar</button>
        <button type="button" onClick={() => onSplit(at)} className={primaryButton + " flex-1 sm:ml-auto sm:flex-none"}><Scissors size={17} aria-hidden /> Dividir aqui</button>
      </>}
    >
      <p className="mb-3 text-sm text-slate-600">Escolha a linha onde começa a segunda questão. As duas partes são reconhecidas novamente a partir do texto original{question.revisada ? " (as edições desta questão serão descartadas)" : ""}.</p>
      <ol role="radiogroup" aria-label="Linha onde começa a nova questão" className="space-y-1.5">
        {question.linhas.map((line, i) => (
          <li key={i}>
            <button
              type="button"
              role="radio"
              aria-checked={at === i}
              disabled={i === 0}
              onClick={() => setAt(i)}
              className={"w-full rounded-xl border px-3 py-2 text-left text-sm transition " + (i === 0 ? "border-transparent bg-slate-100 text-slate-500" : at === i ? "border-blue-500 bg-blue-50 font-semibold text-blue-900 ring-2 ring-blue-100" : "border-slate-200 bg-white text-slate-700 hover:border-blue-300")}
            >
              {at === i && i > 0 && <span className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-blue-600">Nova questão começa aqui</span>}
              {line || <span className="italic text-slate-400">(linha vazia)</span>}
            </button>
          </li>
        ))}
      </ol>
    </Sheet>
  );
}
