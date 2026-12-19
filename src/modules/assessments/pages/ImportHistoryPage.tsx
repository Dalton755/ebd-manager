import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ExternalLink, FileDown, FileText, FileUp, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ImportService, ORIGIN_LABEL, STATUS_LABEL, openOriginal, type ImportRecord, type ImportStatus } from "../services/ImportService";
import { formatDateTime } from "../format";
import { primaryButton } from "../ui";
import { ErrorBlock, LoadingBlock } from "../components/shared";
import { formatBytes } from "../import/extract";

const STATUS_TONE: Record<ImportStatus, string> = {
  RASCUNHO: "bg-amber-50 text-amber-800 ring-amber-200",
  CONCLUIDA: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  CANCELADA: "bg-zinc-100 text-zinc-500 ring-zinc-200",
};
const DEST_LABEL = { NOVA_AVALIACAO: "Nova avaliação", AVALIACAO: "Avaliação existente", BANCO: "Banco de questões" } as const;

// Histórico de importações (Missão 03). Professores veem as próprias; administração e superintendência, as da igreja.
export function ImportHistoryPage() {
  const [items, setItems] = useState<ImportRecord[] | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<ImportStatus | "">("");
  const [opening, setOpening] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    ImportService.list(status || undefined)
      .then(r => { if (active) setItems(r.items); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Não foi possível carregar o histórico."); });
    return () => { active = false; };
  }, [status]);

  async function open(rec: ImportRecord) {
    setOpening(rec.id);
    try { await openOriginal(rec); } catch (e) { toast.error(e instanceof Error ? e.message : "Não foi possível abrir o original."); }
    finally { setOpening(null); }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link to="/avaliacoes/importar" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700"><ArrowLeft size={18} aria-hidden /> Importar documento</Link>
      <header className="flex flex-wrap items-end gap-3">
        <div className="flex-1">
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">Histórico de importações</h1>
          <p className="mt-1 text-sm text-slate-500">Documentos importados, quem importou e para onde foram as questões.</p>
        </div>
        <Link to="/avaliacoes/importar" className={primaryButton}><FileUp size={17} aria-hidden /> Nova importação</Link>
      </header>

      <div role="radiogroup" aria-label="Filtrar por situação" className="flex gap-1 overflow-x-auto rounded-xl bg-slate-100 p-1">
        {([["", "Todas"], ["RASCUNHO", "Em andamento"], ["CONCLUIDA", "Concluídas"], ["CANCELADA", "Canceladas"]] as const).map(([v, label]) => (
          <button key={v} type="button" role="radio" aria-checked={status === v} onClick={() => { if (v !== status) { setItems(null); setStatus(v); } }} className={"min-h-[40px] flex-1 whitespace-nowrap rounded-lg px-3 text-sm font-semibold " + (status === v ? "bg-white text-blue-700 shadow-sm" : "text-slate-600")}>{label}</button>
        ))}
      </div>

      {error ? <ErrorBlock message={error} /> : !items ? <LoadingBlock label="Carregando histórico..." /> : !items.length ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">Nenhuma importação {status ? "nesta situação" : "ainda"}.</p>
      ) : (
        <ul className="space-y-3">
          {items.map(r => (
            <li key={r.id} className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600"><FileText size={20} aria-hidden /></span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="min-w-0 truncate text-sm font-bold text-slate-900">{r.nome}</h2>
                    <span className={"rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset " + STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {ORIGIN_LABEL[r.origem]}{r.documento ? " · " + formatBytes(r.documento.tamanho_bytes) : ""} · {formatDateTime(r.created_at)}{r.criador_nome ? " · " + r.criador_nome : ""}
                  </p>
                </div>
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-slate-50 p-2"><dt className="text-[11px] text-slate-500">Identificadas</dt><dd className="text-base font-bold text-slate-900">{r.questoes_identificadas}</dd></div>
                <div className="rounded-xl bg-slate-50 p-2"><dt className="text-[11px] text-slate-500">Importadas</dt><dd className="text-base font-bold text-slate-900">{r.questoes_importadas}</dd></div>
                <div className="rounded-xl bg-slate-50 p-2"><dt className="text-[11px] text-slate-500">Destino</dt><dd className="truncate text-xs font-semibold text-slate-800">{r.destino_tipo ? DEST_LABEL[r.destino_tipo] : "—"}</dd></div>
              </dl>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {r.status === "RASCUNHO" && <Link to={"/avaliacoes/importar?importacao=" + r.id} className="inline-flex min-h-[40px] items-center rounded-xl bg-blue-50 px-3 text-sm font-semibold text-blue-700 hover:bg-blue-100">Continuar</Link>}
                {r.avaliacao_id && <Link to={"/avaliacoes/" + r.avaliacao_id} className="inline-flex min-h-[40px] items-center rounded-xl px-3 text-sm font-semibold text-slate-700 hover:bg-slate-100">{r.avaliacao_titulo ?? "Abrir avaliação"}</Link>}
                {r.destino_tipo === "BANCO" && <Link to="/avaliacoes/banco" className="inline-flex min-h-[40px] items-center rounded-xl px-3 text-sm font-semibold text-slate-700 hover:bg-slate-100">Banco de questões</Link>}
                <span className="ml-auto flex gap-1">
                  {r.tem_original && (
                    <button type="button" onClick={() => open(r)} disabled={opening === r.id} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-60">
                      {opening === r.id ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <FileDown size={15} aria-hidden />} Ver original
                    </button>
                  )}
                  {r.link_origem && (
                    <a href={r.link_origem} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-slate-600 hover:bg-slate-100"><ExternalLink size={15} aria-hidden /> Abrir no Google Docs</a>
                  )}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
