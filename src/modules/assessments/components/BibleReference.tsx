import { useEffect, useState } from "react";
import { BookOpen, ExternalLink, Loader2, X } from "lucide-react";
import { BibleService } from "@/modules/bible/services/BibleService";
import type { PassagemBiblica } from "@/modules/bible/types/Bible";
import type { ReferenciaBiblica } from "@/modules/lessons/utils/bibleReferenceParser";
import { bibleReferences } from "../questionFormat";

// Referências bíblicas de uma questão como botões que abrem o leitor bíblico do EBD Manager
// (mesma integração usada na apresentação das lições: /api/bible/passage e traduções ARC/ARA/NAA).
export function BibleReferenceChips({ text, compact = false }: { text: string | null; compact?: boolean }) {
  const [open, setOpen] = useState<ReferenciaBiblica | null>(null);
  const refs = bibleReferences(text);
  if (!text) return null;
  return (
    <>
      <span className="flex flex-wrap gap-1.5">
        {refs.length ? refs.map(r => (
          <button
            key={r.original + r.inicioTexto}
            type="button"
            onClick={() => setOpen(r)}
            className={"inline-flex items-center gap-1 rounded-full bg-indigo-50 font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-200 hover:bg-indigo-100 " + (compact ? "px-2 py-0.5 text-[11px]" : "min-h-[32px] px-3 text-xs")}
          >
            <BookOpen size={compact ? 11 : 13} aria-hidden /> {r.original}
          </button>
        )) : (
          <span className={"inline-flex items-center gap-1 rounded-full bg-slate-100 font-medium text-slate-600 " + (compact ? "px-2 py-0.5 text-[11px]" : "px-3 py-1 text-xs")}>
            <BookOpen size={compact ? 11 : 13} aria-hidden /> {text}
          </span>
        )}
      </span>
      {open && <BiblePassageSheet reference={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function BiblePassageSheet({ reference, onClose }: { reference: ReferenciaBiblica; onClose: () => void }) {
  const [version, setVersion] = useState(BibleService.obterTraducaoPreferida());
  const [state, setState] = useState<{ key: string; passage?: PassagemBiblica; error?: string } | null>(null);
  const key = reference.original + "|" + version;

  useEffect(() => {
    let active = true;
    BibleService.buscarPassagem(reference, version)
      .then(passage => { if (active) setState({ key, passage }); })
      .catch(e => { if (active) setState({ key, error: e instanceof Error ? e.message : "Não foi possível carregar a passagem." }); });
    return () => { active = false; };
  }, [reference, version, key]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const current = state?.key === key ? state : null;
  const external = BibleService.obterLinkExterno(reference, version);
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/40 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={"Leitura de " + reference.original} onClick={e => e.stopPropagation()} className="max-h-[85vh] w-full overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-w-lg sm:rounded-3xl">
        <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
          <BookOpen className="text-indigo-600" size={20} aria-hidden />
          <h2 className="min-w-0 flex-1 truncate text-base font-bold text-slate-900">{current?.passage?.referencia ?? reference.original}</h2>
          <select value={version} onChange={e => { setVersion(e.target.value); BibleService.salvarTraducaoPreferida(e.target.value); }} aria-label="Tradução" className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm font-semibold text-slate-700">
            {BibleService.listarTraducoes().map(t => <option key={t.codigo} value={t.codigo}>{t.abreviacao}</option>)}
          </select>
          <button type="button" onClick={onClose} aria-label="Fechar" className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"><X size={18} aria-hidden /></button>
        </div>
        <div className="max-h-[60vh] overflow-y-auto px-5 py-4 text-[15px] leading-7 text-slate-800">
          {!current && <p className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Carregando passagem...</p>}
          {current?.error && <p className="text-sm text-red-700">{current.error}</p>}
          {current?.passage && (
            <>
              <p>{current.passage.versiculos.map(v => <span key={v.versiculo}><sup className="mr-0.5 text-[10px] font-bold text-indigo-600">{v.versiculo}</sup>{v.texto} </span>)}</p>
              <p className="mt-3 text-xs text-slate-500">{current.passage.traducao.nome} · {current.passage.traducao.atribuicao}</p>
            </>
          )}
          {external && <a href={external} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-indigo-700 hover:underline"><ExternalLink size={14} aria-hidden /> Consultar na fonte externa</a>}
        </div>
      </div>
    </div>
  );
}
