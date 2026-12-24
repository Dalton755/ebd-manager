// Missão 08: configuração das automações (lembretes, exportação por professores) e diagnóstico operacional
// do motor de notificações. Nenhum segredo, token ou inscrição Push é exibido: só contagens e situações.
import { useCallback, useEffect, useState } from "react";
import { Activity, RefreshCw, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { ErrorBlock, LoadingBlock } from "../components/shared";
import { Toggle } from "../components/form";
import { useAssessmentScope } from "../useAssessmentScope";

type Settings = { lembrete_24h: boolean; lembrete_2h: boolean; lembrete_30min: boolean; exportacao_professores: boolean; ranking_desempate_tempo: boolean };
type Diagnostics = {
  agora: string;
  cron: { expressao: string; proxima_prevista: string; ultima_execucao: null | { origem: string; iniciada_em: string; duracao_ms: number | null; atraso_ms: number | null; status: string; erro: string | null };
    ultimas_24h: { execucoes: number; erros: number; sobrepostas_ignoradas: number; duracao_media_ms: number | null; duracao_max_ms: number | null; atraso_medio_ms: number | null; atraso_max_ms: number | null } };
  fila: { por_status: Record<string, number>; retentadas: number; atrasadas: number; mais_antiga_atrasada: string | null };
  ultimas_24h: { enviadas: number; push_aceitos: number; confirmadas_dispositivo: number; abertas: number };
  push: { configurado: boolean; inscricoes_validas: number; inscricoes_com_falhas: number; inscricoes_invalidas_removidas_30d: number; envios_aceitos_30d: number; envios_falhos_30d: number };
  falhas_recentes: Array<{ id: string; tipo: string; status: string; tentativas: number; max_tentativas: number; motivo_falha: string | null; updated_at: string; nome: string | null }>;
  observacao: string;
};

async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch("/api/avaliacoes" + path, { credentials: "same-origin", cache: "no-store", ...init, headers: init.body ? { "Content-Type": "application/json" } : {} });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "Não foi possível concluir a operação.");
  return d as T;
}
const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString("pt-BR") : "—");
const ms = (v: number | null | undefined) => (v === null || v === undefined ? "—" : v < 1000 ? v + " ms" : (v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " s");
const STATUS_LABEL: Record<string, string> = { PENDENTE: "Pendentes", PROCESSANDO: "Processando", ENVIADA: "Enviadas", FALHA: "Falhas", CANCELADA: "Canceladas", IGNORADA: "Ignoradas" };

export function AutomationsPage() {
  const { scope, error: scopeError } = useAssessmentScope();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [diag, setDiag] = useState<Diagnostics | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const admin = scope?.perfil === "ADMIN";

  const loadDiag = useCallback(() => api<Diagnostics>("/automacoes/diagnostico").then(setDiag).catch(e => setError(e.message)), []);
  useEffect(() => {
    if (!scope) return;
    void api<Settings>("/notificacoes/configuracao").then(setSettings).catch(e => setError(e.message));
    void loadDiag();
  }, [scope, loadDiag]);

  async function save(patch: Partial<Settings>) {
    if (!settings) return;
    setBusy(true);
    try { setSettings(await api<Settings>("/notificacoes/configuracao", { method: "PUT", body: JSON.stringify(patch) })); toast.success("Configuração salva e registrada na auditoria."); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Não foi possível salvar."); }
    finally { setBusy(false); }
  }
  async function reprocess() {
    if (!window.confirm("Reprocessar todas as notificações com falha? Cada uma será revalidada antes do envio.")) return;
    setBusy(true);
    try { const r = await api<{ reprocessadas: number }>("/automacoes/reprocessar", { method: "POST", body: JSON.stringify({ confirmacao: true }) }); toast.success(r.reprocessadas + " notificação(ões) voltaram para a fila."); await loadDiag(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Não foi possível reprocessar."); }
    finally { setBusy(false); }
  }

  if (scopeError) return <ErrorBlock message={scopeError} />;
  if (!scope) return <LoadingBlock label="Carregando..." />;
  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader title="Automações e diagnóstico" icon={Activity} subtitle="Liberações, encerramentos, correções, divulgações e notificações processadas pelo servidor a cada minuto, mesmo sem ninguém conectado." />
      {error && <ErrorBlock message={error} />}
      {settings && (
        <section className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5" aria-label="Configuração">
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900"><Settings2 size={18} aria-hidden /> Configuração{!admin && <span className="text-xs font-normal text-slate-500">(somente o administrador altera)</span>}</h2>
          <fieldset disabled={!admin || busy} className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200 disabled:opacity-70">
            <Toggle label="Lembrete 24 horas antes do encerramento" checked={settings.lembrete_24h} onChange={v => void save({ lembrete_24h: v })} />
            <Toggle label="Lembrete 2 horas antes" checked={settings.lembrete_2h} onChange={v => void save({ lembrete_2h: v })} />
            <Toggle label="Lembrete 30 minutos antes" checked={settings.lembrete_30min} onChange={v => void save({ lembrete_30min: v })} />
            <Toggle label="Professores podem exportar relatórios" hint="Somente das classes sob sua responsabilidade. Desligado, apenas administrador e superintendente exportam." checked={settings.exportacao_professores} onChange={v => void save({ exportacao_professores: v })} />
          </fieldset>
          <p className="text-xs text-slate-500">Lembretes vão somente a quem ainda não concluiu e tem tentativa disponível. Avaliações criadas com prazo curto não geram lembretes retroativos.</p>
        </section>
      )}
      {diag ? (
        <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5" aria-label="Diagnóstico">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">Diagnóstico</h2>
            <div className="flex gap-2">
              <button type="button" onClick={() => void loadDiag()} className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold text-slate-700 ring-1 ring-inset ring-slate-200"><RefreshCw size={15} aria-hidden /> Atualizar</button>
              {admin && <button type="button" disabled={busy || !diag.fila.por_status.FALHA} onClick={() => void reprocess()} className="rounded-xl bg-blue-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40">Reprocessar falhas</button>}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <Stat label="Última execução" value={when(diag.cron.ultima_execucao?.iniciada_em)} hint={diag.cron.ultima_execucao ? diag.cron.ultima_execucao.status.toLowerCase() + " · " + ms(diag.cron.ultima_execucao.duracao_ms) : "nenhuma ainda"} />
            <Stat label="Próxima prevista" value={when(diag.cron.proxima_prevista)} hint={"Cron " + diag.cron.expressao} />
            <Stat label="Execuções (24 h)" value={String(diag.cron.ultimas_24h.execucoes)} hint={diag.cron.ultimas_24h.erros + " com erro · " + diag.cron.ultimas_24h.sobrepostas_ignoradas + " sobrepostas"} />
            <Stat label="Atraso do disparo" value={ms(diag.cron.ultimas_24h.atraso_medio_ms)} hint={"máximo " + ms(diag.cron.ultimas_24h.atraso_max_ms)} />
          </div>
          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
            {Object.entries(diag.fila.por_status).map(([k, v]) => <Stat key={k} label={STATUS_LABEL[k] ?? k} value={String(v)} />)}
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <Stat label="Retentativas" value={String(diag.fila.retentadas)} hint={diag.fila.atrasadas + " atrasadas na fila"} />
            <Stat label="Enviadas (24 h)" value={String(diag.ultimas_24h.enviadas)} hint={diag.ultimas_24h.abertas + " abertas"} />
            <Stat label="Push aceitos pelo serviço" value={String(diag.ultimas_24h.push_aceitos)} hint={diag.ultimas_24h.confirmadas_dispositivo + " confirmadas no aparelho"} />
            <Stat label="Inscrições Push" value={String(diag.push.inscricoes_validas)} hint={diag.push.inscricoes_invalidas_removidas_30d + " inválidas removidas (30 dias)"} />
          </div>
          {!diag.push.configurado && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">O envio Push não está configurado neste ambiente: os avisos chegam somente à central.</p>}
          <p className="text-xs text-slate-500">{diag.observacao}</p>
          <div>
            <h3 className="text-sm font-bold text-slate-900">Falhas recentes</h3>
            {!diag.falhas_recentes.length ? <p className="mt-1 text-sm text-slate-500">Nenhuma falha registrada.</p> : (
              <ul className="mt-2 divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
                {diag.falhas_recentes.map(f => <li key={f.id} className="p-3 text-sm"><span className="font-semibold text-slate-900">{f.tipo}</span> · {f.nome ?? "—"} · {f.tentativas}/{f.max_tentativas} tentativas · {when(f.updated_at)}<span className="block text-xs text-slate-500">{f.motivo_falha ?? ""}</span></li>)}
              </ul>
            )}
          </div>
        </section>
      ) : !error && <LoadingBlock label="Carregando diagnóstico..." />}
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl bg-slate-50 p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-sm font-bold text-slate-900 sm:text-base">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
