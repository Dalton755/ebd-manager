// Missão 07: gráficos leves em SVG/HTML (sem bibliotecas), com dica ao passar o mouse ou tocar e alternativa em tabela.
// Cores: série 1 azul #257de0, série 2 laranja #f47230 (paleta categórica validada para daltonismo); textos sempre em tons de cinza.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { BarChart3, Medal, Table2 } from "lucide-react";
import { formatNumber, formatPercent } from "../grading";
import { SERIES } from "../analytics";


function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(entries => setWidth(Math.floor(entries[0].contentRect.width)));
    ro.observe(el);
    setWidth(Math.floor(el.getBoundingClientRect().width));
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

export function ChartCard({ title, subtitle, table, children, actions }: { title: string; subtitle?: string; table?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
      <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-bold text-slate-900">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs leading-5 text-slate-500">{subtitle}</p>}
        </div>
        <div className="flex items-center gap-1.5">
          {actions}
          {table && (
            <button type="button" onClick={() => setAsTable(v => !v)} aria-pressed={asTable}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50">
              {asTable ? <><BarChart3 size={14} aria-hidden /> Gráfico</> : <><Table2 size={14} aria-hidden /> Tabela</>}
            </button>
          )}
        </div>
      </header>
      {asTable ? <div className="overflow-x-auto">{table}</div> : children}
    </section>
  );
}

export function EmptyChart({ text = "Ainda não há resultados finais para estes filtros." }: { text?: string }) {
  return <p className="flex min-h-[140px] items-center justify-center rounded-xl bg-slate-50 px-4 text-center text-sm text-slate-500">{text}</p>;
}

type Point = { label: string; value: number | null; detail?: string };

// Linha única (aproveitamento 0–100%), marcadores de 8px e linha-guia com dica ao passar o mouse.
export function LineChart({ points, label = "Média", reference }: { points: Point[]; label?: string; reference?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const valid = points.filter(p => p.value !== null);
  if (!valid.length) return <EmptyChart />;
  const H = 220, padL = 36, padR = 14, padT = 12, padB = 28;
  const w = Math.max(width, 260);
  const innerW = w - padL - padR, innerH = H - padT - padB;
  const x = (i: number) => padL + (points.length === 1 ? innerW / 2 : (i * innerW) / (points.length - 1));
  const y = (v: number) => padT + innerH - (v / 100) * innerH;
  const path = points.map((p, i) => (p.value === null ? null : [x(i), y(p.value)])).filter(Boolean).map((c, i) => (i ? "L" : "M") + c![0].toFixed(1) + " " + c![1].toFixed(1)).join(" ");
  const step = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(innerW / 64))));
  const onMove = (clientX: number, rect: DOMRect) => {
    const rel = clientX - rect.left - padL;
    const i = points.length === 1 ? 0 : Math.round((rel / innerW) * (points.length - 1));
    setHover(Math.max(0, Math.min(points.length - 1, i)));
  };
  const h = hover !== null ? points[hover] : null;
  return (
    <div ref={ref} className="relative w-full">
      <svg width={w} height={H} role="img" aria-label={label + " por período"} className="block touch-none select-none"
        onMouseMove={e => onMove(e.clientX, e.currentTarget.getBoundingClientRect())} onMouseLeave={() => setHover(null)}
        onTouchStart={e => onMove(e.touches[0].clientX, e.currentTarget.getBoundingClientRect())} onTouchMove={e => onMove(e.touches[0].clientX, e.currentTarget.getBoundingClientRect())}>
        {[0, 25, 50, 75, 100].map(t => (
          <g key={t}>
            <line x1={padL} x2={w - padR} y1={y(t)} y2={y(t)} stroke="#eef0f3" strokeWidth={1} />
            <text x={padL - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="#6b7280">{t}%</text>
          </g>
        ))}
        {reference !== undefined && <line x1={padL} x2={w - padR} y1={y(reference)} y2={y(reference)} stroke="#9ca3af" strokeDasharray="4 4" strokeWidth={1} />}
        <path d={path} fill="none" stroke={SERIES.blue} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => p.value === null ? null : (
          <circle key={i} cx={x(i)} cy={y(p.value)} r={hover === i ? 5.5 : 4} fill={SERIES.blue} stroke="#fff" strokeWidth={2} />
        ))}
        {points.map((p, i) => i % step === 0 || i === points.length - 1 ? (
          <text key={"l" + i} x={x(i)} y={H - 8} textAnchor="middle" fontSize={11} fill="#6b7280">{p.label}</text>
        ) : null)}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + innerH} stroke="#9ca3af" strokeWidth={1} />}
      </svg>
      {h && hover !== null && (
        <div role="status" className="pointer-events-none absolute top-1 z-10 max-w-[220px] -translate-x-1/2 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs text-white shadow-lg"
          style={{ left: Math.min(Math.max(x(hover), 90), w - 90) }}>
          <p className="font-semibold">{h.label}</p>
          <p>{label}: {formatPercent(h.value)}</p>
          {h.detail && <p className="text-slate-300">{h.detail}</p>}
        </div>
      )}
      {reference !== undefined && <p className="mt-1 text-[11px] text-slate-500">Linha tracejada: referência de {reference}%.</p>}
    </div>
  );
}

// Histograma em faixas de 10 pontos percentuais (uma cor, barras com cantos de 4px e 2px de espaço).
export function Histogram({ buckets, unit = "resultado(s)" }: { buckets: Array<{ faixa: string; alunos: number; de?: number }>; unit?: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...buckets.map(b => b.alunos), 0);
  if (!max) return <EmptyChart />;
  return (
    <div>
      <div className="relative flex h-44 items-end gap-[2px] border-b border-slate-200" role="img" aria-label="Distribuição das notas por faixa de aproveitamento">
        {buckets.map((b, i) => (
          <div key={b.faixa} className="relative flex h-full flex-1 items-end" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => setHover(h => h === i ? null : i)}>
            <div className="w-full rounded-t-[4px] transition-opacity" style={{ height: (b.alunos / max) * 100 + "%", minHeight: b.alunos ? 3 : 0, background: SERIES.blue, opacity: hover === null || hover === i ? 1 : 0.55 }} />
            {hover === i && (
              <div role="status" className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs text-white shadow-lg">
                {b.faixa}%: {b.alunos} {unit}
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-[2px] text-center text-[10px] text-slate-500">
        {buckets.map((b, i) => <span key={b.faixa} className="flex-1">{i % 2 === 0 ? b.de ?? b.faixa.split("–")[0] : ""}</span>)}
      </div>
      <p className="mt-1 text-center text-[11px] text-slate-500">Aproveitamento (%)</p>
    </div>
  );
}

// Barras horizontais (0–100%) com rótulo do valor e marcador opcional de referência.
export function BarList({ rows, reference }: { rows: Array<{ key: string; label: string; value: number | null; hint?: string; badge?: ReactNode }>; reference?: number }) {
  if (!rows.some(r => r.value !== null)) return <EmptyChart />;
  return (
    <ul className="space-y-3">
      {rows.map(r => (
        <li key={r.key} title={r.hint}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
            <span className="flex min-w-0 items-center gap-2"><span className="truncate font-semibold text-slate-800">{r.label}</span>{r.badge}</span>
            <span className="shrink-0 tabular-nums font-semibold text-slate-900">{r.value === null ? "Sem dados" : formatPercent(r.value)}</span>
          </div>
          <div className="relative h-3 rounded-[4px] bg-slate-100">
            {r.value !== null && <div className="h-3 rounded-[4px]" style={{ width: Math.max(1, r.value) + "%", background: SERIES.blue }} />}
            {reference !== undefined && <span className="absolute -top-1 h-5 w-px bg-slate-500" style={{ left: reference + "%" }} aria-hidden />}
          </div>
          {r.hint && <p className="mt-0.5 text-[11px] text-slate-500">{r.hint}</p>}
        </li>
      ))}
      {reference !== undefined && <li className="text-[11px] text-slate-500">Traço vertical: referência de {reference}%.</li>}
    </ul>
  );
}

// Barra empilhada de acertos, erros e em branco (legenda sempre visível; cor nunca sozinha).
export function StackedBar({ parts }: { parts: Array<{ label: string; value: number | null; color: string }> }) {
  const total = parts.reduce((s, p) => s + (p.value ?? 0), 0);
  if (!total) return <p className="text-xs text-slate-500">Sem respostas válidas.</p>;
  return (
    <div>
      <div className="flex h-2.5 gap-[2px] overflow-hidden rounded-[4px]" role="img" aria-label={parts.map(p => p.label + " " + formatPercent(p.value)).join(", ")}>
        {parts.map(p => (p.value ? <span key={p.label} style={{ width: (p.value / total) * 100 + "%", background: p.color }} title={p.label + ": " + formatPercent(p.value)} /> : null))}
      </div>
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
        {parts.map(p => <span key={p.label} className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: p.color }} aria-hidden />{p.label} {formatPercent(p.value)}</span>)}
      </div>
    </div>
  );
}

export function Legend({ items }: { items: Array<{ label: string; color: string }> }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
      {items.map(i => <span key={i.label} className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} aria-hidden />{i.label}</span>)}
    </div>
  );
}

// Pódio das três primeiras posições (empates mostram todos os alunos da posição).
export function Podium({ rows }: { rows: Array<{ posicao: number; nome: string; media: number; classe?: string | null; voce?: boolean }> }) {
  const places = [2, 1, 3].map(p => ({ p, people: rows.filter(r => r.posicao === p) }));
  if (!rows.length) return null;
  const style: Record<number, { h: string; ring: string; label: string }> = {
    1: { h: "h-28 sm:h-32", ring: "bg-gradient-to-b from-amber-100 to-amber-50 ring-amber-200", label: "1º" },
    2: { h: "h-20 sm:h-24", ring: "bg-gradient-to-b from-slate-100 to-slate-50 ring-slate-200", label: "2º" },
    3: { h: "h-16 sm:h-20", ring: "bg-gradient-to-b from-orange-100 to-orange-50 ring-orange-200", label: "3º" },
  };
  return (
    <div className="grid grid-cols-3 items-end gap-2 sm:gap-4" aria-label="Pódio">
      {places.map(({ p, people }) => (
        <div key={p} className="flex min-w-0 flex-col items-center text-center">
          {people.length ? people.map((r, i) => (
            <div key={i} className="mb-1.5 w-full min-w-0">
              <Medal size={p === 1 ? 28 : 22} className={"mx-auto " + (p === 1 ? "text-amber-500" : p === 2 ? "text-slate-400" : "text-orange-400")} aria-hidden />
              <p className={"truncate text-sm font-bold " + (r.voce ? "text-blue-700" : "text-slate-900")}>{r.nome}{r.voce ? " (você)" : ""}</p>
              <p className="text-xs tabular-nums text-slate-600">{formatNumber(r.media)}%{r.classe ? " · " + r.classe : ""}</p>
            </div>
          )) : <p className="mb-1.5 text-xs text-slate-400">—</p>}
          <div className={"flex w-full items-start justify-center rounded-t-2xl pt-2 text-lg font-extrabold text-slate-700 ring-1 ring-inset " + style[p].h + " " + style[p].ring}>{style[p].label}</div>
        </div>
      ))}
    </div>
  );
}
