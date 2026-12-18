import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Archive, ArchiveRestore, ArrowLeft, ChevronDown, Copy, Download, Filter, Library, Loader2, Pencil, Plus, Search, X,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import { AssessmentService } from "../services/AssessmentService";
import { BankService, QuestionService } from "../services/QuestionService";
import type { Assessment, BankFilters, Difficulty, Question, QuestionType } from "../types";
import { DIFFICULTY_LABEL, DIFFICULTY_TONE, QUESTION_TYPES, TYPE_LABEL } from "../questionFormat";
import { ErrorBlock, LoadingBlock } from "../components/shared";
import { QuestionBody } from "../components/QuestionsSection";
import { BibleReferenceChips } from "../components/BibleReference";
import { useAssessmentScope } from "../useAssessmentScope";
import { formatDateTime } from "../format";
import { inputClass, primaryButton } from "../ui";

export function QuestionBankPage() {
  const [params] = useSearchParams();
  const importTo = params.get("importar");
  const navigate = useNavigate();
  const { scope, error: scopeError } = useAssessmentScope();
  const [filters, setFilters] = useState<BankFilters>({ situacao: "ativas" });
  const [search, setSearch] = useState("");
  const [data, setData] = useState<{ key: string; items: Question[]; categorias: string[] } | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [showFilters, setShowFilters] = useState(false);
  const [target, setTarget] = useState<{ id: string; titulo: string } | null>(null);
  const [picker, setPicker] = useState(false);
  const [working, setWorking] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [confirmArchive, setConfirmArchive] = useState<Question | null>(null);

  const query = useMemo(() => ({ ...filters, q: search.trim() || undefined }), [filters, search]);
  const key = JSON.stringify(query) + revision;

  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      BankService.list(query)
        .then(r => { if (active) { setError(""); setData({ key, ...r }); } })
        .catch(e => { if (active) setError(e instanceof Error ? e.message : "Não foi possível carregar o banco de questões."); });
    }, search ? 300 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [query, key, search]);

  useEffect(() => {
    if (!importTo) return;
    AssessmentService.get(importTo).then(a => setTarget({ id: a.id, titulo: a.titulo })).catch(() => setTarget(null));
  }, [importTo]);

  const loading = !data || data.key !== key;
  const items = data?.items ?? [];
  const activeFilters = Object.entries(filters).filter(([k, v]) => v && k !== "situacao").length;
  const set = (k: keyof BankFilters, v: string) => setFilters(f => ({ ...f, [k]: v || undefined }));
  const toggle = (id: string) => setSelected(s => (s.includes(id) ? s.filter(x => x !== id) : [...s, id]));

  async function importSelected(assessmentId: string) {
    setWorking("import");
    try {
      const r = await QuestionService.importFromBank(assessmentId, selected);
      toast.success((r.importadas ?? selected.length) + " questão(ões) importada(s) como cópias independentes.");
      navigate("/avaliacoes/" + assessmentId + "#questoes");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível importar.");
    } finally {
      setWorking(null);
    }
  }

  async function act(id: string, action: () => Promise<unknown>, message: string) {
    setWorking(id);
    try { await action(); toast.success(message); setRevision(r => r + 1); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Não foi possível concluir a operação."); }
    finally { setWorking(null); }
  }

  if (scopeError) return <ErrorBlock message={scopeError} />;

  return (
    <div className="space-y-4 sm:space-y-6">
      {importTo ? (
        <Link to={"/avaliacoes/" + importTo + "#questoes"} className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700"><ArrowLeft size={18} aria-hidden /> Voltar à avaliação</Link>
      ) : (
        <Link to="/avaliacoes" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700"><ArrowLeft size={18} aria-hidden /> Avaliações</Link>
      )}
      <PageHeader title="Banco de questões" icon={Library} subtitle={importTo ? "Selecione as questões que deseja copiar para a avaliação." : "Questões reutilizáveis da sua igreja. Ao importar, a avaliação recebe uma cópia independente."} />

      {importTo && (
        <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
          Importando para <span className="font-bold">{target?.titulo ?? "a avaliação"}</span>. Alterações futuras no banco não modificam a avaliação.
        </div>
      )}

      <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm sm:p-4">
        <div className="flex gap-2">
          <label className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" aria-hidden />
            <input type="search" value={search} onChange={e => setSearch(e.target.value)} maxLength={100} placeholder="Pesquisar questões" aria-label="Pesquisar questões" className={inputClass + " pl-11"} />
          </label>
          <button type="button" onClick={() => setShowFilters(v => !v)} aria-expanded={showFilters} aria-label="Filtros" className="relative inline-flex h-12 shrink-0 items-center gap-1.5 rounded-xl bg-white px-3.5 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50">
            <Filter size={18} aria-hidden /> <span className="hidden sm:inline">Filtros</span>
            {activeFilters > 0 && <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-[11px] font-bold text-white">{activeFilters}</span>}
            <ChevronDown size={16} className={"transition " + (showFilters ? "rotate-180" : "")} aria-hidden />
          </button>
          {!importTo && <Link to="/avaliacoes/banco/nova" aria-label="Nova questão" className={primaryButton + " h-12 shrink-0"}><Plus size={18} aria-hidden /> <span className="hidden sm:inline">Nova questão</span></Link>}
        </div>
        {showFilters && (
          <div className="grid gap-2 sm:grid-cols-3">
            <select aria-label="Tipo" className={inputClass} value={filters.tipo ?? ""} onChange={e => set("tipo", e.target.value)}>
              <option value="">Todos os tipos</option>
              {QUESTION_TYPES.map(t => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
            </select>
            <select aria-label="Dificuldade" className={inputClass} value={filters.dificuldade ?? ""} onChange={e => set("dificuldade", e.target.value)}>
              <option value="">Todas as dificuldades</option>
              {(Object.keys(DIFFICULTY_LABEL) as Difficulty[]).map(d => <option key={d} value={d}>{DIFFICULTY_LABEL[d]}</option>)}
            </select>
            <select aria-label="Categoria" className={inputClass} value={filters.categoria ?? ""} onChange={e => set("categoria", e.target.value)}>
              <option value="">Todas as categorias</option>
              {(data?.categorias ?? []).map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <input aria-label="Referência bíblica" className={inputClass} value={filters.referencia ?? ""} onChange={e => set("referencia", e.target.value)} maxLength={100} placeholder="Referência bíblica (ex.: Lucas)" />
            <select aria-label="Trimestre" className={inputClass} value={filters.trimestre_id ?? ""} onChange={e => set("trimestre_id", e.target.value)}>
              <option value="">Todos os trimestres</option>
              {(scope?.trimestres ?? []).map(t => <option key={t.id} value={t.id}>{t.numero}º trimestre de {t.ano}</option>)}
            </select>
            {!importTo && (
              <select aria-label="Situação" className={inputClass} value={filters.situacao} onChange={e => { setSelected([]); setFilters(f => ({ ...f, situacao: e.target.value as BankFilters["situacao"] })); }}>
                <option value="ativas">Questões ativas</option>
                <option value="arquivadas">Questões arquivadas</option>
              </select>
            )}
            {activeFilters > 0 && <button type="button" onClick={() => setFilters(f => ({ situacao: f.situacao }))} className="inline-flex h-11 items-center gap-1 text-sm font-semibold text-blue-700 sm:col-span-3"><X size={16} aria-hidden /> Limpar filtros</button>}
          </div>
        )}
      </div>

      {error && <ErrorBlock message={error} />}
      {!error && loading && !data && <LoadingBlock label="Carregando banco de questões..." />}
      {!error && data && (
        <>
          <div className="flex items-center justify-between text-sm text-slate-500">
            <span>{items.length} questão(ões){loading && <Loader2 className="ml-2 inline h-4 w-4 animate-spin" aria-hidden />}</span>
            {filters.situacao === "ativas" && items.length > 0 && (
              <button type="button" onClick={() => setSelected(selected.length === items.length ? [] : items.map(i => i.id))} className="font-semibold text-blue-700">
                {selected.length === items.length ? "Desmarcar todas" : "Selecionar todas"}
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center">
              <Library className="mb-3 h-10 w-10 text-slate-300" aria-hidden />
              <p className="font-semibold text-slate-700">Nenhuma questão encontrada</p>
              <p className="mt-1 max-w-sm text-sm text-slate-500">Crie questões aqui ou use “Adicionar ao banco” no editor de uma avaliação.</p>
            </div>
          ) : (
            <ul className="space-y-3">
              {items.map(q => (
                <li key={q.id}>
                  <BankCard
                    question={q}
                    trimester={scope?.trimestres.find(t => t.id === q.trimestre_id)}
                    selectable={filters.situacao === "ativas"}
                    selected={selected.includes(q.id)}
                    onToggle={() => toggle(q.id)}
                    busy={working === q.id}
                    onDuplicate={() => act(q.id, () => BankService.duplicate(q.id), "Questão duplicada no banco.")}
                    onArchive={() => (q.arquivada ? act(q.id, () => BankService.archive(q.id, q.versao, false), "Questão reativada.") : setConfirmArchive(q))}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {selected.length > 0 && (
        <div className="sticky bottom-0 z-30 -mx-3 border-t border-slate-200 bg-white/95 px-3 py-3 shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur sm:-mx-4 md:-mx-5 lg:-mx-6">
          <div className="mx-auto flex max-w-3xl items-center gap-2">
            <span className="min-w-0 flex-1 text-sm font-semibold text-slate-700">{selected.length} selecionada(s)</span>
            <button type="button" onClick={() => setSelected([])} className="h-11 rounded-xl px-3 text-sm font-semibold text-slate-600 hover:bg-slate-100">Limpar</button>
            <button type="button" disabled={working === "import"} onClick={() => (importTo ? importSelected(importTo) : setPicker(true))} className={primaryButton}>
              {working === "import" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download size={18} aria-hidden />} {importTo ? "Importar" : "Importar para avaliação"}
            </button>
          </div>
        </div>
      )}

      {picker && <AssessmentPicker onClose={() => setPicker(false)} onPick={id => { setPicker(false); importSelected(id); }} />}

      <ConfirmDialog
        open={!!confirmArchive}
        title="Arquivar questão?"
        description="Ela deixa de aparecer nas pesquisas e não poderá ser importada. Avaliações que já usam cópias desta questão não são afetadas. Você pode reativá-la depois."
        confirmText="Arquivar"
        onConfirm={() => { const q = confirmArchive!; setConfirmArchive(null); act(q.id, () => BankService.archive(q.id, q.versao, true), "Questão arquivada."); }}
        onCancel={() => setConfirmArchive(null)}
      />
    </div>
  );
}

type BankCardProps = {
  question: Question;
  trimester?: { numero: number; ano: number };
  selectable: boolean;
  selected: boolean;
  busy: boolean;
  onToggle: () => void;
  onDuplicate: () => void;
  onArchive: () => void;
};

function BankCard({ question: q, trimester, selectable, selected, busy, onToggle, onDuplicate, onArchive }: BankCardProps) {
  const [open, setOpen] = useState(false);
  return (
    <article className={"rounded-2xl border bg-white p-4 shadow-sm transition " + (selected ? "border-blue-400 ring-2 ring-blue-100" : "border-slate-200/80")}>
      <div className="flex items-start gap-3">
        {selectable && (
          <input type="checkbox" checked={selected} onChange={onToggle} aria-label={"Selecionar questão: " + q.enunciado.slice(0, 60)} className="mt-1 h-6 w-6 shrink-0 cursor-pointer rounded-md border-slate-300 accent-blue-600" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">{TYPE_LABEL[q.tipo as QuestionType]}</span>
            {q.dificuldade && <span className={"rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset " + DIFFICULTY_TONE[q.dificuldade]}>{DIFFICULTY_LABEL[q.dificuldade]}</span>}
            {q.categoria && <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-bold text-violet-700">{q.categoria}</span>}
            {trimester && <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700">{trimester.numero}º tri/{trimester.ano}</span>}
            {q.arquivada && <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[11px] font-bold text-zinc-500">Arquivada</span>}
          </div>
          <button type="button" onClick={() => setOpen(v => !v)} aria-expanded={open} className="mt-2 block w-full text-left">
            <p className={"text-[15px] font-medium leading-6 text-slate-900 " + (open ? "" : "line-clamp-3")}>{q.enunciado}</p>
            <span className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-blue-700">{open ? "Ocultar detalhes" : "Ver alternativas e gabarito"} <ChevronDown size={14} className={open ? "rotate-180" : ""} aria-hidden /></span>
          </button>
          {open && <div className="-mt-3"><QuestionBody question={{ ...q, enunciado: "" }} showAnswers /></div>}
          {q.referencia_biblica && <div className="mt-2"><BibleReferenceChips text={q.referencia_biblica} compact /></div>}
          <p className="mt-2 text-xs text-slate-500">{q.criador_nome ?? "—"} · atualizada em {formatDateTime(q.updated_at)}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-2">
        {q.pode_editar && !q.arquivada && <Link to={"/avaliacoes/banco/" + q.id} className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-blue-700 hover:bg-blue-50"><Pencil size={16} aria-hidden /> Editar</Link>}
        {!q.arquivada && <button type="button" disabled={busy} onClick={onDuplicate} className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"><Copy size={16} aria-hidden /> Duplicar</button>}
        {q.pode_editar && (
          <button type="button" disabled={busy} onClick={onArchive} className="ml-auto inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50">
            {q.arquivada ? <ArchiveRestore size={16} aria-hidden /> : <Archive size={16} aria-hidden />} {q.arquivada ? "Reativar" : "Arquivar"}
          </button>
        )}
        {busy && <Loader2 className="h-4 w-4 animate-spin text-blue-600" aria-label="Processando" />}
      </div>
    </article>
  );
}

function AssessmentPicker({ onClose, onPick }: { onClose: () => void; onPick: (id: string) => void }) {
  const [items, setItems] = useState<Assessment[] | null>(null);
  useEffect(() => {
    AssessmentService.list(["RASCUNHO", "AGENDADA"])
      .then(list => setItems((list as Assessment[]).filter(a => a.pode_editar)))
      .catch(() => setItems([]));
  }, []);
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-900/40 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Escolher avaliação" onClick={e => e.stopPropagation()} className="max-h-[80vh] w-full overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-w-md sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="text-base font-bold text-slate-900">Importar para qual avaliação?</h2>
          <button type="button" onClick={onClose} aria-label="Fechar" className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"><X size={18} aria-hidden /></button>
        </div>
        <div className="max-h-[60vh] overflow-y-auto p-3">
          {!items && <p className="p-3 text-sm text-slate-500">Carregando...</p>}
          {items?.length === 0 && <p className="p-3 text-sm text-slate-500">Nenhuma avaliação em rascunho que você possa editar.</p>}
          {items?.map(a => (
            <button key={a.id} type="button" onClick={() => onPick(a.id)} className="flex w-full flex-col rounded-xl px-3 py-3 text-left hover:bg-slate-50">
              <span className="font-semibold text-slate-900">{a.titulo}</span>
              <span className="text-xs text-slate-500">{a.classes.map(c => c.nome).join(", ")} · {a.total_questoes} questão(ões)</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
