// Missão 04: ações do ciclo de vida (Editar, Publicar, Duplicar, Agendar/Reagendar, Liberar, Cancelar, Encerrar,
// Arquivar e Histórico), com confirmação nas operações críticas. A API valida tudo de novo.
import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Archive, CalendarClock, CalendarX2, Copy, Edit3, History, Loader2, MoreHorizontal, PlayCircle, Send, StopCircle, X, XCircle, type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { AssessmentService, newIdempotencyKey } from "../services/AssessmentService";
import type { Assessment, AssessmentAction } from "../types";
import { formatInZone, utcToZonedInput, zonedInputToUtc, zoneLabel, DEFAULT_TIME_ZONE } from "../timezone";
import { inputClass, primaryButton, secondaryButton } from "../ui";

export function Sheet({ title, onClose, children, footer, labelledBy }: { title: string; onClose: () => void; children: ReactNode; footer: ReactNode; labelledBy?: string }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={labelledBy ? undefined : title} aria-labelledby={labelledBy} onClick={onClose}>
      <div className="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-w-lg sm:rounded-3xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
          <h2 className="flex-1 text-base font-bold text-slate-900">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"><X size={20} aria-hidden /></button>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto p-4">{children}</div>
        <div className="flex gap-2 border-t border-slate-100 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</div>
      </div>
    </div>
  );
}

type Meta = { label: string; icon: LucideIcon; tone?: "primary" | "danger" };
const ACTION_META: Record<AssessmentAction, Meta> = {
  publicar: { label: "Publicar", icon: Send, tone: "primary" },
  editar: { label: "Editar", icon: Edit3 },
  reagendar: { label: "Reagendar", icon: CalendarClock },
  liberar: { label: "Liberar agora", icon: PlayCircle, tone: "primary" },
  cancelar_agendamento: { label: "Cancelar agendamento", icon: CalendarX2 },
  encerrar: { label: "Encerrar", icon: StopCircle },
  cancelar: { label: "Cancelar avaliação", icon: XCircle, tone: "danger" },
  duplicar: { label: "Duplicar", icon: Copy },
  arquivar: { label: "Arquivar", icon: Archive },
  historico: { label: "Histórico", icon: History },
};

type Dialog = Exclude<AssessmentAction, "editar" | "publicar" | "historico"> | null;

const DIALOG_TEXT: Record<Exclude<Dialog, null | "reagendar">, { title: string; body: string; confirm: string; danger?: boolean }> = {
  liberar: { title: "Liberar agora?", body: "Os alunos selecionados poderão começar imediatamente. O agendamento anterior deixa de valer.", confirm: "Liberar agora" },
  cancelar_agendamento: { title: "Cancelar o agendamento?", body: "A avaliação volta a ser rascunho e poderá ser editada. A versão publicada fica guardada no histórico.", confirm: "Cancelar agendamento" },
  encerrar: { title: "Encerrar a avaliação agora?", body: "Ninguém mais poderá iniciar uma tentativa. Tentativas já iniciadas mantêm o prazo individual.", confirm: "Encerrar agora", danger: true },
  cancelar: { title: "Cancelar a avaliação?", body: "Ela deixará de aparecer para os alunos e não poderá ser reaberta. Use Duplicar se quiser aplicá-la depois.", confirm: "Cancelar avaliação", danger: true },
  duplicar: { title: "Duplicar avaliação?", body: "Será criado um novo rascunho com as mesmas configurações, público e questões (com gabarito). Datas não são copiadas.", confirm: "Duplicar" },
  arquivar: { title: "Arquivar avaliação?", body: "Ela sai das listas ativas, mas nenhum dado é apagado. Você poderá consultá-la no filtro Arquivadas.", confirm: "Arquivar" },
};

/** Botões de ação de uma avaliação. `compact` mostra a ação principal e um menu "Mais". */
export function AssessmentActions({ data, onDone, compact = false }: { data: Assessment; onDone: () => void; compact?: boolean }) {
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [menu, setMenu] = useState(false);
  const actions = data.acoes ?? [];
  const tz = data.fuso_horario ?? DEFAULT_TIME_ZONE;

  const open = (a: AssessmentAction) => {
    setMenu(false);
    if (a === "editar") navigate("/avaliacoes/" + data.id + "/editar");
    else if (a === "publicar") navigate("/avaliacoes/" + data.id + "/publicar");
    else if (a === "historico") navigate("/avaliacoes/" + data.id + "#historico");
    else setDialog(a);
  };

  const primary = actions.find(a => a === "publicar" || a === "liberar" || a === "encerrar") ?? actions.find(a => a !== "historico");
  const rest = actions.filter(a => a !== primary);
  const button = (a: AssessmentAction, extra = "") => {
    const m = ACTION_META[a];
    const tone = m.tone === "primary" ? primaryButton : m.tone === "danger" ? secondaryButton + " text-red-700 ring-red-200 hover:bg-red-50" : secondaryButton;
    return (
      <button key={a} type="button" onClick={() => open(a)} className={tone + " " + extra}>
        <m.icon size={18} aria-hidden /> {m.label}
      </button>
    );
  };

  return (
    <>
      {compact ? (
        <div className="relative flex gap-2">
          {primary && button(primary, "flex-1 sm:flex-none")}
          {rest.length > 0 && (
            <button type="button" onClick={() => setMenu(v => !v)} aria-haspopup="menu" aria-expanded={menu} aria-label="Mais ações" className={secondaryButton + " w-11 px-0"}>
              <MoreHorizontal size={20} aria-hidden />
            </button>
          )}
          {menu && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMenu(false)} aria-hidden />
              <div role="menu" className="absolute right-0 top-12 z-40 w-60 overflow-hidden rounded-2xl border border-slate-200 bg-white py-1 shadow-xl">
                {rest.map(a => {
                  const m = ACTION_META[a];
                  return (
                    <button key={a} role="menuitem" type="button" onClick={() => open(a)} className={"flex min-h-[44px] w-full items-center gap-3 px-4 text-left text-sm font-medium hover:bg-slate-50 " + (m.tone === "danger" ? "text-red-700" : "text-slate-700")}>
                      <m.icon size={18} aria-hidden /> {m.label}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">{actions.map(a => button(a))}</div>
      )}
      {dialog === "reagendar" && <RescheduleSheet data={data} tz={tz} onClose={() => setDialog(null)} onDone={() => { setDialog(null); onDone(); }} />}
      {dialog && dialog !== "reagendar" && (
        <ConfirmSheet
          kind={dialog}
          data={data}
          onClose={() => setDialog(null)}
          onDone={id => { setDialog(null); if (id && id !== data.id) navigate("/avaliacoes/" + id); else onDone(); }}
        />
      )}
    </>
  );
}

function ConfirmSheet({ kind, data, onClose, onDone }: { kind: Exclude<Dialog, null | "reagendar">; data: Assessment; onClose: () => void; onDone: (newId?: string) => void }) {
  const text = DIALOG_TEXT[kind];
  const [busy, setBusy] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [key] = useState(newIdempotencyKey);
  const open = data.tentativas_em_andamento ?? 0;

  async function confirm() {
    setBusy(true);
    try {
      let newId: string | undefined;
      if (kind === "liberar") await AssessmentService.releaseNow(data.id, data.versao);
      if (kind === "cancelar_agendamento") await AssessmentService.unschedule(data.id, data.versao);
      if (kind === "encerrar") await AssessmentService.close(data.id, data.versao);
      if (kind === "cancelar") await AssessmentService.cancel(data.id, data.versao, motivo);
      if (kind === "arquivar") await AssessmentService.archive(data.id, data.versao);
      if (kind === "duplicar") newId = (await AssessmentService.duplicate(data.id, key)).id;
      toast.success({ liberar: "Avaliação liberada.", cancelar_agendamento: "Agendamento cancelado. A avaliação voltou a ser rascunho.", encerrar: "Avaliação encerrada.", cancelar: "Avaliação cancelada.", arquivar: "Avaliação arquivada.", duplicar: "Cópia criada como rascunho." }[kind]);
      onDone(newId);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível concluir a operação.");
      setBusy(false);
    }
  }

  return (
    <Sheet
      title={text.title}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButton + " flex-1"}>Voltar</button>
          <button type="button" onClick={confirm} disabled={busy} className={(text.danger ? "inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-red-600 px-5 text-sm font-semibold text-white shadow-sm hover:bg-red-700 disabled:opacity-60" : primaryButton) + " flex-1"}>
            {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} {text.confirm}
          </button>
        </>
      }
    >
      <p className="text-sm font-semibold text-slate-900">{data.titulo}</p>
      <p className="text-sm leading-6 text-slate-600">{text.body}</p>
      {(kind === "encerrar" || kind === "cancelar") && open > 0 && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{open} aluno(s) estão com a tentativa em andamento.</p>
      )}
      {kind === "cancelar" && (
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-slate-700">Motivo (opcional)</span>
          <input className={inputClass} value={motivo} maxLength={500} onChange={e => setMotivo(e.target.value)} placeholder="Ex.: aula remarcada" />
        </label>
      )}
    </Sheet>
  );
}

function RescheduleSheet({ data, tz, onClose, onDone }: { data: Assessment; tz: string; onClose: () => void; onDone: () => void }) {
  const scheduled = data.situacao === "AGENDADA";
  const [start, setStart] = useState(utcToZonedInput(data.libera_em, tz));
  const [end, setEnd] = useState(utcToZonedInput(data.encerra_em, tz));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setError("");
    const libera = scheduled ? zonedInputToUtc(start, tz) : data.libera_em;
    if (scheduled && !libera) return setError("Informe a data e o horário de liberação.");
    setBusy(true);
    try {
      await AssessmentService.reschedule(data.id, data.versao, libera, zonedInputToUtc(end, tz));
      toast.success(scheduled ? "Agendamento atualizado." : "Encerramento atualizado.");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível reagendar.");
      setBusy(false);
    }
  }

  return (
    <Sheet
      title={scheduled ? "Reagendar avaliação" : "Alterar encerramento"}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButton + " flex-1"}>Voltar</button>
          <button type="button" onClick={save} disabled={busy} className={primaryButton + " flex-1"}>{busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />} Salvar</button>
        </>
      }
    >
      <p className="text-xs text-slate-500">Horários no fuso da igreja: {zoneLabel(tz)}.</p>
      {scheduled ? (
        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold text-slate-700">Liberar em <span className="text-red-600">*</span></span>
          <input type="datetime-local" className={inputClass} value={start} onChange={e => setStart(e.target.value)} />
        </label>
      ) : (
        <p className="text-sm text-slate-600">Disponível desde {formatInZone(data.liberada_em ?? data.libera_em, tz)}.</p>
      )}
      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold text-slate-700">Encerrar em</span>
        <input type="datetime-local" className={inputClass} value={end} onChange={e => setEnd(e.target.value)} />
        <span className="mt-1 block text-xs text-slate-500">Deixe em branco para encerrar manualmente.{!scheduled && (data.tentativas_em_andamento ?? 0) > 0 ? " Há tentativas em andamento: o encerramento só pode ser adiado." : ""}</span>
      </label>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    </Sheet>
  );
}

export function HistoryLink({ id }: { id: string }) {
  return <Link to={"/avaliacoes/" + id + "#historico"} className="text-sm font-semibold text-blue-700 hover:underline">Consultar histórico</Link>;
}
