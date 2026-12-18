import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { ArrowLeft, CalendarClock, ChevronRight, ClipboardList, Clock, FilePlus2, History, ListChecks } from "lucide-react";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { AssessmentService } from "../services/AssessmentService";
import type { Assessment, AssessmentStatus, StudentAssessment } from "../types";
import { ErrorBlock, LoadingBlock, StatusBadge } from "../components/shared";
import { formatDateTime, formatDuration } from "../format";
import { useAssessmentScope } from "../useAssessmentScope";

type Section = "disponiveis" | "historico";

const SECTIONS: Record<Section, { title: string; icon: typeof ClipboardList; staff: AssessmentStatus[]; student: AssessmentStatus[]; subtitle: string }> = {
  disponiveis: { title: "Avaliações disponíveis", icon: ClipboardList, staff: ["RASCUNHO", "AGENDADA", "LIBERADA"], student: ["LIBERADA"], subtitle: "Avaliações ativas sob sua responsabilidade." },
  historico: { title: "Histórico", icon: History, staff: ["ENCERRADA", "ARQUIVADA"], student: ["ENCERRADA"], subtitle: "Avaliações encerradas e arquivadas." },
};

export function AssessmentListPage() {
  const { secao } = useParams();
  const { scope, error } = useAssessmentScope();
  const [result, setResult] = useState<{ key: string; items: Array<Assessment | StudentAssessment> | null; error: string }>({ key: "", items: null, error: "" });
  const [filter, setFilter] = useState<AssessmentStatus | "TODAS">("TODAS");
  const section = SECTIONS[secao as Section];
  const manager = !!scope?.capacidades.gerenciar;
  const key = (secao ?? "") + (manager ? ":gestao" : ":aluno");

  useEffect(() => {
    if (!scope || !section) return;
    let active = true;
    AssessmentService.list(manager ? section.staff : section.student)
      .then(items => { if (active) setResult({ key, items, error: "" }); })
      .catch(e => { if (active) setResult({ key, items: null, error: e instanceof Error ? e.message : "Erro ao carregar." }); });
    return () => { active = false; };
  }, [scope, section, manager, key]);

  const current = result.key === key ? result : { items: null, error: "" };
  const items = current.items;
  const listError = current.error;

  if (!section) return <Navigate to="/avaliacoes" replace />;
  if (error) return <ErrorBlock message={error} />;
  if (!scope) return <LoadingBlock />;
  const statuses = manager ? section.staff : section.student;
  const visible = (items ?? []).filter(i => filter === "TODAS" || i.status === filter);

  return (
    <div className="space-y-4 sm:space-y-6">
      <Link to="/avaliacoes" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700">
        <ArrowLeft size={18} aria-hidden /> Avaliações
      </Link>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <PageHeader title={section.title} icon={section.icon} subtitle={manager ? section.subtitle : undefined} />
        {manager && scope.capacidades.criar && secao === "disponiveis" && (
          <Link to="/avaliacoes/nova" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700">
            <FilePlus2 size={18} aria-hidden /> Nova avaliação
          </Link>
        )}
      </div>

      {statuses.length > 1 && (
        <div role="tablist" aria-label="Filtrar por situação" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {(["TODAS", ...statuses] as const).map(s => (
            <button
              key={s}
              role="tab"
              aria-selected={filter === s}
              onClick={() => setFilter(s)}
              className={"h-10 shrink-0 rounded-full px-4 text-sm font-semibold transition " + (filter === s ? "bg-blue-600 text-white shadow-sm" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50")}
            >
              {s === "TODAS" ? "Todas" : <StatusLabel status={s} />}
            </button>
          ))}
        </div>
      )}

      {listError && <ErrorBlock message={listError} />}
      {!items && !listError && <LoadingBlock />}
      {items && visible.length === 0 && (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-12 text-center">
          <ListChecks className="mb-3 h-10 w-10 text-slate-300" aria-hidden />
          <p className="font-semibold text-slate-700">Nenhuma avaliação encontrada</p>
          <p className="mt-1 max-w-sm text-sm text-slate-500">{manager ? "Ajuste o filtro ou crie uma nova avaliação." : "Quando houver avaliações, elas aparecerão aqui."}</p>
        </div>
      )}

      <ul className="grid gap-3 lg:grid-cols-2">
        {visible.map(item => (
          <li key={item.id}>
            <Link to={"/avaliacoes/" + item.id} className="flex h-full flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition hover:border-blue-200 hover:shadow-md">
              <div className="flex items-start justify-between gap-3">
                <p className="font-bold leading-6 text-slate-900">{item.titulo}</p>
                <StatusBadge status={item.status} />
              </div>
              <p className="text-sm text-slate-500">
                {"classes" in item ? item.classes.map(c => c.nome).join(", ") || "Sem classe" : item.professor ? "Professor(a): " + item.professor : ""}
              </p>
              <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-slate-500">
                <span className="inline-flex items-center gap-1"><ListChecks size={14} aria-hidden /> {item.total_questoes} {item.total_questoes === 1 ? "questão" : "questões"}</span>
                <span className="inline-flex items-center gap-1"><Clock size={14} aria-hidden /> {formatDuration(item.duracao_minutos)}</span>
                {item.encerra_em && <span className="inline-flex items-center gap-1"><CalendarClock size={14} aria-hidden /> até {formatDateTime(item.encerra_em)}</span>}
                <ChevronRight className="ml-auto text-slate-400" size={18} aria-hidden />
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StatusLabel({ status }: { status: AssessmentStatus }) {
  return <>{{ RASCUNHO: "Rascunhos", AGENDADA: "Agendadas", LIBERADA: "Liberadas", ENCERRADA: "Encerradas", ARQUIVADA: "Arquivadas" }[status]}</>;
}
