import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import {
  ArrowLeft, BarChart3, BookOpen, CalendarClock, Clock, Eye, Fingerprint, History, ListChecks, PenLine, RefreshCcw, Send, ShieldCheck, Shuffle, Target, Trophy, User, Users,
} from "lucide-react";
import { AssessmentService } from "../services/AssessmentService";
import type { Assessment, AssessmentEvent, StudentAssessment } from "../types";
import { ErrorBlock, LoadingBlock, SituationBadge } from "../components/shared";
import { formatDuration, formatScore } from "../format";
import { StudentAttempt } from "../components/StudentAttempt";
import { QuestionsSection } from "../components/QuestionsSection";
import { AssessmentActions } from "../components/lifecycle";
import { DEFAULT_TIME_ZONE, formatInZone, zoneLabel } from "../timezone";

const EVENT_LABEL: Record<string, string> = {
  CRIADA: "Avaliação criada", ATUALIZADA: "Configurações alteradas", ARQUIVADA: "Avaliação arquivada",
  QUESTAO_CRIADA: "Questão adicionada", QUESTAO_ATUALIZADA: "Questão editada", QUESTAO_DUPLICADA: "Questão duplicada",
  QUESTAO_EXCLUIDA: "Questão excluída", QUESTOES_REORDENADAS: "Questões reordenadas", QUESTOES_IMPORTADAS: "Questões importadas do banco",
  QUESTAO_ENVIADA_BANCO: "Questão enviada ao banco", PONTUACAO_DISTRIBUICAO: "Distribuição de pontos alterada",
  PUBLICADA_IMEDIATA: "Publicada com liberação imediata", PUBLICADA_AGENDADA: "Publicada com liberação agendada", REAGENDADA: "Reagendada",
  ENCERRAMENTO_REAGENDADO: "Encerramento alterado", LIBERADA_MANUALMENTE: "Liberada manualmente", LIBERADA_AUTOMATICAMENTE: "Liberada no horário agendado",
  AGENDAMENTO_CANCELADO: "Agendamento cancelado (voltou a rascunho)", ENCERRADA_MANUALMENTE: "Encerrada manualmente", ENCERRADA_AUTOMATICAMENTE: "Encerrada no horário previsto",
  CANCELADA: "Avaliação cancelada", DUPLICADA: "Criada como cópia", DUPLICADA_PARA: "Duplicada", IMPORTACAO_CONCLUIDA: "Questões importadas de documento",
};
const RESULT_LABEL = { IMEDIATA: "Imediatamente após a correção", APOS_ENCERRAMENTO: "Após o encerramento", MANUAL: "Quando o professor liberar" };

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
  const [eventsRevision, setEventsRevision] = useState(0);
  const { hash } = useLocation();
  const questionsChanged = useCallback(() => { reload(); setEventsRevision(r => r + 1); }, [reload]);
  const tz = data.fuso_horario ?? DEFAULT_TIME_ZONE;
  const fmt = (iso: string | null) => formatInZone(iso, tz);

  useEffect(() => { AssessmentService.events(data.id).then(setEvents).catch(() => setEvents([])); }, [data.id, data.versao, eventsRevision]);
  useEffect(() => { if (hash) document.getElementById(hash.slice(1))?.scrollIntoView(); }, [hash, events]);

  const timeline: Array<[string, string]> = [];
  if (data.situacao === "RASCUNHO") timeline.push(["Liberação", data.modo_liberacao === "AGENDADA" ? "Agendada para " + fmt(data.libera_em) : "Ao publicar"]);
  else timeline.push(["Liberação", data.liberada_em ? fmt(data.liberada_em) : "Agendada para " + fmt(data.libera_em)]);
  timeline.push(["Encerramento", data.encerrada_em ? fmt(data.encerrada_em) + (data.encerramento_modo === "MANUAL" ? " (manual)" : "") : data.encerra_em ? fmt(data.encerra_em) : "Manual"]);
  if (data.cancelada_em) timeline.push(["Cancelada", fmt(data.cancelada_em) + (data.motivo_cancelamento ? " · " + data.motivo_cancelamento : "")]);

  return (
    <div className="space-y-4 sm:space-y-6">
      <Back />
      <header className="rounded-2xl border border-slate-200/80 bg-gradient-to-br from-white to-blue-50/60 p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center gap-2"><SituationBadge situation={data.situacao} /><span className="text-xs text-slate-500">Versão {data.versao}</span></div>
        <h1 className="mt-2 text-xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">{data.titulo}</h1>
        {data.descricao && <p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-600">{data.descricao}</p>}
        <dl className="mt-3 grid gap-1.5 text-sm text-slate-500 sm:grid-cols-2">
          {timeline.map(([k, v]) => <div key={k}><dt className="inline">{k}: </dt><dd className="inline font-semibold text-slate-700">{v}</dd></div>)}
        </dl>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <AssessmentActions data={data} onDone={questionsChanged} compact />
          <button onClick={reload} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-slate-600 hover:bg-white">
            <RefreshCcw size={16} aria-hidden /> Atualizar
          </button>
        </div>
        {!data.pode_editar && <p className="mt-3 text-xs text-slate-500">Somente leitura: esta avaliação inclui classes fora da sua responsabilidade ou foi criada por outra pessoa.</p>}
        {data.pode_editar && data.situacao === "RASCUNHO" && <p className="mt-3 text-xs text-slate-500">Quando estiver pronta, use <strong>Publicar</strong>: as pendências são conferidas e você confirma o resumo antes de liberar.</p>}
      </header>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-4">
        <Stat icon={ListChecks} label="Questões" value={data.total_questoes} />
        <Stat icon={Users} label="Alunos elegíveis" value={data.alunos_elegiveis ?? "—"} />
        <Stat icon={Target} label="Nota mínima" value={formatScore(data.nota_minima) + " / " + formatScore(data.pontuacao_maxima)} />
        <Stat icon={Clock} label="Duração" value={formatDuration(data.duracao_minutos)} />
      </div>

      {data.versao_publicada && (
        <nav aria-label="Correção e resultados" className="flex flex-wrap gap-2">
          <Link to={"/avaliacoes/correcoes?avaliacao_id=" + data.id} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"><PenLine size={16} aria-hidden /> Corrigir entregas</Link>
          <Link to={"/avaliacoes/" + data.id + "/resultados"} className="inline-flex h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"><BarChart3 size={16} aria-hidden /> Resultados e divulgação</Link>
        </nav>
      )}
      {data.versao_publicada && (
        <section className="flex gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 text-sm text-emerald-900">
          <Fingerprint className="h-5 w-5 shrink-0" aria-hidden />
          <p>Versão publicada nº {data.versao_publicada.numero}, congelada em {fmt(data.versao_publicada.created_at)}. Código de integridade <code className="rounded bg-white/70 px-1 text-xs">{data.versao_publicada.hash.slice(0, 12)}</code>. Alterações no banco de questões não afetam esta avaliação.</p>
        </section>
      )}

      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
        <h2 className="mb-3 text-base font-bold text-slate-900">Configurações</h2>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          <Item icon={Users} label={data.publico_modo === "ALUNOS" ? "Alunos selecionados" : data.publico_modo === "TODAS" ? "Todas as classes autorizadas" : "Classes"}
            value={data.publico_modo === "ALUNOS" ? (data.alunos ?? []).map(p => p.nome).join(", ") || "—" : data.classes.map(c => c.nome).join(", ") || "—"} />
          {(data.exclusoes?.length ?? 0) > 0 && <Item icon={Users} label="Excluídos" value={(data.exclusoes ?? []).map(p => p.nome).join(", ")} />}
          <Item icon={RefreshCcw} label="Tentativas" value={data.tentativas_max} />
          <Item icon={Shuffle} label="Navegação" value={[data.embaralhar_questoes && "questões embaralhadas", data.embaralhar_alternativas && "alternativas embaralhadas", data.permite_voltar ? "pode voltar" : "sem voltar", data.permite_revisar && "revisão antes de finalizar", data.exigir_todas && "todas obrigatórias"].filter(Boolean).join(", ")} />
          <Item icon={BookOpen} label="Consulta bíblica" value={data.permite_biblia ? "Permitida durante a avaliação" : "Bloqueada no aplicativo"} />
          <Item icon={Trophy} label="Divulgação" value={RESULT_LABEL[data.exibicao_resultado]} />
          <Item icon={Eye} label="O aluno verá" value={[data.exibir_nota && "nota", data.exibir_respostas && "respostas corretas", data.exibir_comentarios && "comentários", data.exibir_ranking && "ranking"].filter(Boolean).join(", ") || "Nada além da conclusão"} />
          <Item icon={CalendarClock} label="Fuso horário" value={zoneLabel(tz)} />
          <Item icon={User} label="Criada por" value={(data.criador_nome ?? "—") + " em " + fmt(data.created_at)} />
          {data.publicada_em && <Item icon={Send} label="Publicada em" value={fmt(data.publicada_em)} />}
        </dl>
      </section>

      <QuestionsSection assessmentId={data.id} onChanged={questionsChanged} />

      <section id="historico" className="scroll-mt-20 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
        <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-slate-900"><History size={18} className="text-blue-600" aria-hidden /> Histórico de alterações</h2>
        {!events ? <p className="text-sm text-slate-500">Carregando...</p> : events.length === 0 ? <p className="text-sm text-slate-500">Sem registros.</p> : (
          <ol className="space-y-3">
            {events.map(e => (
              <li key={e.id} className="flex gap-3 text-sm">
                <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue-500" aria-hidden />
                <span>
                  <span className="font-semibold text-slate-800">{EVENT_LABEL[e.tipo] ?? e.tipo}</span>
                  <span className="text-slate-500"> · {e.pessoa_nome ?? (e.tipo.endsWith("AUTOMATICAMENTE") ? "Sistema" : "—")} · {fmt(e.created_at)}</span>
                  {Array.isArray(e.detalhes.campos) && e.tipo === "ATUALIZADA" && e.detalhes.campos.length > 0 && (
                    <span className="block text-xs text-slate-500">Campos: {(e.detalhes.campos as string[]).join(", ")}</span>
                  )}
                  {typeof e.detalhes.motivo === "string" && <span className="block text-xs text-slate-500">Motivo: {e.detalhes.motivo}</span>}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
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
  const upcoming = data.situacao === "AGENDADA";
  const tz = data.fuso_horario ?? DEFAULT_TIME_ZONE;
  return (
    <div className="mx-auto max-w-2xl space-y-4 sm:space-y-6">
      <Back />
      <header className="rounded-2xl border border-slate-200/80 bg-gradient-to-br from-blue-600 to-indigo-700 p-5 text-white shadow-md sm:p-7">
        <span className="rounded-full bg-white/95 px-0.5 py-0.5"><SituationBadge situation={data.situacao} /></span>
        <h1 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl">{data.titulo}</h1>
        {data.professor && <p className="mt-1 text-sm text-blue-100">Professor(a) responsável: {data.professor}{data.classe ? " · " + data.classe : ""}</p>}
      </header>
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
        <Stat icon={ListChecks} label="Questões" value={data.total_questoes} />
        <Stat icon={Clock} label="Tempo disponível" value={formatDuration(data.duracao_minutos)} />
        <Stat icon={Trophy} label="Pontuação máxima" value={formatScore(data.pontuacao_maxima)} />
        <Stat icon={RefreshCcw} label="Tentativas disponíveis" value={remaining + " de " + data.tentativas_max} />
      </div>
      {upcoming && <p className="flex items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-800"><CalendarClock size={16} aria-hidden /> Disponível a partir de {formatInZone(data.libera_em, tz)}</p>}
      {data.encerra_em && <p className="flex items-center gap-2 text-sm text-slate-600"><CalendarClock size={16} aria-hidden /> {data.situacao === "ENCERRADA" ? "Encerrada em " : "Disponível até "}{formatInZone(data.encerra_em, tz)}</p>}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
        <h2 className="mb-2 text-base font-bold text-slate-900">Instruções</h2>
        <p className="whitespace-pre-line text-sm leading-6 text-slate-700">{data.instrucoes || "Leia cada questão com atenção. O tempo começa a contar quando você iniciar e continua mesmo se o aplicativo for fechado."}</p>
        <p className="mt-3 flex items-start gap-2 text-xs text-slate-500"><ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden /> {data.permite_biblia ? "O leitor bíblico do aplicativo poderá ser consultado durante a avaliação." : "O leitor bíblico do aplicativo ficará indisponível durante a avaliação."}</p>
      </section>
      <StudentAttempt key={data.id} data={data} />
    </div>
  );
}
