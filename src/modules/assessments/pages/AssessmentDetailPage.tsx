import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import {
  Archive, ArrowLeft, BookOpen, CalendarClock, Clock, Edit3, History, ListChecks, Loader2, PlayCircle, RefreshCcw, ShieldCheck, Shuffle, Target, Trophy, User,
} from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import { AssessmentService } from "../services/AssessmentService";
import type { Assessment, AssessmentEvent, StudentAssessment } from "../types";
import { ErrorBlock, LoadingBlock, StatusBadge } from "../components/shared";
import { formatDateTime, formatDuration, formatScore } from "../format";
import { QuestionsSection } from "../components/QuestionsSection";

const EVENT_LABEL: Record<string, string> = {
  CRIADA: "Avaliação criada", ATUALIZADA: "Configurações alteradas", ARQUIVADA: "Avaliação arquivada",
  QUESTAO_CRIADA: "Questão adicionada", QUESTAO_ATUALIZADA: "Questão editada", QUESTAO_DUPLICADA: "Questão duplicada",
  QUESTAO_EXCLUIDA: "Questão excluída", QUESTOES_REORDENADAS: "Questões reordenadas", QUESTOES_IMPORTADAS: "Questões importadas do banco",
  QUESTAO_ENVIADA_BANCO: "Questão enviada ao banco", PONTUACAO_DISTRIBUICAO: "Distribuição de pontos alterada",
};
const RESULT_LABEL = { IMEDIATA: "Imediatamente após o envio", APOS_ENCERRAMENTO: "Após o encerramento", MANUAL: "Quando o responsável publicar" };

export function AssessmentDetailPage() {
  const { id = "" } = useParams();
  const [data, setData] = useState<Assessment | StudentAssessment | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const load = useCallback(() => setRevision(r => r + 1), []);
  useEffect(() => {
    let active = true;
    AssessmentService.get(id)
      .then(d => { if (active) { setError(""); setData(d); } })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Não foi possível carregar."); });
    return () => { active = false; };
  }, [id, revision]);

  if (error) return <div className="space-y-4"><Back /><ErrorBlock message={error} /></div>;
  if (!data) return <LoadingBlock />;
  return "pode_editar" in data ? <ManagerView data={data} reload={load} /> : <StudentView data={data} />;
}

function Back() {
  return (
    <Link to="/avaliacoes" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700">
      <ArrowLeft size={18} aria-hidden /> Avaliações
    </Link>
  );
}

function Stat({ icon: Icon, label, value }: { icon: typeof Clock; label: string; value: ReactNode }) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm">
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500"><Icon size={14} aria-hidden /> {label}</p>
      <p className="mt-1 text-lg font-bold text-slate-900">{value}</p>
    </div>
  );
}

function ManagerView({ data, reload }: { data: Assessment; reload: () => void }) {
  const [events, setEvents] = useState<AssessmentEvent[] | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [eventsRevision, setEventsRevision] = useState(0);
  const { hash } = useLocation();
  const questionsChanged = useCallback(() => { reload(); setEventsRevision(r => r + 1); }, [reload]);
  const editable = data.pode_editar && (data.status === "RASCUNHO" || data.status === "AGENDADA");

  useEffect(() => { AssessmentService.events(data.id).then(setEvents).catch(() => setEvents([])); }, [data.id, data.versao, eventsRevision]);
  useEffect(() => { if (hash === "#questoes") document.getElementById("questoes")?.scrollIntoView(); }, [hash]);

  async function archive() {
    setBusy(true);
    try {
      await AssessmentService.archive(data.id, data.versao);
      toast.success("Avaliação arquivada.");
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível arquivar.");
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      <Back />
      <header className="rounded-2xl border border-slate-200/80 bg-gradient-to-br from-white to-blue-50/60 p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center gap-2"><StatusBadge status={data.status} /><span className="text-xs text-slate-500">Versão {data.versao}</span></div>
        <h1 className="mt-2 text-xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">{data.titulo}</h1>
        {data.descricao && <p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-600">{data.descricao}</p>}
        <p className="mt-3 text-sm text-slate-500">Classes: <span className="font-semibold text-slate-700">{data.classes.map(c => c.nome).join(", ") || "—"}</span></p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          {editable && (
            <Link to={"/avaliacoes/" + data.id + "/editar"} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700">
              <Edit3 size={18} aria-hidden /> Editar configurações
            </Link>
          )}
          {data.pode_editar && data.status !== "ARQUIVADA" && data.status !== "LIBERADA" && (
            <button onClick={() => setConfirm(true)} disabled={busy} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-white px-5 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-60">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Archive size={18} aria-hidden />} Arquivar
            </button>
          )}
          <button onClick={reload} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-slate-600 hover:bg-white">
            <RefreshCcw size={16} aria-hidden /> Atualizar
          </button>
        </div>
        {!data.pode_editar && <p className="mt-3 text-xs text-slate-500">Somente leitura: esta avaliação inclui classes fora da sua responsabilidade ou foi criada por outra pessoa.</p>}
      </header>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-4">
        <Stat icon={ListChecks} label="Questões" value={data.total_questoes} />
        <Stat icon={Clock} label="Duração" value={formatDuration(data.duracao_minutos)} />
        <Stat icon={Target} label="Nota mínima" value={formatScore(data.nota_minima) + " / " + formatScore(data.pontuacao_maxima)} />
        <Stat icon={RefreshCcw} label="Tentativas" value={data.tentativas_max} />
      </div>

      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
        <h2 className="mb-3 text-base font-bold text-slate-900">Configurações</h2>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          <Item icon={CalendarClock} label="Liberação" value={data.modo_liberacao === "AGENDADA" ? "Agendada para " + formatDateTime(data.libera_em) : "Manual" + (data.libera_em ? " (a partir de " + formatDateTime(data.libera_em) + ")" : "")} />
          <Item icon={CalendarClock} label="Encerramento" value={formatDateTime(data.encerra_em)} />
          <Item icon={Trophy} label="Resultado" value={RESULT_LABEL[data.exibicao_resultado]} />
          <Item icon={Shuffle} label="Embaralhamento" value={[data.embaralhar_questoes && "perguntas", data.embaralhar_alternativas && "alternativas"].filter(Boolean).join(" e ") || "Desativado"} />
          <Item icon={BookOpen} label="Leitor bíblico" value={data.permite_biblia ? "Permitido durante a avaliação" : "Bloqueado no aplicativo"} />
          <Item icon={User} label="Criada por" value={(data.criador_nome ?? "—") + " em " + formatDateTime(data.created_at)} />
        </dl>
      </section>

      <QuestionsSection assessmentId={data.id} onChanged={questionsChanged} />

      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
        <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-slate-900"><History size={18} className="text-blue-600" aria-hidden /> Histórico de alterações</h2>
        {!events ? <p className="text-sm text-slate-500">Carregando...</p> : events.length === 0 ? <p className="text-sm text-slate-500">Sem registros.</p> : (
          <ol className="space-y-3">
            {events.map(e => (
              <li key={e.id} className="flex gap-3 text-sm">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue-500" aria-hidden />
                <span>
                  <span className="font-semibold text-slate-800">{EVENT_LABEL[e.tipo] ?? e.tipo}</span>
                  <span className="text-slate-500"> · {e.pessoa_nome ?? "—"} · {formatDateTime(e.created_at)}</span>
                  {Array.isArray(e.detalhes.campos) && e.tipo === "ATUALIZADA" && e.detalhes.campos.length > 0 && (
                    <span className="block text-xs text-slate-500">Campos: {(e.detalhes.campos as string[]).join(", ")}</span>
                  )}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <ConfirmDialog
        open={confirm}
        title="Arquivar avaliação?"
        description="Ela sairá das listas ativas, mas nenhum dado será apagado. Você poderá consultá-la no histórico."
        confirmText="Arquivar"
        onConfirm={archive}
        onCancel={() => setConfirm(false)}
      />
    </div>
  );
}

function Item({ icon: Icon, label, value }: { icon: typeof Clock; label: string; value: ReactNode }) {
  return (
    <div className="flex gap-2.5">
      <Icon size={16} className="mt-0.5 shrink-0 text-slate-400" aria-hidden />
      <div><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt><dd className="text-slate-800">{value}</dd></div>
    </div>
  );
}

// Tela de apresentação antes de iniciar (seção 8). A realização em si chega na etapa do ambiente do aluno.
function StudentView({ data }: { data: StudentAssessment }) {
  const remaining = Math.max(0, data.tentativas_max - data.tentativas_usadas);
  return (
    <div className="mx-auto max-w-2xl space-y-4 sm:space-y-6">
      <Back />
      <header className="rounded-2xl border border-slate-200/80 bg-gradient-to-br from-blue-600 to-indigo-700 p-5 text-white shadow-md sm:p-7">
        <StatusBadge status={data.status} />
        <h1 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">{data.titulo}</h1>
        {data.professor && <p className="mt-1 text-sm text-blue-100">Professor(a) responsável: {data.professor}</p>}
      </header>
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
        <Stat icon={ListChecks} label="Questões" value={data.total_questoes} />
        <Stat icon={Clock} label="Tempo disponível" value={formatDuration(data.duracao_minutos)} />
        <Stat icon={Trophy} label="Pontuação máxima" value={formatScore(data.pontuacao_maxima)} />
        <Stat icon={RefreshCcw} label="Tentativas disponíveis" value={remaining + " de " + data.tentativas_max} />
      </div>
      {data.encerra_em && <p className="flex items-center gap-2 text-sm text-slate-600"><CalendarClock size={16} aria-hidden /> Disponível até {formatDateTime(data.encerra_em)}</p>}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
        <h2 className="mb-2 text-base font-bold text-slate-900">Instruções</h2>
        <p className="whitespace-pre-line text-sm leading-6 text-slate-700">{data.instrucoes || "Leia cada questão com atenção. O tempo começa a contar quando você iniciar e continua mesmo se o aplicativo for fechado."}</p>
        <p className="mt-3 flex items-start gap-2 text-xs text-slate-500"><ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden /> {data.permite_biblia ? "O leitor bíblico do aplicativo poderá ser consultado durante a avaliação." : "O leitor bíblico do aplicativo ficará indisponível durante a avaliação."}</p>
      </section>
      <div className="sticky bottom-0 z-20 -mx-3 border-t border-slate-200 bg-white/95 px-3 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
        <button disabled className="mx-auto flex h-12 w-full max-w-2xl items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 text-base font-semibold text-white opacity-60">
          <PlayCircle size={20} aria-hidden /> Iniciar avaliação
        </button>
        <p className="mt-1.5 text-center text-xs text-slate-500">A realização das avaliações pelo aplicativo será ativada em breve.</p>
      </div>
    </div>
  );
}
