import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { ArrowLeft, CalendarClock, CalendarDays, ClipboardList, Clock, FilePlus2, LayoutList, ListChecks, RefreshCcw, Search, User, Users } from "lucide-react";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { AssessmentService } from "../services/AssessmentService";
import type { Assessment, AssessmentScope, Situation, StudentAssessment } from "../types";
import { ErrorBlock, LoadingBlock, SituationBadge } from "../components/shared";
import { SITUATION_STYLE } from "../situation";
import { AssessmentActions } from "../components/lifecycle";
import { AssessmentCalendar, type CalendarItem } from "../components/AssessmentCalendar";
import { formatDuration } from "../format";
import { formatInZone } from "../timezone";
import { inputClass } from "../ui";
import { useAssessmentScope } from "../useAssessmentScope";

const ALL: Situation[] = ["RASCUNHO", "AGENDADA", "DISPONIVEL", "ENCERRADA", "CANCELADA", "ARQUIVADA"];
type Filter = "ATIVAS" | Situation;
const ACTIVE: Situation[] = ["RASCUNHO", "AGENDADA", "DISPONIVEL"];

export function AssessmentListPage() {
  const { secao } = useParams();
  const { scope, error } = useAssessmentScope();
  if (!["disponiveis", "historico", "calendario", "andamento"].includes(secao ?? "")) return <Navigate to="/avaliacoes" replace />;
  if (error) return <ErrorBlock message={error} />;
  if (!scope) return <LoadingBlock />;
  if (secao === "andamento") return <OngoingList manager={scope.capacidades.gerenciar} />;
  return scope.capacidades.gerenciar
    ? <ManagerList key={secao} scope={scope} initial={secao === "historico" ? "ENCERRADA" : "ATIVAS"} calendar={secao === "calendario"} />
    : <StudentList scope={scope} calendar={secao === "calendario"} />;
}

function Back() {
  return (
    <Link to="/avaliacoes" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700">
      <ArrowLeft size={18} aria-hidden /> Avaliações
    </Link>
  );
}

function useItems<T>(loader: () => Promise<T[]>) {
  const [state, setState] = useState<{ items: T[] | null; error: string; revision: number }>({ items: null, error: "", revision: 0 });
  const reload = useCallback(() => setState(s => ({ ...s, revision: s.revision + 1 })), []);
  useEffect(() => {
    let active = true;
    loader()
      .then(items => { if (active) setState(s => ({ ...s, items, error: "" })); })
      .catch(e => { if (active) setState(s => ({ ...s, error: e instanceof Error ? e.message : "Erro ao carregar." })); });
    return () => { active = false; };
  }, [loader, state.revision]);
  return { items: state.items, error: state.error, reload };
}

// Linha de data conforme a situação.
function whenLine(a: Assessment | StudentAssessment, tz: string) {
  const s = a.situacao;
  if (s === "AGENDADA") return "Libera " + formatInZone(a.libera_em, tz) + (a.encerra_em ? " · encerra " + formatInZone(a.encerra_em, tz) : "");
  if (s === "DISPONIVEL") return a.encerra_em ? "Disponível até " + formatInZone(a.encerra_em, tz) : "Disponível · encerramento manual";
  if (s === "ENCERRADA") return "Encerrada" + ("encerrada_em" in a && a.encerrada_em ? " em " + formatInZone(a.encerrada_em, tz) : a.encerra_em ? " em " + formatInZone(a.encerra_em, tz) : "");
  if (s === "CANCELADA") return "Cancelada" + ("cancelada_em" in a && a.cancelada_em ? " em " + formatInZone(a.cancelada_em, tz) : "");
  if (s === "RASCUNHO") return a.libera_em ? "Planejada para " + formatInZone(a.libera_em, tz) : "Rascunho em preparação";
  return "Arquivada";
}

function ViewToggle({ calendar, onChange }: { calendar: boolean; onChange: (v: boolean) => void }) {
  return (
    <div role="radiogroup" aria-label="Visualização" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:w-64">
      {[[false, "Lista", LayoutList], [true, "Calendário", CalendarDays]].map(([value, label, Icon]) => {
        const I = Icon as typeof LayoutList;
        return (
          <button key={label as string} type="button" role="radio" aria-checked={calendar === value} onClick={() => onChange(value as boolean)}
            className={"inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg text-sm font-semibold transition " + (calendar === value ? "bg-white text-blue-700 shadow-sm" : "text-slate-600")}>
            <I size={16} aria-hidden /> {label as string}
          </button>
        );
      })}
    </div>
  );
}

function ManagerList({ scope, initial, calendar: startCalendar }: { scope: AssessmentScope; initial: Filter; calendar: boolean }) {
  const loader = useCallback(() => AssessmentService.listBySituation(ALL).then(r => r as Assessment[]), []);
  const { items, error, reload } = useItems<Assessment>(loader);
  const [filter, setFilter] = useState<Filter>(initial);
  const [query, setQuery] = useState("");
  const [calendar, setCalendar] = useState(startCalendar);
  const tz = scope.fuso_horario;

  const counts = useMemo(() => {
    const c = Object.fromEntries(ALL.map(s => [s, 0])) as Record<Situation, number>;
    for (const i of items ?? []) c[i.situacao] = (c[i.situacao] ?? 0) + 1;
    return c;
  }, [items]);
  const visible = (items ?? [])
    .filter(i => (filter === "ATIVAS" ? ACTIVE.includes(i.situacao) : i.situacao === filter))
    .filter(i => !query.trim() || i.titulo.toLocaleLowerCase("pt-BR").includes(query.trim().toLocaleLowerCase("pt-BR")));
  const calendarItems: CalendarItem[] = (items ?? []).filter(i => i.situacao !== "ARQUIVADA" && i.situacao !== "CANCELADA").map(i => ({ id: i.id, titulo: i.titulo, situacao: i.situacao, libera_em: i.libera_em, encerra_em: i.encerra_em, subtitulo: i.classes.map(c => c.nome).join(", ") }));

  return (
    <div className="space-y-4 sm:space-y-5">
      <Back />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <PageHeader title="Gerenciar avaliações" icon={ClipboardList} subtitle="Publique, agende, acompanhe e encerre as avaliações sob sua responsabilidade." />
        {scope.capacidades.criar && (
          <Link to="/avaliacoes/nova" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700">
            <FilePlus2 size={18} aria-hidden /> Nova avaliação
          </Link>
        )}
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <ViewToggle calendar={calendar} onChange={setCalendar} />
        <button type="button" onClick={reload} className="inline-flex h-10 items-center gap-1.5 self-start rounded-xl px-3 text-sm font-semibold text-slate-600 hover:bg-white sm:ml-auto"><RefreshCcw size={16} aria-hidden /> Atualizar</button>
      </div>

      {error && <ErrorBlock message={error} />}
      {!items && !error && <LoadingBlock />}
      {items && calendar && <AssessmentCalendar items={calendarItems} timeZone={tz} now={scope.agora} />}
      {items && !calendar && (
        <>
          <div role="tablist" aria-label="Filtrar por situação" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
            {(["ATIVAS", ...ALL] as Filter[]).map(s => {
              const n = s === "ATIVAS" ? ACTIVE.reduce((t, x) => t + counts[x], 0) : counts[s];
              return (
                <button key={s} role="tab" aria-selected={filter === s} onClick={() => setFilter(s)}
                  className={"inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition " + (filter === s ? "bg-blue-600 text-white shadow-sm" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50")}>
                  {s === "ATIVAS" ? "Ativas" : SITUATION_STYLE[s].plural}
                  <span className={"rounded-full px-1.5 text-xs " + (filter === s ? "bg-white/20" : "bg-slate-100 text-slate-500")}>{n}</span>
                </button>
              );
            })}
          </div>
          <div className="relative">
            <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
            <input className={inputClass + " pl-10"} value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar pelo título" aria-label="Buscar pelo título" />
          </div>
          {visible.length === 0 ? (
            <Empty text={filter === "ATIVAS" ? "Ajuste o filtro ou crie uma nova avaliação." : "Nenhuma avaliação nesta situação."} />
          ) : (
            <ul className="grid gap-3 lg:grid-cols-2">
              {visible.map(item => (
                <li key={item.id} className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
                  <Link to={"/avaliacoes/" + item.id} className="group flex items-start justify-between gap-3">
                    <span className="font-bold leading-6 text-slate-900 group-hover:text-blue-700">{item.titulo}</span>
                    <SituationBadge situation={item.situacao} />
                  </Link>
                  <p className="flex items-center gap-1.5 text-sm text-slate-500"><Users size={14} aria-hidden /> {item.classes.map(c => c.nome).join(", ") || "Sem classe"}</p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-slate-500">
                    <span className="inline-flex items-center gap-1"><CalendarClock size={14} aria-hidden /> {whenLine(item, tz)}</span>
                    <span className="inline-flex items-center gap-1"><ListChecks size={14} aria-hidden /> {item.total_questoes} {item.total_questoes === 1 ? "questão" : "questões"}</span>
                    <span className="inline-flex items-center gap-1"><Clock size={14} aria-hidden /> {formatDuration(item.duracao_minutos)}</span>
                  </div>
                  {item.acoes.length > 1 && (
                    <div className="mt-auto border-t border-slate-100 pt-3">
                      <AssessmentActions data={{ ...item, fuso_horario: tz }} onDone={reload} compact />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-10 text-center">
      <ListChecks className="mb-3 h-10 w-10 text-slate-300" aria-hidden />
      <p className="font-semibold text-slate-700">Nenhuma avaliação encontrada</p>
      <p className="mt-1 max-w-sm text-sm text-slate-500">{text}</p>
    </div>
  );
}

// Área do aluno: disponíveis, próximas e encerradas. Nunca recebe questões ou gabarito.
function StudentList({ scope, calendar }: { scope: AssessmentScope; calendar: boolean }) {
  const loader = useCallback(() => AssessmentService.list().then(r => r as StudentAssessment[]), []);
  const { items, error } = useItems<StudentAssessment>(loader);
  const tz = scope.fuso_horario;
  const groups: Array<{ key: Situation; title: string; empty: string }> = [
    { key: "DISPONIVEL", title: "Disponíveis agora", empty: "Nenhuma avaliação disponível no momento." },
    { key: "AGENDADA", title: "Próximas", empty: "Nenhuma avaliação agendada." },
    { key: "ENCERRADA", title: "Encerradas", empty: "Nenhuma avaliação encerrada." },
  ];
  return (
    <div className="space-y-5">
      <Back />
      <PageHeader title={calendar ? "Calendário de avaliações" : "Minhas avaliações"} icon={calendar ? CalendarDays : ClipboardList} />
      {error && <ErrorBlock message={error} />}
      {!items && !error && <LoadingBlock />}
      {items && calendar && <AssessmentCalendar items={items.map(i => ({ id: i.id, titulo: i.titulo, situacao: i.situacao, libera_em: i.libera_em, encerra_em: i.encerra_em, subtitulo: i.professor ?? undefined }))} timeZone={tz} now={scope.agora} />}
      {items && !calendar && groups.map(g => {
        const list = items.filter(i => i.situacao === g.key);
        return (
          <section key={g.key} aria-labelledby={"grupo-" + g.key} className="space-y-2.5">
            <h2 id={"grupo-" + g.key} className="flex items-center gap-2 text-base font-bold text-slate-900">{g.title} <span className="rounded-full bg-slate-100 px-2 text-xs font-semibold text-slate-500">{list.length}</span></h2>
            {list.length === 0 ? <p className="rounded-2xl border border-dashed border-slate-200 bg-white p-4 text-sm text-slate-500">{g.empty}</p> : (
              <ul className="grid gap-2.5 lg:grid-cols-2">
                {list.map(i => (
                  <li key={i.id}>
                    <Link to={"/avaliacoes/" + i.id} className={"flex h-full flex-col gap-2 rounded-2xl border bg-white p-4 shadow-sm transition hover:shadow-md " + (g.key === "DISPONIVEL" ? "border-emerald-200" : "border-slate-200/80")}>
                      <div className="flex items-start justify-between gap-3"><p className="font-bold leading-6 text-slate-900">{i.titulo}</p><SituationBadge situation={i.situacao} /></div>
                      <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-slate-500">
                        {i.professor && <span className="inline-flex items-center gap-1"><User size={14} aria-hidden /> {i.professor}</span>}
                        {i.classe && <span className="inline-flex items-center gap-1"><Users size={14} aria-hidden /> {i.classe}</span>}
                      </p>
                      <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium text-slate-500">
                        <span className="inline-flex items-center gap-1"><CalendarClock size={14} aria-hidden /> {whenLine(i, tz)}</span>
                        <span className="inline-flex items-center gap-1"><Clock size={14} aria-hidden /> {formatDuration(i.duracao_minutos)}</span>
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}


function OngoingList({ manager }: { manager: boolean }) {
  const loader = useCallback(() => AssessmentService.listInProgress(), []);
  const { items, error, reload } = useItems<Assessment | StudentAssessment>(loader);
  return (
    <div className="space-y-4">
      <Back />
      <PageHeader title="Avaliações em andamento" icon={Clock} subtitle={manager ? "Acompanhe avaliações com tentativas abertas." : "Retome sua tentativa sem reiniciar o tempo."} />
      <button type="button" onClick={reload} className="inline-flex min-h-11 items-center gap-2 rounded-xl border bg-white px-4 text-sm font-semibold"><RefreshCcw size={16} /> Atualizar</button>
      {error && <ErrorBlock message={error} />}
      {!items && !error && <LoadingBlock />}
      {items && !items.length && <Empty text="Nenhuma tentativa em andamento." />}
      {items && !!items.length && <ul className="grid gap-3 sm:grid-cols-2">{items.map(a =>
        <li key={a.id}><Link className="block rounded-2xl border border-slate-200 bg-white p-4 shadow-sm" to={"/avaliacoes/" + a.id}>
          <div className="flex flex-wrap items-center justify-between gap-2"><strong>{a.titulo}</strong><SituationBadge situation={a.situacao} /></div>
          <p className="mt-2 text-sm text-slate-600">{("pode_editar" in a) ? (a.tentativas_em_andamento ?? 0) + " tentativa(s) em andamento" : "Continuar avaliação"}</p>
        </Link></li>)}</ul>}
    </div>
  );
}
