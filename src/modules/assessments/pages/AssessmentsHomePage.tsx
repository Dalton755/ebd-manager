import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity, Award, BarChart3, Bell, CalendarDays, ChevronRight, ClipboardList, FilePlus2, FileUp, History, Library, Lightbulb, ListChecks, PenLine, PlayCircle, Trophy,
  type LucideIcon,
} from "lucide-react";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { AssessmentService } from "../services/AssessmentService";
import type { Assessment, MenuKey, StudentAssessment } from "../types";
import { ErrorBlock, LoadingBlock, SituationBadge } from "../components/shared";
import { formatInZone } from "../timezone";
import { useAssessmentScope } from "../useAssessmentScope";

// Missões já entregues: os demais itens aparecem identificados como "Em breve".
export const DELIVERED_MISSION = 8;

const CARDS: Record<MenuKey, { icon: LucideIcon; to: string; staff: string; student?: string; tone: string; staffTitle?: string }> = {
  nova: { icon: FilePlus2, to: "/avaliacoes/nova", staff: "Crie uma avaliação e defina classes, prazos e regras.", tone: "from-blue-600 to-indigo-600 text-white" },
  importar: { icon: FileUp, to: "/avaliacoes/importar", staff: "Transforme PDF, DOCX ou Google Docs em questões revisáveis.", tone: "bg-sky-50 text-sky-700" },
  banco: { icon: Library, to: "/avaliacoes/banco", staff: "Reutilize questões de avaliações anteriores da sua igreja.", tone: "bg-violet-50 text-violet-700" },
  disponiveis: { icon: ClipboardList, to: "/avaliacoes/lista/disponiveis", staffTitle: "Gerenciar avaliações", staff: "Publique, agende, libere, encerre e consulte o histórico.", student: "Disponíveis, próximas e encerradas.", tone: "bg-emerald-50 text-emerald-700" },
  calendario: { icon: CalendarDays, to: "/avaliacoes/lista/calendario", staff: "Liberações e encerramentos do mês.", student: "Datas das suas avaliações.", tone: "bg-indigo-50 text-indigo-700" },
  andamento: { icon: PlayCircle, to: "/avaliacoes/lista/andamento", staff: "Acompanhe quem já iniciou e quem concluiu.", student: "Retome uma avaliação iniciada.", tone: "bg-amber-50 text-amber-700" },
  correcoes: { icon: PenLine, to: "/avaliacoes/correcoes", staffTitle: "Central de correção", staff: "Corrija discursivas, revise notas e acompanhe a divulgação.", tone: "bg-rose-50 text-rose-700" },
  resultados: { icon: BarChart3, to: "/avaliacoes/resultados", staff: "Resultados corrigidos, aprovação e médias de aproveitamento.", student: "Suas notas e o retorno do professor, quando divulgados.", tone: "bg-cyan-50 text-cyan-700" },
  analises: { icon: Lightbulb, to: "/avaliacoes/analises", staff: "Indicadores, classes, perfil de cada aluno, questões e relatórios.", tone: "bg-teal-50 text-teal-700" },
  ranking: { icon: Trophy, to: "/avaliacoes/ranking", staff: "Classificação por avaliação, classe, trimestre ou período, com pódio.", student: "Sua posição entre os participantes, quando liberada.", tone: "bg-yellow-50 text-yellow-700" },
  notificacoes: { icon: Bell, to: "/notificacoes", staff: "Avisos de entregas, correções pendentes e resumos, com suas preferências.", student: "Avisos de novas avaliações, prazos e resultados.", tone: "bg-orange-50 text-orange-700" },
  automacoes: { icon: Activity, to: "/avaliacoes/automacoes", staff: "Lembretes, exportação por professores e diagnóstico do motor automático.", tone: "bg-lime-50 text-lime-700" },
  historico: { icon: History, to: "/avaliacoes/lista/historico", staff: "Avaliações encerradas, canceladas e arquivadas.", student: "Avaliações encerradas.", tone: "bg-slate-100 text-slate-700" },
};

export function AssessmentsHomePage() {
  const { scope, error } = useAssessmentScope();
  const [items, setItems] = useState<Array<Assessment | StudentAssessment>>([]);
  const [listError, setListError] = useState("");

  useEffect(() => {
    if (!scope) return;
    AssessmentService.list().then(setItems).catch(e => setListError(e instanceof Error ? e.message : "Erro ao carregar avaliações."));
  }, [scope]);

  const counts = useMemo(() => {
    const by = (s: string) => items.filter(i => i.situacao === s).length;
    return { rascunho: by("RASCUNHO"), agendada: by("AGENDADA"), liberada: by("DISPONIVEL"), encerrada: by("ENCERRADA") };
  }, [items]);

  if (error) return <ErrorBlock message={error} />;
  if (!scope) return <LoadingBlock label="Carregando avaliações..." />;
  const manager = scope.capacidades.gerenciar;

  return (
    <div className="space-y-5 sm:space-y-7">
      <PageHeader
        title="Avaliações"
        icon={Award}
        subtitle={manager ? "Crie, libere, acompanhe e corrija avaliações bíblicas das suas classes." : "Responda às avaliações da sua classe e acompanhe seus resultados."}
      />

      {manager && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-4">
          {[
            ["Rascunhos", counts.rascunho, "text-slate-700"],
            ["Agendadas", counts.agendada, "text-amber-700"],
            ["Disponíveis", counts.liberada, "text-emerald-700"],
            ["Encerradas", counts.encerrada, "text-blue-700"],
          ].map(([label, value, color]) => (
            <div key={label as string} className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm sm:p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
              <p className={"mt-1 text-2xl font-extrabold sm:text-3xl " + color}>{value as number}</p>
            </div>
          ))}
        </div>
      )}

      <nav aria-label="Menu de avaliações" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {scope.menu.map(item => {
          const card = CARDS[item.chave];
          const available = item.missao <= DELIVERED_MISSION;
          const description = (!manager && card.student) || card.staff;
          const Icon = card.icon;
          const primary = item.chave === "nova";
          const content = (
            <>
              <span className={"flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl " + (primary ? "bg-white/15 text-white" : card.tone)}>
                <Icon size={24} aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className={"text-base font-bold " + (primary ? "text-white" : "text-slate-900")}>{(manager && card.staffTitle) || item.titulo}</span>
                  {!available && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">Em breve</span>}
                </span>
                <span className={"mt-0.5 block text-sm leading-5 " + (primary ? "text-blue-50" : "text-slate-500")}>{description}</span>
              </span>
              {available && <ChevronRight className={primary ? "text-white/80" : "text-slate-400"} size={20} aria-hidden />}
            </>
          );
          const base = "flex min-h-[88px] items-center gap-4 rounded-2xl border p-4 text-left transition";
          return available ? (
            <Link
              key={item.chave}
              to={card.to}
              className={base + " " + (primary
                ? "border-transparent bg-gradient-to-br shadow-md shadow-blue-600/20 hover:shadow-lg focus-visible:ring-4 focus-visible:ring-blue-200 " + card.tone
                : "border-slate-200/80 bg-white shadow-sm hover:border-blue-200 hover:shadow-md focus-visible:ring-4 focus-visible:ring-blue-100")}
            >
              {content}
            </Link>
          ) : (
            <div key={item.chave} aria-disabled="true" className={base + " cursor-not-allowed border-dashed border-slate-200 bg-slate-50/60 opacity-80"}>
              {content}
            </div>
          );
        })}
      </nav>

      <section aria-labelledby="recentes" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="recentes" className="text-lg font-bold text-slate-900">{manager ? "Atualizadas recentemente" : "Disponíveis para você"}</h2>
          <Link to="/avaliacoes/lista/disponiveis" className="text-sm font-semibold text-blue-700 hover:underline">Ver todas</Link>
        </div>
        {listError && <ErrorBlock message={listError} />}
        {!listError && items.length === 0 && (
          <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-10 text-center">
            <ListChecks className="mb-3 h-10 w-10 text-slate-300" aria-hidden />
            <p className="font-semibold text-slate-700">{manager ? "Nenhuma avaliação criada ainda" : "Nenhuma avaliação liberada no momento"}</p>
            <p className="mt-1 max-w-sm text-sm text-slate-500">{manager ? "Use “Nova avaliação” para começar." : "Quando o professor liberar uma avaliação, ela aparecerá aqui."}</p>
          </div>
        )}
        <ul className="space-y-2.5">
          {items.slice(0, 5).map(item => (
            <li key={item.id}>
              <Link to={"/avaliacoes/" + item.id} className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm transition hover:border-blue-200 hover:shadow-md">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate font-semibold text-slate-900">{item.titulo}</p>
                    <SituationBadge situation={item.situacao} />
                  </div>
                  <p className="mt-0.5 truncate text-sm text-slate-500">
                    {"classes" in item ? item.classes.map(c => c.nome).join(", ") : item.professor ?? ""}
                    {item.situacao === "AGENDADA" ? " · libera " + formatInZone(item.libera_em, scope.fuso_horario) : item.encerra_em && item.situacao === "DISPONIVEL" ? " · encerra " + formatInZone(item.encerra_em, scope.fuso_horario) : ""}
                  </p>
                </div>
                <ChevronRight className="shrink-0 text-slate-400" size={18} aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
