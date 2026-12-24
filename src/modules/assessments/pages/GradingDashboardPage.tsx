import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, ChevronRight, Filter, PenLine, RefreshCcw, X } from "lucide-react";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { ErrorBlock, LoadingBlock } from "../components/shared";
import { StatCard } from "../components/grading";
import { formatDateTime } from "../format";
import { inputClass, secondaryButton } from "../ui";
import { DASHBOARD_FILTERS, GradingService, errorText, formatNumber, formatPercent, type Dashboard, type DashboardItem } from "../grading";

const FILTER_KEYS = ["avaliacao_id", "classe_id", "aluno_id", "de", "ate", "situacao"] as const;

// Datas do filtro: dia inteiro no horário de Brasília (UTC-3, sem horário de verão).
const dayStart = (d: string) => d ? d + "T00:00:00-03:00" : "";
const dayEnd = (d: string) => d ? d + "T23:59:59.999-03:00" : "";

export function GradingDashboardPage() {
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [showFilters, setShowFilters] = useState(false);
  const [more, setMore] = useState<{ itens: DashboardItem[]; pagina: number; tem_mais: boolean; loading: boolean }>({ itens: [], pagina: 1, tem_mais: false, loading: false });
  const query = useMemo(() => {
    const q = new URLSearchParams();
    for (const k of FILTER_KEYS) {
      const v = params.get(k);
      if (!v) continue;
      q.set(k, k === "de" ? dayStart(v) : k === "ate" ? dayEnd(v) : v);
    }
    return q.toString();
  }, [params]);

  useEffect(() => {
    let active = true;
    GradingService.dashboard(new URLSearchParams(query))
      .then(d => { if (active) { setData(d); setMore({ itens: [], pagina: d.pagina, tem_mais: d.tem_mais, loading: false }); setError(""); } })
      .catch(e => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [query, revision]);

  // Carrega a próxima página mantendo os mesmos filtros.
  const loadMore = () => {
    const q = new URLSearchParams(query);
    q.set("pagina", String(more.pagina + 1));
    setMore(m => ({ ...m, loading: true }));
    GradingService.dashboard(q)
      .then(d => setMore(m => ({ itens: [...m.itens, ...d.itens], pagina: d.pagina, tem_mais: d.tem_mais, loading: false })))
      .catch(e => { setMore(m => ({ ...m, loading: false })); setError(errorText(e)); });
  };
  const items = data ? [...data.itens, ...more.itens] : [];

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: true });
  };
  const active = FILTER_KEYS.filter(k => params.get(k)).length;
  const back = "?" + params.toString();
  const ind = data?.indicadores;

  return (
    <div className="space-y-4 sm:space-y-6">
      <Link to="/avaliacoes" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700"><ArrowLeft size={18} aria-hidden /> Avaliações</Link>
      <PageHeader title="Central de correção" icon={PenLine} subtitle="Corrija respostas discursivas, revise notas e acompanhe a divulgação dos resultados." />

      {ind && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-4 xl:grid-cols-7" aria-label="Indicadores">
          <StatCard label="Entregues" value={ind.entregues} />
          <StatCard label="Correções pendentes" value={ind.pendentes} tone={ind.pendentes ? "text-blue-700" : "text-slate-900"} />
          <StatCard label="Corrigidas" value={ind.corrigidas} tone="text-emerald-700" />
          <StatCard label="Resultados divulgados" value={ind.divulgados} tone="text-indigo-700" />
          <StatCard label="Aprovados" value={ind.aprovados} tone="text-emerald-700" />
          <StatCard label="Abaixo da mínima" value={ind.abaixo_minima} tone={ind.abaixo_minima ? "text-rose-700" : "text-slate-900"} />
          <StatCard label="Média de aproveitamento" value={formatPercent(ind.media_aproveitamento)} tone="text-slate-900" />
        </div>
      )}

      <section className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm sm:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Situação" className="-mx-1 flex flex-1 gap-1 overflow-x-auto px-1 pb-1">
            {DASHBOARD_FILTERS.map(f => {
              const selected = (params.get("situacao") ?? "") === f.value;
              return (
                <button key={f.value} type="button" role="tab" aria-selected={selected} onClick={() => set("situacao", f.value)}
                  className={"min-h-[40px] shrink-0 rounded-full px-3.5 text-sm font-semibold transition " + (selected ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200")}>
                  {f.label}
                </button>
              );
            })}
          </div>
          <button type="button" className={secondaryButton} onClick={() => setShowFilters(s => !s)} aria-expanded={showFilters}>
            <Filter size={16} aria-hidden /> Filtros{active ? " (" + active + ")" : ""}
          </button>
          <button type="button" className={secondaryButton} onClick={() => setRevision(r => r + 1)} aria-label="Atualizar"><RefreshCcw size={16} aria-hidden /></button>
        </div>
        {showFilters && data && (
          <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-5">
            <Select label="Avaliação" value={params.get("avaliacao_id") ?? ""} onChange={v => set("avaliacao_id", v)} options={data.opcoes.avaliacoes} />
            <Select label="Classe" value={params.get("classe_id") ?? ""} onChange={v => set("classe_id", v)} options={data.opcoes.classes} />
            <Select label="Aluno" value={params.get("aluno_id") ?? ""} onChange={v => set("aluno_id", v)} options={data.opcoes.alunos} />
            <label className="block text-sm font-semibold text-slate-700">Entregues de
              <input type="date" className={inputClass + " mt-1"} value={params.get("de") ?? ""} onChange={e => set("de", e.target.value)} />
            </label>
            <label className="block text-sm font-semibold text-slate-700">Até
              <input type="date" className={inputClass + " mt-1"} value={params.get("ate") ?? ""} onChange={e => set("ate", e.target.value)} />
            </label>
            {!!active && <button type="button" className={secondaryButton + " sm:col-span-2 lg:col-span-5 lg:justify-self-start"} onClick={() => setParams({}, { replace: true })}><X size={16} aria-hidden /> Limpar filtros</button>}
          </div>
        )}
      </section>

      {error && <ErrorBlock message={error} />}
      {!data && !error && <LoadingBlock label="Carregando correções..." />}
      {data && !data.itens.length && (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">Nenhuma entrega encontrada com estes filtros.</div>
      )}
      {data && !!items.length && (
        <>
          <ul className="grid gap-2.5 lg:grid-cols-2" aria-label="Entregas">
            {items.map(item => <Row key={item.tentativa_id} item={item} back={back} />)}
          </ul>
          <div className="flex flex-col items-center gap-2 pt-1 text-sm text-slate-500">
            <p aria-live="polite">Mostrando {items.length.toLocaleString("pt-BR")} de {data.total.toLocaleString("pt-BR")} entregas</p>
            {more.tem_mais && <button type="button" className={secondaryButton} onClick={loadMore} disabled={more.loading}>{more.loading ? "Carregando..." : "Carregar mais"}</button>}
          </div>
        </>
      )}
    </div>
  );
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: Array<{ id: string; nome: string }> }) {
  return (
    <label className="block text-sm font-semibold text-slate-700">{label}
      <select className={inputClass + " mt-1"} value={value} onChange={e => onChange(e.target.value)}>
        <option value="">Todos</option>
        {options.map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
      </select>
    </label>
  );
}

function Row({ item, back }: { item: DashboardItem; back: string }) {
  const pending = item.correcao_status !== "CONCLUIDA";
  return (
    <li>
      <Link to={"/avaliacoes/correcoes/" + item.tentativa_id + back} className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm transition hover:border-blue-300 hover:shadow sm:p-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="truncate text-slate-900">{item.aluno}</strong>
            {pending
              ? <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-semibold text-blue-700 ring-1 ring-inset ring-blue-200">{item.pendentes ? item.pendentes + " pendente(s)" : "Pendente"}</span>
              : <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">Corrigida</span>}
            {item.divulgado && <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200">Divulgada</span>}
          </div>
          <p className="mt-0.5 truncate text-sm text-slate-600">{item.avaliacao}</p>
          <p className="mt-0.5 text-xs text-slate-500">{[item.classe, "Tentativa " + item.numero, item.status === "EXPIRADA" ? "Entregue pelo tempo" : null, formatDateTime(item.finalizada_em)].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className={"text-lg font-extrabold tabular-nums " + (pending ? "text-slate-400" : item.aprovado === 0 ? "text-rose-700" : "text-slate-900")}>{pending ? "—" : formatNumber(item.nota)}</p>
          <p className="text-[11px] text-slate-500">{pending ? "provisória oculta" : formatPercent(item.percentual)}</p>
        </div>
        <ChevronRight size={18} className="shrink-0 text-slate-400" aria-hidden />
      </Link>
    </li>
  );
}
