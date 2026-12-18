import { useEffect, useState } from "react";
import { BookOpen, ExternalLink, Loader2, RefreshCcw, X } from "lucide-react";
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

// Mensagens para o leitor: sem detalhes técnicos (chaves, etapas ou códigos da API).
function friendlyError(message: string) {
  if (/indisponível durante esta avaliação/i.test(message)) return message;
  if (/inválid|não encontrad|não suportad/i.test(message)) return "Não encontramos esta passagem nesta tradução. Confira a referência.";
  return "A leitura bíblica está indisponível no momento. Tente novamente em instantes ou consulte a fonte externa.";
}

function BiblePassageSheet({ reference, onClose }: { reference: ReferenciaBiblica; onClose: () => void }) {
  const [version, setVersion] = useState(BibleService.obterTraducaoPreferida());
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ key: string; passage?: PassagemBiblica; error?: string } | null>(null);
  const key = reference.original + "|" + version + "|" + attempt;

  useEffect(() => {
    let active = true;
    BibleService.buscarPassagem(reference, version)
      .then(passage => { if (active) setState({ key, passage }); })
      .catch(e => { if (active) setState({ key, error: friendlyError(e instanceof Error ? e.message : "") }); });
    return () => { active = false; };
  }, [reference, version, key]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const current = state?.key === key ? state : null;
  const external = BibleService.obterLinkExterno(reference, version);
  const choose = (codigo: string) => { setVersion(codigo); BibleService.salvarTraducaoPreferida(codigo); };
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/40 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={"Leitura de " + reference.original} onClick={e => e.stopPropagation()} className="flex max-h-[88vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-w-lg sm:rounded-3xl">
        <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-slate-200 sm:hidden" aria-hidden />
        <div className="flex items-start gap-3 px-5 pb-3 pt-3">
          <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><BookOpen size={20} aria-hidden /></span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-wide text-indigo-600">Leitura bíblica</p>
            <h2 className="truncate text-lg font-extrabold text-slate-900">{current?.passage?.referencia ?? reference.original}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"><X size={20} aria-hidden /></button>
        </div>
        <div role="radiogroup" aria-label="Tradução" className="mx-5 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
          {BibleService.listarTraducoes().map(t => (
            <button key={t.codigo} type="button" role="radio" aria-checked={version === t.codigo} title={t.nome} onClick={() => choose(t.codigo)} className={"min-h-[40px] rounded-lg text-sm font-bold transition " + (version === t.codigo ? "bg-white text-indigo-700 shadow-sm" : "text-slate-600 hover:text-slate-900")}>
              {t.abreviacao}
            </button>
          ))}
        </div>
        <div className="mt-3 min-h-[160px] flex-1 overflow-y-auto border-t border-slate-100 px-5 py-4" aria-live="polite">
          {!current && (
            <div role="status" className="space-y-2.5" aria-label="Carregando passagem">
              <p className="flex items-center gap-2 text-sm font-medium text-slate-500"><Loader2 className="h-4 w-4 animate-spin text-indigo-600" aria-hidden /> Carregando passagem...</p>
              <div className="h-4 w-full animate-pulse rounded bg-slate-100" />
              <div className="h-4 w-11/12 animate-pulse rounded bg-slate-100" />
              <div className="h-4 w-4/5 animate-pulse rounded bg-slate-100" />
            </div>
          )}
          {current?.error && (
            <div className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">
              <p className="font-semibold">{current.error}</p>
              <button type="button" onClick={() => setAttempt(n => n + 1)} className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-xl bg-white px-3 text-sm font-semibold text-amber-900 ring-1 ring-amber-200 hover:bg-amber-100"><RefreshCcw size={15} aria-hidden /> Tentar novamente</button>
            </div>
          )}
          {current?.passage && (
            <>
              <p className="font-serif text-[17px] leading-8 text-slate-800">
                {current.passage.versiculos.map(v => (
                  <span key={v.versiculo}><sup className="mr-1 font-sans text-[11px] font-bold text-indigo-600">{v.versiculo}</sup>{v.texto} </span>
                ))}
              </p>
              <p className="mt-4 text-xs text-slate-500">{current.passage.traducao.nome} · {current.passage.traducao.atribuicao}</p>
            </>
          )}
        </div>
        {external && (
          <div className="border-t border-slate-100 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <a href={external} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-semibold text-indigo-700 hover:underline"><ExternalLink size={15} aria-hidden /> Consultar {version} na fonte externa</a>
          </div>
        )}
      </div>
    </div>
  );
}
