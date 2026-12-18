import { Fragment, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Check, ChevronLeft, ChevronRight, Clock, Eye, EyeOff, KeyRound, ListChecks, ShieldCheck, Trophy } from "lucide-react";
import { QuestionService } from "../services/QuestionService";
import type { AssessmentPreview, Question, StudentQuestion } from "../types";
import { TYPE_LABEL, letter } from "../questionFormat";
import { formatDuration, formatScore } from "../format";
import { ErrorBlock, LoadingBlock } from "../components/shared";
import { BibleReferenceChips } from "../components/BibleReference";

type Answer = string[] | string | Record<number, string> | undefined;
const isFull = (q: Question | StudentQuestion): q is Question => "pendencias" in q;

// Pré-visualização do gestor: mostra a avaliação como o aluno verá.
// As respostas ficam apenas na memória da página: nada é enviado ao servidor.
export function AssessmentPreviewPage() {
  const { id = "" } = useParams();
  const [answerKey, setAnswerKey] = useState(false);
  const [state, setState] = useState<{ key: boolean; data?: AssessmentPreview; error?: string } | null>(null);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});

  useEffect(() => {
    let active = true;
    QuestionService.preview(id, answerKey)
      .then(data => { if (active) setState({ key: answerKey, data }); })
      .catch(e => { if (active) setState({ key: answerKey, error: e instanceof Error ? e.message : "Não foi possível carregar a pré-visualização." }); });
    return () => { active = false; };
  }, [id, answerKey]);

  const back = <Link to={"/avaliacoes/" + id + "#questoes"} className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700"><ArrowLeft size={18} aria-hidden /> Voltar à avaliação</Link>;
  if (state?.error) return <div className="space-y-4">{back}<ErrorBlock message={state.error} /></div>;
  const data = state?.data;
  if (!data) return <LoadingBlock label="Preparando pré-visualização..." />;
  const { avaliacao: a, questoes } = data;
  const current = questoes[Math.min(index, questoes.length - 1)];
  const answered = (q: Question | StudentQuestion) => { const v = answers[q.id]; return Array.isArray(v) ? v.length > 0 : typeof v === "string" ? v.trim().length > 0 : !!v && Object.values(v).some(x => x.trim()); };
  const setAnswer = (v: Answer) => current && setAnswers(s => ({ ...s, [current.id]: v }));

  return (
    <div className="mx-auto max-w-2xl space-y-4 sm:space-y-5">
      {back}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <Eye size={18} className="shrink-0" aria-hidden />
        <span className="min-w-0 flex-1"><span className="font-bold">Pré-visualização.</span> Nenhuma tentativa é criada e nenhuma resposta é registrada.</span>
        <button type="button" onClick={() => setAnswerKey(v => !v)} aria-pressed={answerKey} className={"inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-bold ring-1 transition " + (answerKey ? "bg-emerald-600 text-white ring-emerald-600" : "bg-white text-slate-800 ring-amber-300 hover:bg-amber-100")}>
          {answerKey ? <EyeOff size={16} aria-hidden /> : <KeyRound size={16} aria-hidden />} {answerKey ? "Ocultar gabarito" : "Ver gabarito"}
        </button>
      </div>

      <header className="rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-700 p-5 text-white shadow-md sm:p-6">
        <h1 className="text-2xl font-extrabold tracking-tight">{a.titulo}</h1>
        {a.professor && <p className="mt-1 text-sm text-blue-100">Professor(a) responsável: {a.professor}</p>}
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <Info icon={ListChecks} label="Questões" value={String(questoes.length)} />
          <Info icon={Clock} label="Tempo" value={formatDuration(a.duracao_minutos)} />
          <Info icon={Trophy} label="Pontuação" value={formatScore(a.pontuacao_maxima)} />
        </div>
      </header>

      {a.instrucoes && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
          <h2 className="mb-1 text-sm font-bold text-slate-900">Instruções</h2>
          <p className="whitespace-pre-line text-sm leading-6 text-slate-700">{a.instrucoes}</p>
          <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-500"><ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden /> {a.permite_biblia ? "Leitor bíblico permitido durante a avaliação." : "Leitor bíblico indisponível durante a avaliação."}</p>
        </section>
      )}

      {!current ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">Esta avaliação ainda não possui questões.</div>
      ) : (
        <>
          <nav aria-label="Navegação entre questões" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
            {questoes.map((q, i) => (
              <button
                key={q.id}
                type="button"
                onClick={() => setIndex(i)}
                aria-current={i === index ? "step" : undefined}
                aria-label={"Questão " + (i + 1) + (answered(q) ? ", respondida" : "")}
                className={"flex h-10 min-w-[40px] shrink-0 items-center justify-center rounded-xl text-sm font-bold transition " + (i === index ? "bg-blue-600 text-white shadow" : answered(q) ? "bg-blue-100 text-blue-800" : "bg-white text-slate-600 ring-1 ring-slate-200")}
              >
                {i + 1}
              </button>
            ))}
          </nav>

          <article className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6" aria-live="polite">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-500">
              <span>Questão {index + 1} de {questoes.length} · {TYPE_LABEL[current.tipo]}{current.obrigatoria ? "" : " · opcional"}</span>
              <span className="rounded-lg bg-blue-50 px-2 py-1 font-bold text-blue-700">{formatScore(current.pontuacao)} pt</span>
            </div>
            <QuestionView key={current.id + String(answerKey)} question={current} answer={answers[current.id]} onAnswer={setAnswer} showKey={answerKey} />
            {a.permite_biblia && current.referencia_biblica && <div className="mt-4"><BibleReferenceChips text={current.referencia_biblica} /></div>}
          </article>

          <div className="sticky bottom-0 z-20 -mx-3 flex gap-2 border-t border-slate-200 bg-white/95 px-3 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
            <button type="button" disabled={index === 0} onClick={() => setIndex(i => i - 1)} className="inline-flex h-12 flex-1 items-center justify-center gap-1 rounded-xl bg-white text-sm font-semibold text-slate-700 ring-1 ring-slate-200 disabled:opacity-40"><ChevronLeft size={18} aria-hidden /> Anterior</button>
            <button type="button" disabled={index >= questoes.length - 1} onClick={() => setIndex(i => i + 1)} className="inline-flex h-12 flex-1 items-center justify-center gap-1 rounded-xl bg-blue-600 text-sm font-semibold text-white disabled:opacity-40">Próxima <ChevronRight size={18} aria-hidden /></button>
          </div>
        </>
      )}
    </div>
  );
}

function Info({ icon: Icon, label, value }: { icon: typeof Clock; label: string; value: string }) {
  return (
    <div className="rounded-xl bg-white/10 px-2 py-2">
      <Icon size={16} className="mx-auto text-blue-100" aria-hidden />
      <p className="mt-1 text-base font-extrabold">{value}</p>
      <p className="text-[11px] text-blue-100">{label}</p>
    </div>
  );
}

function QuestionView({ question: q, answer, onAnswer, showKey }: { question: Question | StudentQuestion; answer: Answer; onAnswer: (a: Answer) => void; showKey: boolean }) {
  const full = showKey && isFull(q) ? q : null;
  const correctIds = new Set(full?.alternativas.filter(a => a.correta).map(a => a.id) ?? []);
  const selected = Array.isArray(answer) ? answer : [];

  if (q.tipo === "LACUNAS") {
    const parts = q.enunciado.split(/_{3,}/);
    const values = (answer && typeof answer === "object" && !Array.isArray(answer) ? answer : {}) as Record<number, string>;
    return (
      <div className="mt-4 space-y-3">
        <p className="text-[16px] leading-[2.4] text-slate-900">
          {parts.map((part, i) => (
            <Fragment key={i}>
              {part}
              {i < parts.length - 1 && (
                <input
                  aria-label={"Lacuna " + (i + 1)}
                  value={values[i] ?? ""}
                  onChange={e => onAnswer({ ...values, [i]: e.target.value })}
                  className="mx-1 inline-block h-9 w-32 rounded-lg border-b-2 border-violet-400 bg-violet-50 px-2 text-center text-base font-semibold text-violet-900 outline-none focus:border-violet-600 focus:bg-white"
                />
              )}
            </Fragment>
          ))}
        </p>
        {full?.lacunas && (
          <ul className="space-y-1 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">
            {full.lacunas.respostas.map((r, i) => <li key={i}><span className="font-bold">Lacuna {i + 1}:</span> {r.join(" / ") || "—"}</li>)}
          </ul>
        )}
        <KeyExtra question={full} />
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-3">
      <p className="whitespace-pre-line text-[16px] font-medium leading-7 text-slate-900">{q.enunciado}</p>
      {q.tipo === "MULTIPLA_VARIAS" && <p className="text-xs font-semibold text-slate-500">Marque todas as alternativas corretas.</p>}
      {q.tipo === "DISCURSIVA" ? (
        <textarea aria-label="Sua resposta" rows={6} value={typeof answer === "string" ? answer : ""} onChange={e => onAnswer(e.target.value)} placeholder="Digite sua resposta" className="w-full rounded-xl border border-slate-200 px-3.5 py-3 text-base leading-6 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100" />
      ) : (
        <div role={q.tipo === "MULTIPLA_VARIAS" ? "group" : "radiogroup"} className={q.tipo === "VERDADEIRO_FALSO" ? "grid grid-cols-2 gap-2" : "space-y-2"}>
          {q.alternativas.map((alt, i) => {
            const on = selected.includes(alt.id);
            const correct = correctIds.has(alt.id);
            const multi = q.tipo === "MULTIPLA_VARIAS";
            return (
              <button
                key={alt.id}
                type="button"
                role={multi ? "checkbox" : "radio"}
                aria-checked={on}
                onClick={() => onAnswer(multi ? (on ? selected.filter(x => x !== alt.id) : [...selected, alt.id]) : [alt.id])}
                className={"flex min-h-[52px] w-full items-center gap-3 rounded-2xl border-2 px-3 py-2.5 text-left text-[15px] transition " + (correct ? "border-emerald-500 bg-emerald-50" : on ? "border-blue-500 bg-blue-50" : "border-slate-200 bg-white hover:border-slate-300") + (q.tipo === "VERDADEIRO_FALSO" ? " justify-center font-bold" : "")}
              >
                {q.tipo !== "VERDADEIRO_FALSO" && (
                  <span className={"flex h-8 w-8 shrink-0 items-center justify-center text-sm font-bold " + (multi ? "rounded-lg " : "rounded-full ") + (on ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-600")}>{on ? <Check size={16} aria-hidden /> : letter(i)}</span>
                )}
                <span className="min-w-0 flex-1">{alt.texto}</span>
                {correct && <span className="shrink-0 rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">Correta</span>}
              </button>
            );
          })}
        </div>
      )}
      <KeyExtra question={full} />
    </div>
  );
}

function KeyExtra({ question: q }: { question: Question | null }) {
  if (!q) return null;
  const items = [
    q.tipo === "MULTIPLA_VARIAS" && ["Correção", q.correcao_modo === "PROPORCIONAL" ? "Proporcional" : "Integral"],
    q.resposta_esperada && ["Resposta esperada", q.resposta_esperada],
    q.criterios_correcao && ["Critérios de correção", q.criterios_correcao],
    q.explicacao && ["Explicação", q.explicacao],
  ].filter(Boolean) as string[][];
  if (!items.length) return null;
  return (
    <dl className="space-y-1.5 rounded-xl bg-emerald-50/70 p-3 text-sm text-emerald-950">
      {items.map(([k, v]) => <div key={k}><dt className="inline font-bold">{k}: </dt><dd className="inline whitespace-pre-line">{v}</dd></div>)}
    </dl>
  );
}
