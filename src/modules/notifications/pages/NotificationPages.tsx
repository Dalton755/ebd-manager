// Missão 08: central de notificações (histórico, filtros por categoria, marcar como lida e navegação conferida
// no servidor) e preferências de notificação (avaliações, lembretes, resumos, horários, Push e caixa interna).
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Bell, BellOff, BellRing, Check, CheckCheck, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { useAuth } from "@/modules/auth/hooks/useAuth";
import { NotificationService } from "../services/NotificationService";
import { PushNotificationService } from "../services/PushNotificationService";
import type { Notificacao } from "../repositories/NotificationRepository";

const CATEGORIES: Array<[string, string]> = [
  ["", "Todas"], ["AVALIACOES", "Avaliações"], ["LEMBRETES", "Lembretes"], ["RESULTADOS", "Resultados"], ["ALTERACOES", "Alterações"],
  ["CORRECOES", "Correções"], ["RESUMOS", "Resumos"], ["AULAS", "Aulas"], ["COMUNICADOS", "Comunicados"], ["OUTROS", "Outras"],
];
const LABEL: Record<string, string> = Object.fromEntries(CATEGORIES.filter(([k]) => k).concat([["TESTE", "Teste"]]));
const chip = (on: boolean) => "shrink-0 rounded-full px-3 py-2 text-xs font-semibold ring-1 ring-inset transition " + (on ? "bg-blue-600 text-white ring-blue-600" : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50");
const card = "rounded-2xl border border-slate-200/80 bg-white shadow-sm";

export function MyNotificationsPage() {
  const navigate = useNavigate();
  const [categoria, setCategoria] = useState("");
  const [unread, setUnread] = useState(false);
  const [items, setItems] = useState<Notificacao[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [counts, setCounts] = useState<{ total: number; by: Record<string, number> }>({ total: 0, by: {} });
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const key = categoria + "|" + unread + "|" + revision;
  const loading = loadedKey !== key || more;

  const apply = useCallback((r: Awaited<ReturnType<typeof NotificationService.buscar>>, append: boolean) => {
    setItems(old => (append ? [...old, ...r.items] : r.items));
    setNext(r.proximo ?? null);
    setCounts({ total: r.nao_lidas, by: r.nao_lidas_por_categoria ?? {} });
    setError("");
  }, []);
  useEffect(() => {
    let active = true;
    NotificationService.buscar({ categoria: categoria || undefined, nao_lidas: unread, limite: 30 })
      .then(r => { if (active) apply(r, false); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Não foi possível carregar notificações."); })
      .finally(() => { if (active) setLoadedKey(key); });
    return () => { active = false; };
  }, [categoria, unread, key, apply]);
  async function loadMore() {
    if (!next) return;
    setMore(true);
    try { apply(await NotificationService.buscar({ categoria: categoria || undefined, nao_lidas: unread, antes: next, limite: 30 }), true); }
    catch (e) { setError(e instanceof Error ? e.message : "Não foi possível carregar notificações."); }
    finally { setMore(false); }
  }

  async function open(item: Notificacao) {
    try {
      if (!item.lida) await NotificationService.marcarComoLida(item.id);
      setItems(old => old.map(i => (i.id === item.id ? { ...i, lida: true } : i)));
      const d = await NotificationService.destino(item);
      if (d.aviso) toast.info(d.aviso);
      if (d.url.startsWith("/") && !d.url.startsWith("//") && d.url !== "/notificacoes") navigate(d.url);
    } catch { toast.error("Não foi possível abrir a notificação."); }
  }
  async function markRead(item: Notificacao) {
    try { await NotificationService.marcarComoLida(item.id); setItems(old => old.map(i => (i.id === item.id ? { ...i, lida: true } : i))); setCounts(c => ({ ...c, total: Math.max(0, c.total - 1) })); }
    catch { toast.error("Não foi possível marcar a notificação."); }
  }
  async function markAll() {
    try { await NotificationService.marcarTodasComoLidas(); toast.success("Todas as notificações foram marcadas como lidas."); setRevision(r => r + 1); }
    catch { toast.error("Não foi possível marcar todas."); }
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader title="Notificações" icon={Bell} subtitle="Histórico dos seus avisos. Ao abrir um aviso, o acesso é conferido com as suas permissões atuais." />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600"><span className="font-bold text-slate-900">{counts.total}</span> não lidas</p>
        <div className="flex flex-wrap gap-2">
          <label className="flex items-center gap-2 rounded-xl px-3 py-2 text-sm text-slate-700 ring-1 ring-inset ring-slate-200"><input type="checkbox" checked={unread} onChange={e => setUnread(e.target.checked)} /> Somente não lidas</label>
          <button type="button" disabled={!counts.total} onClick={() => void markAll()} className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold text-blue-700 ring-1 ring-inset ring-blue-200 disabled:opacity-40"><CheckCheck size={16} aria-hidden /> Marcar todas como lidas</button>
          <Link to="/notificacoes/preferencias" className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold text-slate-700 ring-1 ring-inset ring-slate-200"><Settings2 size={16} aria-hidden /> Preferências</Link>
        </div>
      </div>
      <div role="tablist" aria-label="Categorias" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {CATEGORIES.map(([k, label]) => (
          <button key={k || "todas"} type="button" role="tab" aria-selected={categoria === k} onClick={() => setCategoria(k)} className={chip(categoria === k)}>
            {label}{k && counts.by[k] ? <span className="ml-1.5 rounded-full bg-red-600 px-1.5 text-[10px] text-white">{counts.by[k]}</span> : null}
          </button>
        ))}
      </div>
      <section className={card} aria-label="Lista de notificações" aria-busy={loading}>
        {error ? <p role="alert" className="p-5 text-sm text-red-700">{error}</p>
          : !items.length && !loading ? <p className="p-10 text-center text-sm text-slate-500">Nenhuma notificação{categoria ? " nesta categoria" : ""}.</p>
          : <ul className="divide-y divide-slate-100">
            {items.map(item => (
              <li key={item.id} className={"flex gap-3 p-4 " + (item.lida ? "" : "bg-blue-50/60")}>
                <span className="mt-0.5 shrink-0 text-blue-600" aria-hidden>{item.lida ? <Check size={18} /> : <Bell size={18} />}</span>
                <button type="button" onClick={() => void open(item)} className="min-w-0 flex-1 text-left">
                  <span className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold text-slate-900">{item.titulo}</span>{item.categoria && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600">{LABEL[item.categoria] ?? item.categoria}</span>}</span>
                  <span className="mt-1 block break-words text-sm text-slate-600">{item.mensagem}</span>
                  <span className="mt-1 block text-xs text-slate-400">{new Date(item.created_at).toLocaleString("pt-BR")}{item.lida ? "" : " · não lida"}</span>
                </button>
                {!item.lida && <button type="button" onClick={() => void markRead(item)} className="shrink-0 self-start rounded-lg px-2 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100">Marcar como lida</button>}
              </li>
            ))}
          </ul>}
        {(next || loading) && <div className="border-t border-slate-100 p-3 text-center"><button type="button" disabled={loading} onClick={() => void loadMore()} className="rounded-xl px-4 py-2 text-sm font-semibold text-blue-700 ring-1 ring-inset ring-blue-200 disabled:opacity-50">{loading ? "Carregando..." : "Carregar mais"}</button></div>}
      </section>
    </div>
  );
}

type Prefs = Record<string, number | string | boolean | null> & { horario_preferencial: string; silencio_inicio: string | null; silencio_fim: string | null; push_recusado_em: string | null };
type PrefView = { preferencias: Prefs; fuso_horario: string; push: { configurado: boolean; dispositivos: number }; opcoes: Record<string, boolean> };
const FLAGS: Array<[string, string, string]> = [
  ["avaliacoes", "Novas avaliações", "Quando uma avaliação ficar disponível para você ou suas classes."],
  ["lembretes", "Lembretes de prazo", "Antes do encerramento (24 h, 2 h e 30 min, conforme a igreja), somente se ainda houver tentativa disponível."],
  ["resultados", "Resultados", "Quando um resultado for divulgado. O aviso não mostra nota nem gabarito."],
  ["entregas", "Novas entregas", "Resumo por hora das avaliações entregues nas suas classes."],
  ["correcoes", "Correções pendentes", "Correções pendentes, encerramentos e resultados aguardando divulgação."],
  ["resumo_diario", "Resumo diário", "Um resumo por dia, no horário preferencial."],
  ["resumo_semanal", "Resumo semanal", "Resumo pedagógico às segundas-feiras, no horário preferencial."],
];

async function prefsApi(method: "GET" | "PUT", body?: object): Promise<PrefView> {
  const r = await fetch("/api/avaliacoes/notificacoes/preferencias", { method, credentials: "same-origin", cache: "no-store", ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || "Não foi possível carregar as preferências."), { status: r.status });
  return data as PrefView;
}

export function NotificationPreferencesPage() {
  const { pessoa } = useAuth();
  const [view, setView] = useState<PrefView | null>(null);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pushOn, setPushOn] = useState(false);
  const [pushMsg, setPushMsg] = useState("");
  const permission = PushNotificationService.permissao();

  useEffect(() => {
    prefsApi("GET").then(setView).catch(e => { if (e.status === 403) setUnavailable(true); else setError(e.message); });
    if (pessoa?.id) void PushNotificationService.ativo(pessoa.id).then(setPushOn).catch(() => setPushOn(false));
  }, [pessoa?.id]);

  async function save(patch: Record<string, unknown>) {
    setSaving(true);
    try { setView(await prefsApi("PUT", patch)); toast.success("Preferências salvas."); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Não foi possível salvar."); }
    finally { setSaving(false); }
  }
  async function push(action: "enable" | "disable" | "test") {
    if (!pessoa?.id) return;
    setPushMsg("");
    try {
      if (action === "enable") { await PushNotificationService.registrarDispositivo(pessoa.id); setPushOn(true); setPushMsg("Avisos ativados neste dispositivo."); if (view?.preferencias.push_recusado_em) void save({ push_recusado: false }); }
      else if (action === "disable") { await PushNotificationService.desativar(); setPushOn(false); setPushMsg("Avisos desativados neste dispositivo."); }
      else {
        const r = await fetch("/api/avaliacoes/notificacoes/teste", { method: "POST", credentials: "same-origin" });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || "Não foi possível enviar o teste.");
        setPushMsg(d.canal_push === "ACEITO" ? "Teste entregue na caixa de notificações e aceito pelo serviço Push. Confira se o aviso apareceu neste aparelho: o aceite do serviço não garante a exibição." : "Teste entregue na caixa de notificações." + (d.canal_push ? " Push: " + String(d.canal_push).toLowerCase().replace(/_/g, " ") + "." : ""));
      }
    } catch (e) {
      if (e instanceof Error && e.name === "PushDeniedError") void save({ push_recusado: true });
      setPushMsg(e instanceof Error ? e.message : "Não foi possível configurar os avisos.");
    }
  }

  const p = view?.preferencias;
  const quiet = !!(p?.silencio_inicio && p?.silencio_fim);
  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader title="Preferências de notificação" icon={Settings2} subtitle={view ? "Horários no fuso da igreja (" + view.fuso_horario + ")." : "Escolha o que receber e quando."} />
      <section className={card + " p-4 sm:p-5"} aria-label="Avisos no dispositivo">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900"><BellRing size={18} aria-hidden /> Avisos Push neste dispositivo</h2>
        <p className="mt-1 text-sm text-slate-600">Um aviso discreto, mesmo com o aplicativo fechado. As mensagens continuam na central de notificações.</p>
        {permission === "denied" ? (
          <p className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-inset ring-amber-200"><BellOff size={16} className="mr-1 inline" aria-hidden /> As notificações estão bloqueadas neste navegador. O aplicativo não vai pedir de novo: para receber avisos, libere a permissão nas configurações do site.</p>
        ) : permission === "indisponivel" ? (
          <p className="mt-3 text-sm text-slate-500">Este navegador não oferece suporte a avisos Push.</p>
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => void push(pushOn ? "disable" : "enable")} className="rounded-xl px-4 py-2.5 text-sm font-semibold text-blue-700 ring-1 ring-inset ring-blue-200">{pushOn ? "Desativar neste dispositivo" : "Ativar neste dispositivo"}</button>
          </div>
        )}
        {view && <button type="button" onClick={() => void push("test")} className="mt-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white">Enviar notificação de teste</button>}
        {view && !view.push.configurado && <p className="mt-2 text-xs text-slate-500">O envio Push ainda não está configurado neste ambiente. Os avisos continuam chegando à central.</p>}
        {pushMsg && <p role="status" className="mt-3 text-sm text-slate-700">{pushMsg}</p>}
      </section>

      {unavailable && <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">As preferências de avaliações valem para alunos, professores e gestores. Os demais avisos podem ser ajustados no sino de notificações.</p>}
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      {view && p && (
        <>
          <section className={card} aria-label="Canais">
            <h2 className="px-4 pt-4 text-base font-bold text-slate-900 sm:px-5">Canais</h2>
            <div className="divide-y divide-slate-100">
              <Row label="Central de notificações" hint="Mostrar os avisos de avaliações no sino e no histórico." checked={!!p.interna} disabled={saving} onChange={v => void save({ interna: v })} />
              <Row label="Push" hint="Enviar os avisos de avaliações também como Push para os dispositivos ativados." checked={!!p.push} disabled={saving} onChange={v => void save({ push: v })} />
            </div>
          </section>
          <section className={card} aria-label="Assuntos">
            <h2 className="px-4 pt-4 text-base font-bold text-slate-900 sm:px-5">Avaliações</h2>
            <div className="divide-y divide-slate-100">
              {FLAGS.filter(([k]) => view.opcoes[k]).map(([k, label, hint]) => <Row key={k} label={label} hint={hint} checked={!!p[k]} disabled={saving} onChange={v => void save({ [k]: v })} />)}
            </div>
          </section>
          <section className={card + " space-y-4 p-4 sm:p-5"} aria-label="Horários">
            <h2 className="text-base font-bold text-slate-900">Horários</h2>
            <TimeField key={"h" + p.horario_preferencial} label="Horário preferencial dos resumos" value={p.horario_preferencial} disabled={saving} onSave={v => void save({ horario_preferencial: v })} />
            <label className="flex items-center gap-2 text-sm text-slate-800"><input type="checkbox" checked={quiet} disabled={saving} onChange={e => void save(e.target.checked ? { silencio_inicio: "22:00", silencio_fim: "07:00" } : { silencio_inicio: null, silencio_fim: null })} /> Horário de silêncio</label>
            {quiet && (
              <div className="flex flex-wrap gap-4">
                <TimeField key={"i" + p.silencio_inicio} label="Início" value={p.silencio_inicio ?? "22:00"} disabled={saving} onSave={v => void save({ silencio_inicio: v, silencio_fim: p.silencio_fim })} />
                <TimeField key={"f" + p.silencio_fim} label="Fim" value={p.silencio_fim ?? "07:00"} disabled={saving} onSave={v => void save({ silencio_inicio: p.silencio_inicio, silencio_fim: v })} />
              </div>
            )}
            <p className="text-xs text-slate-500">No horário de silêncio o aviso chega à central normalmente e o Push espera o fim do período. Lembretes que perderiam o sentido até lá não são enviados por Push.</p>
          </section>
        </>
      )}
    </div>
  );
}

function Row({ label, hint, checked, disabled, onChange }: { label: string; hint: string; checked: boolean; disabled: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-[56px] cursor-pointer items-center justify-between gap-4 px-4 py-3 sm:px-5">
      <span><span className="block text-sm font-medium text-slate-800">{label}</span><span className="mt-0.5 block text-xs text-slate-500">{hint}</span></span>
      <input type="checkbox" role="switch" className="h-5 w-5 shrink-0 accent-blue-600" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
    </label>
  );
}

function TimeField({ label, value, disabled, onSave }: { label: string; value: string; disabled: boolean; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  return (
    <label className="block text-sm text-slate-700">{label}
      <input type="time" value={v} disabled={disabled} onChange={e => setV(e.target.value)} onBlur={() => { if (v && v !== value) onSave(v); }} className="mt-1 block rounded-xl border border-slate-300 px-3 py-2 text-sm" />
    </label>
  );
}
