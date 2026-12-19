// Missão 04: calendário mensal das avaliações (liberações e encerramentos) no fuso horário da igreja.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, ChevronLeft, ChevronRight, Flag, PlayCircle } from "lucide-react";
import type { Situation } from "../types";
import { SituationBadge } from "./shared";
import { SITUATION_STYLE } from "../situation";
import { dayKey, formatInZone } from "../timezone";

export type CalendarItem = { id: string; titulo: string; situacao: Situation; libera_em: string | null; encerra_em: string | null; subtitulo?: string };
type Mark = { item: CalendarItem; kind: "inicio" | "fim"; at: string };

const WEEK = ["D", "S", "T", "Q", "Q", "S", "S"];
const pad = (n: number) => String(n).padStart(2, "0");

export function AssessmentCalendar({ items, timeZone, now }: { items: CalendarItem[]; timeZone: string; now: string }) {
  const today = dayKey(now, timeZone);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState(today);

  const marks = useMemo(() => {
    const map = new Map<string, Mark[]>();
    const add = (m: Mark) => { const k = dayKey(m.at, timeZone); map.set(k, [...(map.get(k) ?? []), m]); };
    for (const item of items) {
      if (item.libera_em) add({ item, kind: "inicio", at: item.libera_em });
      if (item.encerra_em) add({ item, kind: "fim", at: item.encerra_em });
    }
    for (const list of map.values()) list.sort((a, b) => a.at.localeCompare(b.at));
    return map;
  }, [items, timeZone]);

  const [y, m] = month.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: Array<string | null> = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => month + "-" + pad(i + 1))];
  const shift = (delta: number) => {
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setMonth(d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1));
  };
  const title = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
  const dayMarks = marks.get(selected) ?? [];
  const selectedLabel = new Intl.DateTimeFormat("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(selected + "T12:00:00Z"));

  return (
    <section aria-label="Calendário de avaliações" className="space-y-3">
      <div className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm sm:p-5">
        <div className="mb-3 flex items-center gap-2">
          <button type="button" onClick={() => shift(-1)} aria-label="Mês anterior" className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100"><ChevronLeft size={20} aria-hidden /></button>
          <h2 className="flex-1 text-center text-base font-bold text-slate-900 first-letter:uppercase" aria-live="polite">{title}</h2>
          <button type="button" onClick={() => shift(1)} aria-label="Próximo mês" className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100"><ChevronRight size={20} aria-hidden /></button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold uppercase text-slate-400" aria-hidden>
          {WEEK.map((d, i) => <span key={i}>{d}</span>)}
        </div>
        <div role="grid" className="mt-1 grid grid-cols-7 gap-1">
          {cells.map((key, i) => {
            if (!key) return <span key={"e" + i} />;
            const list = marks.get(key) ?? [];
            const isSel = key === selected, isToday = key === today;
            return (
              <button
                key={key}
                type="button"
                role="gridcell"
                aria-selected={isSel}
                aria-label={Number(key.slice(8)) + (list.length ? ", " + list.length + " evento(s)" : "")}
                onClick={() => setSelected(key)}
                className={"flex aspect-square min-h-[42px] flex-col items-center justify-start rounded-xl pt-1.5 text-sm transition sm:aspect-auto sm:h-20 " + (isSel ? "bg-blue-600 text-white shadow-sm" : isToday ? "bg-blue-50 font-bold text-blue-700" : "text-slate-700 hover:bg-slate-50")}
              >
                <span>{Number(key.slice(8))}</span>
                <span className="mt-1 flex flex-wrap justify-center gap-0.5">
                  {list.slice(0, 4).map((mk, j) => <span key={j} className={"h-1.5 w-1.5 rounded-full " + (isSel ? "bg-white" : SITUATION_STYLE[mk.item.situacao].dot)} />)}
                </span>
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
          {(["AGENDADA", "DISPONIVEL", "ENCERRADA", "RASCUNHO"] as Situation[]).map(s => (
            <span key={s} className="inline-flex items-center gap-1"><span className={"h-2 w-2 rounded-full " + SITUATION_STYLE[s].dot} aria-hidden /> {SITUATION_STYLE[s].plural}</span>
          ))}
        </div>
      </div>

      <div>
        <h3 className="mb-2 text-sm font-bold text-slate-700 first-letter:uppercase">{selectedLabel}</h3>
        {dayMarks.length === 0 ? (
          <p className="flex items-center gap-2 rounded-2xl border border-dashed border-slate-200 bg-white p-4 text-sm text-slate-500"><CalendarDays size={16} aria-hidden /> Nenhuma liberação ou encerramento neste dia.</p>
        ) : (
          <ul className="space-y-2">
            {dayMarks.map((mk, i) => (
              <li key={mk.item.id + mk.kind + i}>
                <Link to={"/avaliacoes/" + mk.item.id} className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm hover:border-blue-200">
                  <span className={"flex h-10 w-10 shrink-0 items-center justify-center rounded-xl " + (mk.kind === "inicio" ? "bg-emerald-50 text-emerald-700" : "bg-blue-50 text-blue-700")}>
                    {mk.kind === "inicio" ? <PlayCircle size={18} aria-hidden /> : <Flag size={18} aria-hidden />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-900">{mk.item.titulo}</span>
                    <span className="block truncate text-xs text-slate-500">{(mk.kind === "inicio" ? "Liberação " : "Encerramento ") + formatInZone(mk.at, timeZone, { timeStyle: "short" })}{mk.item.subtitulo ? " · " + mk.item.subtitulo : ""}</span>
                  </span>
                  <SituationBadge situation={mk.item.situacao} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
