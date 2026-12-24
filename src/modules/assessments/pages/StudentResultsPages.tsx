import { useEffect, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Award, BarChart3, CalendarClock, ChevronRight, Hourglass, MessageSquareText, PartyPopper, Sprout } from "lucide-react";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { ErrorBlock, LoadingBlock } from "../components/shared";
import { AnswerView, ItemBadge } from "../components/grading";
import { BibleReferenceChips } from "../components/BibleReference";
import { formatDateTime } from "../format";
import { useAssessmentScope } from "../useAssessmentScope";
import { GradingService, errorText, formatNumber, formatPercent, type StudentResult, type StudentResultSummary } from "../grading";

const WAITING: Record<string, { title: string; text: string }> = {
  SEM_ENTREGA: { title: "Nenhuma entrega", text: "Você ainda não entregou esta avaliação." },
  EM_CORRECAO: { title: "Em correção", text: "Suas respostas foram recebidas. Algumas questões estão sendo corrigidas pelo professor." },
  AGUARDANDO_DIVULGACAO: { title: "Aguardando divulgação", text: "A correção foi concluída. O resultado aparecerá aqui quando for divulgado." },
};

// Lista de resultados do aluno. Responsáveis são levados à central de correção.
export function StudentResultsListPage() {
  const { scope, error } = useAssessmentScope();
  const [items, setItems] = useState<StudentResultSummary[] | null>(null);
  const [listError, setListError] = useState("");
  const student = scope && !scope.capacidades.gerenciar;
  useEffect(() => {
    if (!student) return;
    GradingService.studentResults().then(setItems).catch(e => setListError(errorText(e)));
  }, [student]);
  if (error) return <ErrorBlock message={error} />;
  if (!scope) return <LoadingBlock />;
  if (scope.capacidades.gerenciar) return <Navigate to="/avaliacoes/correcoes?situacao=CORRIGIDA" replace />;
  return (
    <div className="space-y-4">
      <Link to="/avaliacoes" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700"><ArrowLeft size={18} aria-hidden /> Avaliações</Link>
      <PageHeader title="Meus resultados" icon={BarChart3} subtitle="Acompanhe suas notas e o retorno do professor." />
      {listError && <ErrorBlock message={listError} />}
      {!items && !listError && <LoadingBlock />}
      {items && !items.length && <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">Quando você entregar uma avaliação, o resultado aparecerá aqui.</div>}
      {items && !!items.length && (
        <ul className="grid gap-3 sm:grid-cols-2">
          {items.map(r => (
            <li key={r.id}>
              <Link to={"/avaliacoes/" + r.id + "/resultado"} className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm hover:border-blue-300">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-slate-900">{r.titulo}</p>
                  <p className="text-xs text-slate-500">Entregue em {formatDateTime(r.entregue_em)}</p>
                  <p className="mt-1 text-sm text-slate-700">{r.divulgado ? (r.aprovado === undefined ? "Resultado disponível" : r.aprovado ? "Aprovado" : "Abaixo da nota mínima") : r.divulgacao_prevista ? "Divulgação prevista para " + formatDateTime(r.divulgacao_prevista) : WAITING[r.situacao_resultado]?.title}</p>
                </div>
                {r.nota !== undefined && <p className="text-2xl font-extrabold tabular-nums text-slate-900">{formatNumber(r.nota)}<span className="text-sm font-semibold text-slate-400">/{formatNumber(r.escala)}</span></p>}
                <ChevronRight size={18} className="text-slate-400" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function StudentResultPage() {
  const { id = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const tentativa = params.get("tentativa") ?? undefined;
  const [data, setData] = useState<StudentResult | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    GradingService.studentResult(id, tentativa).then(d => { if (active) { setData(d); setError(""); } }).catch(e => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [id, tentativa]);

  const back = <Link to="/avaliacoes/resultados" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700"><ArrowLeft size={18} aria-hidden /> Meus resultados</Link>;
  if (error) return <div className="space-y-4">{back}<ErrorBlock message={error} /></div>;
  if (!data) return <LoadingBlock label="Carregando resultado..." />;
  const r = data.resultado, ex = data.exibe;

  return (
    <div className="space-y-4 sm:space-y-5">
      {back}
      <PageHeader title={data.avaliacao.titulo} icon={Award} subtitle="Resultado da avaliação" />

      {!data.divulgado && (
        <section className="flex gap-3 rounded-2xl border border-blue-100 bg-blue-50/60 p-4 text-sm text-slate-700">
          {data.divulgacao_prevista ? <CalendarClock className="mt-0.5 shrink-0 text-blue-600" size={20} aria-hidden /> : <Hourglass className="mt-0.5 shrink-0 text-blue-600" size={20} aria-hidden />}
          <div>
            <p className="font-semibold text-slate-900">{WAITING[data.situacao_resultado]?.title ?? "Resultado indisponível"}</p>
            <p>{WAITING[data.situacao_resultado]?.text}{data.divulgacao_prevista ? " Divulgação prevista para " + formatDateTime(data.divulgacao_prevista) + "." : ""}</p>
          </div>
        </section>
      )}

      {data.divulgado && r && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center gap-4">
            {r.nota !== undefined && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Nota</p>
                <p className="text-4xl font-extrabold tabular-nums text-slate-900">{formatNumber(r.nota)}<span className="text-lg font-semibold text-slate-400"> / {formatNumber(data.avaliacao.escala)}</span></p>
                <p className="text-sm text-slate-600">Aproveitamento de {formatPercent(r.percentual)}</p>
              </div>
            )}
            {r.aprovado !== undefined && (
              <div className={"flex min-w-[240px] flex-1 basis-full items-start gap-3 rounded-xl p-3 sm:basis-0 " + (r.aprovado ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900")}>
                {r.aprovado ? <PartyPopper size={22} className="mt-0.5 shrink-0" aria-hidden /> : <Sprout size={22} className="mt-0.5 shrink-0" aria-hidden />}
                <p className="text-sm">{r.aprovado
                  ? "Parabéns! Você alcançou a nota mínima" + (data.avaliacao.nota_minima !== undefined ? " (" + formatNumber(data.avaliacao.nota_minima) + ")" : "") + ". Continue firme nos estudos da Palavra."
                  : "Desta vez a nota ficou abaixo da mínima" + (data.avaliacao.nota_minima !== undefined ? " (" + formatNumber(data.avaliacao.nota_minima) + ")" : "") + ". Revise os pontos abaixo com calma: cada estudo é uma oportunidade de crescer."}</p>
              </div>
            )}
          </div>
          {data.tentativa_detalhada && ex.nota && (
            <dl className="mt-4 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              {[["Corretas", data.tentativa_detalhada.acertos], ["Parcialmente corretas", data.tentativa_detalhada.parciais], ["Incorretas", data.tentativa_detalhada.erros], ["Não respondidas", data.tentativa_detalhada.nao_respondidas]].map(([l, v]) => (
                <div key={l as string} className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">{l}</dt><dd className="text-lg font-bold text-slate-900">{v as number}</dd></div>
              ))}
            </dl>
          )}
          {r.tentativas > 1 && <p className="mt-3 text-xs text-slate-500">Nota calculada a partir de {r.tentativas} tentativas ({data.avaliacao.politica_nota === "MEDIA" ? "média das tentativas" : data.avaliacao.politica_nota === "ULTIMA" ? "última tentativa" : "maior nota"}).</p>}
        </section>
      )}

      {data.tentativas.length > 0 && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
          <h2 className="mb-2 text-sm font-bold text-slate-900">Histórico de tentativas</h2>
          <ul className="divide-y divide-slate-100">
            {data.tentativas.map(t => {
              const selected = data.tentativa_detalhada?.id === t.id;
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                  <span className="whitespace-nowrap font-semibold text-slate-900">Tentativa {t.numero}</span>
                  <span className="text-slate-500">{formatDateTime(t.finalizada_em)}{t.status === "EXPIRADA" ? " · entregue ao fim do tempo" : t.status === "ANULADA" ? " · anulada" : ""}</span>
                  {t.considerada && <span className="whitespace-nowrap rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">considerada</span>}
                  <span className="ml-auto whitespace-nowrap font-bold tabular-nums">{t.nota !== undefined && t.nota !== null ? formatNumber(t.nota) : ""}</span>
                  {data.divulgado && ex.nota && !selected && t.status !== "ANULADA" && <button type="button" className="text-xs font-semibold text-blue-700 hover:underline" onClick={() => setParams({ tentativa: t.id }, { replace: true })}>Ver</button>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {data.questoes && (
        <section className="space-y-3" aria-label="Desempenho por questão">
          <h2 className="text-base font-bold text-slate-900">Desempenho por questão{data.tentativa_detalhada ? " · tentativa " + data.tentativa_detalhada.numero : ""}</h2>
          {data.questoes.map(q => (
            <article key={q.id} className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
              <header className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-bold text-slate-900">Questão {q.numero}</h3>
                {q.situacao && <ItemBadge state={q.situacao} />}
                {q.pontuacao !== undefined && <span className="ml-auto text-sm font-semibold tabular-nums text-slate-700">{formatNumber(q.pontuacao)} / {formatNumber(q.maximo)}</span>}
              </header>
              <p className="whitespace-pre-line text-sm leading-6 text-slate-800">{q.enunciado}</p>
              {(ex.respostas_aluno || ex.gabarito) && <AnswerView tipo={q.tipo} answer={q.resposta} alternatives={q.alternativas} showAnswer={ex.respostas_aluno} showCorrect={ex.gabarito} accepted={q.respostas_aceitas} />}
              {q.resposta_esperada && <p className="rounded-xl bg-emerald-50/60 p-3 text-sm text-slate-800"><strong className="block text-xs uppercase tracking-wide text-emerald-800">Resposta esperada</strong>{q.resposta_esperada}</p>}
              {q.feedback && <p className="flex gap-2 rounded-xl bg-indigo-50/70 p-3 text-sm text-slate-800"><MessageSquareText size={16} className="mt-0.5 shrink-0 text-indigo-600" aria-hidden /><span><strong className="block text-xs uppercase tracking-wide text-indigo-800">Comentário do professor</strong>{q.feedback}</span></p>}
              {q.explicacao && <p className="rounded-xl bg-amber-50/60 p-3 text-sm text-slate-800"><strong className="block text-xs uppercase tracking-wide text-amber-800">Explicação</strong>{q.explicacao}</p>}
              {q.referencia_biblica && <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">Para estudar: <BibleReferenceChips text={q.referencia_biblica} compact /></div>}
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
