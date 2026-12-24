// Missão 07: peças comuns das telas de inteligência pedagógica (abas, filtros na URL, exportações e indicadores).
import { useState, type ReactNode } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { ArrowLeft, Download, FileSpreadsheet, FileText, Filter, Info, X } from "lucide-react";
import { toast } from "sonner";
import { AnalyticsService, FILTER_KEYS, REPORTS, useAnalyticsOptions, type FilterKey, type ReportType } from "../analytics";
import { errorText } from "../grading";
import { inputClass, secondaryButton } from "../ui";

const TABS = [
  { to: "/avaliacoes/analises", label: "Painel" },
  { to: "/avaliacoes/analises/classes", label: "Classes" },
  { to: "/avaliacoes/analises/alunos", label: "Alunos" },
  { to: "/avaliacoes/analises/questoes", label: "Questões" },
  { to: "/avaliacoes/ranking", label: "Ranking" },
];

export function AnalyticsTabs() {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const keep = new URLSearchParams();
  for (const k of FILTER_KEYS) { const v = params.get(k); if (v && k !== "aluno_id") keep.set(k, v); }
  const suffix = keep.toString() ? "?" + keep.toString() : "";
  return (
    <div className="space-y-3">
      <Link to="/avaliacoes" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700"><ArrowLeft size={18} aria-hidden /> Avaliações</Link>
      <nav aria-label="Inteligência pedagógica" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {TABS.map(t => {
          const active = t.to === "/avaliacoes/analises" ? pathname === t.to : pathname.startsWith(t.to);
          return (
            <Link key={t.to} to={t.to + (t.to.includes("ranking") ? "" : suffix)} aria-current={active ? "page" : undefined}
              className={"inline-flex min-h-[40px] shrink-0 items-center rounded-full px-4 text-sm font-semibold transition " + (active ? "bg-blue-600 text-white shadow-sm" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50")}>
              {t.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

const LABEL: Record<FilterKey, string> = { trimestre_id: "Trimestre", de: "De", ate: "Até", classe_id: "Classe", professor_id: "Professor", avaliacao_id: "Avaliação", aluno_id: "Aluno" };

// Barra de filtros: estado na URL (compartilhável e preservado ao voltar). Opções já vêm limitadas ao escopo do perfil.
export function FilterBar({ keys = FILTER_KEYS, children }: { keys?: readonly FilterKey[]; children?: ReactNode }) {
  const [params, setParams] = useSearchParams();
  const options = useAnalyticsOptions();
  const [open, setOpen] = useState(false);
  const active = keys.filter(k => params.get(k));
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    next.delete("pagina");
    setParams(next, { replace: true });
  };
  const nameOf = (k: FilterKey, id: string) => {
    if (k === "de" || k === "ate") return id.split("-").reverse().join("/");
    const list = k === "trimestre_id" ? options?.trimestres : k === "classe_id" ? options?.classes : k === "professor_id" ? options?.professores : k === "avaliacao_id" ? options?.avaliacoes : options?.alunos;
    return list?.find(o => o.id === id)?.nome ?? "…";
  };
  const select = (k: FilterKey, list: Array<{ id: string; nome: string }> | undefined) => (
    <label key={k} className="block text-sm font-semibold text-slate-700">{LABEL[k]}
      <select className={inputClass + " mt-1"} value={params.get(k) ?? ""} onChange={e => set(k, e.target.value)} disabled={!options}>
        <option value="">Todos</option>
        {(list ?? []).map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
      </select>
    </label>
  );
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm sm:p-4" aria-label="Filtros">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={secondaryButton} onClick={() => setOpen(o => !o)} aria-expanded={open}>
          <Filter size={16} aria-hidden /> Filtros{active.length ? " (" + active.length + ")" : ""}
        </button>
        <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
          {active.map(k => (
            <span key={k} className="inline-flex max-w-full items-center gap-1 rounded-full bg-blue-50 py-1 pl-3 pr-1 text-xs font-semibold text-blue-800 ring-1 ring-inset ring-blue-200">
              <span className="truncate">{LABEL[k]}: {nameOf(k, params.get(k)!)}</span>
              <button type="button" onClick={() => set(k, "")} aria-label={"Remover filtro " + LABEL[k]} className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-blue-100"><X size={12} aria-hidden /></button>
            </span>
          ))}
          {!active.length && <span className="self-center text-xs text-slate-500">Todos os dados do seu escopo.</span>}
        </div>
        {children}
      </div>
      {open && (
        <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-4">
          {keys.includes("trimestre_id") && select("trimestre_id", options?.trimestres)}
          {keys.includes("classe_id") && select("classe_id", options?.classes)}
          {keys.includes("professor_id") && select("professor_id", options?.professores)}
          {keys.includes("avaliacao_id") && select("avaliacao_id", options?.avaliacoes)}
          {keys.includes("aluno_id") && select("aluno_id", options?.alunos)}
          {keys.includes("de") && <label className="block text-sm font-semibold text-slate-700">Aplicadas de<input type="date" className={inputClass + " mt-1"} value={params.get("de") ?? ""} onChange={e => set("de", e.target.value)} /></label>}
          {keys.includes("ate") && <label className="block text-sm font-semibold text-slate-700">Até<input type="date" className={inputClass + " mt-1"} value={params.get("ate") ?? ""} onChange={e => set("ate", e.target.value)} /></label>}
          {!!active.length && <button type="button" className={secondaryButton + " self-end"} onClick={() => { const n = new URLSearchParams(); setParams(n, { replace: true }); }}><X size={16} aria-hidden /> Limpar filtros</button>}
        </div>
      )}
    </section>
  );
}

// Exportação com os mesmos filtros da tela; o servidor confere a permissão (administrador e superintendente).
export function ExportMenu({ params, types, canExport }: { params: URLSearchParams; types: ReportType[]; canExport: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState("");
  if (!canExport) return null;
  const run = async (tipo: ReportType, formato: "pdf" | "xlsx") => {
    setBusy(tipo + formato);
    try { await AnalyticsService.download(tipo, formato, params); toast.success("Arquivo gerado."); }
    catch (e) { toast.error(errorText(e)); }
    finally { setBusy(""); }
  };
  const list = REPORTS.filter(r => types.includes(r.value));
  return (
    <div className="relative">
      <button type="button" className={secondaryButton} onClick={() => setOpen(o => !o)} aria-expanded={open}><Download size={16} aria-hidden /> Exportar</button>
      {open && (
        <div className="absolute right-0 z-20 mt-2 w-[min(88vw,340px)] rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
          {list.map(r => {
            const missing = r.needs && !params.get(r.needs);
            return (
              <div key={r.value} className="flex items-center justify-between gap-2 rounded-xl px-2 py-2 hover:bg-slate-50">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-800">{r.label}</p>
                  {missing && <p className="text-[11px] text-slate-500">Escolha {r.needs === "aluno_id" ? "um aluno" : "uma avaliação"} nos filtros.</p>}
                </div>
                <div className="flex shrink-0 gap-1">
                  {(["pdf", "xlsx"] as const).map(f => (
                    <button key={f} type="button" disabled={!!missing || !!busy} onClick={() => run(r.value, f)}
                      className="inline-flex h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-white disabled:opacity-40">
                      {f === "pdf" ? <FileText size={14} aria-hidden /> : <FileSpreadsheet size={14} aria-hidden />}{busy === r.value + f ? "…" : f.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Kpi({ label, value, hint, tone = "text-slate-900", info }: { label: string; value: ReactNode; hint?: ReactNode; tone?: string; info?: string }) {
  return (
    <div role="group" aria-label={label} className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm sm:p-4" title={info}>
      <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 sm:text-xs">{label}{info && <Info size={12} className="text-slate-400" aria-hidden />}</p>
      <p data-kpi-value className={"mt-1 truncate text-2xl font-extrabold tabular-nums sm:text-[28px] " + tone}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function KpiSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-4" aria-hidden>
      {Array.from({ length: count }, (_, i) => <div key={i} className="h-[92px] animate-pulse rounded-2xl bg-slate-100" />)}
    </div>
  );
}

export function Denominators({ items }: { items: Record<string, string> }) {
  return (
    <details className="rounded-2xl border border-slate-200/80 bg-white p-4 text-sm shadow-sm">
      <summary className="cursor-pointer font-semibold text-slate-700">Como cada indicador é calculado</summary>
      <dl className="mt-3 grid gap-2 sm:grid-cols-2">
        {Object.entries(items).map(([k, v]) => (
          <div key={k}><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{k.replaceAll("_", " ")}</dt><dd className="text-slate-700">{v}</dd></div>
        ))}
      </dl>
    </details>
  );
}

export function EmptyState({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
      <p className="font-semibold text-slate-800">{title}</p>
      <p className="mt-1 text-sm text-slate-500">{text}</p>
    </div>
  );
}

export function Pager({ total, shown, more, loading, onMore, noun }: { total: number; shown: number; more: boolean; loading: boolean; onMore: () => void; noun: string }) {
  return (
    <div className="flex flex-col items-center gap-2 pt-2 text-sm text-slate-500">
      <p aria-live="polite">Mostrando {shown.toLocaleString("pt-BR")} de {total.toLocaleString("pt-BR")} {noun}</p>
      {more && <button type="button" className={secondaryButton} onClick={onMore} disabled={loading}>{loading ? "Carregando..." : "Carregar mais"}</button>}
    </div>
  );
}
