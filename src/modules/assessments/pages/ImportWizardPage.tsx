import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  AlertTriangle, ArrowLeft, BookOpen, CheckCircle2, ClipboardPaste, FileText, FileUp, History, Library, Link2, Loader2, ScanLine, ShieldCheck, Upload, X,
} from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import { extrairReferenciasBiblicas } from "@/modules/lessons/utils/bibleReferenceParser";
import { AssessmentService, newIdempotencyKey } from "../services/AssessmentService";
import { QuestionService } from "../services/QuestionService";
import { GOOGLE_ERRORS, ImportService, ORIGIN_LABEL, openOriginal, type ImportList, type ImportRecord, type PreviousImport } from "../services/ImportService";
import type { Assessment } from "../types";
import { TYPE_LABEL } from "../questionFormat";
import { formatDateTime, formatScore } from "../format";
import { inputClass, primaryButton, secondaryButton, textareaClass } from "../ui";
import { Field, Segmented, Toggle } from "../components/form";
import { ErrorBlock, LoadingBlock } from "../components/shared";
import { ImportReview, ImportStatsBar } from "../components/ImportReview";
import { useAssessmentScope } from "../useAssessmentScope";
import { useUnsavedChanges } from "../useUnsavedChanges";
import { extractFile, fileKind, formatBytes, MIME } from "../import/extract";
import { mergeAnswerKey, parseAnswerKey, parseDocument } from "../import/questionParser";
import {
  blockingProblem, clearLocal, emptyDraft, loadLocal, reviewStats, saveLocal, serverDraft, toQuestionInput,
  type Destination, type ImportDraft, type Step,
} from "../import/draft";

const STEPS: Array<{ n: Step; label: string }> = [
  { n: 1, label: "Selecionar" }, { n: 2, label: "Extrair" }, { n: 3, label: "Reconhecer" }, { n: 4, label: "Revisar" }, { n: 5, label: "Confirmar" },
];
const findRefs = (t: string) => extrairReferenciasBiblicas(t);
const baseName = (name: string) => name.replace(/\.(pdf|docx)$/i, "").trim();
type Done = { record: ImportRecord; total: number };

export function ImportWizardPage() {
  const [params, setParams] = useSearchParams();
  const importId = params.get("importacao");
  const [info, setInfo] = useState<ImportList | null>(null);
  const [draft, setDraft] = useState<ImportDraft | null>(null);
  const [record, setRecord] = useState<ImportRecord | null>(null);
  const [loadError, setLoadError] = useState("");
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    ImportService.list().then(setInfo).catch(e => setLoadError(e instanceof Error ? e.message : "Não foi possível carregar a importação."));
  }, []);

  const start = useCallback((rec: ImportRecord, next: ImportDraft) => {
    setRecord(rec);
    setDraft(next);
    setParams({ importacao: rec.id }, { replace: true });
  }, [setParams]);

  // Retomada: ?importacao=<id> (rascunho salvo, volta do Google Docs ou recarga da página).
  useEffect(() => {
    if (!importId || draft?.importacao_id === importId) return;
    let active = true;
    ImportService.get(importId)
      .then(async ({ importacao }) => {
        if (!active) return;
        setRecord(importacao);
        if (importacao.status !== "RASCUNHO") { setDraft(null); return; }
        const local = loadLocal(importacao.id);
        const remote = importacao.rascunho && typeof importacao.rascunho === "object" ? importacao.rascunho as ImportDraft : null;
        const pick = [local, remote ? { ...remote, texto: importacao.texto_extraido ?? "" } : null]
          .filter((d): d is ImportDraft => !!d && d.versao === 1)
          .sort((a, b) => b.atualizado_em.localeCompare(a.atualizado_em))[0];
        if (pick) { setDraft({ ...pick, texto: pick.texto || importacao.texto_extraido || "" }); return; }
        if (importacao.texto_extraido != null || importacao.origem === "TEXTO" || importacao.origem === "GOOGLE_DOCS") {
          setDraft(emptyDraft(importacao.id, importacao.nome, importacao.origem, importacao.texto_extraido ?? ""));
          return;
        }
        // Arquivo enviado mas ainda não extraído (página recarregada no meio): extrai do original guardado.
        const blob = await ImportService.original(importacao.id);
        const file = new File([blob], importacao.nome, { type: blob.type });
        const result = await extractFile(file);
        await ImportService.patch(importacao.id, result.escaneado ? { status_extracao: "SEM_TEXTO" } : { texto_extraido: result.texto, status_extracao: "CONCLUIDA" }).catch(() => undefined);
        if (active) setDraft({ ...emptyDraft(importacao.id, importacao.nome, importacao.origem, result.escaneado ? "" : result.texto), escaneado: result.escaneado });
      })
      .catch(e => { if (active) setLoadError(e instanceof Error ? e.message : "Não foi possível retomar a importação."); })
      .finally(() => { if (active) setLoadedId(importId); });
    return () => { active = false; };
  }, [importId, draft?.importacao_id]);

  // Rascunho salvo no aparelho a cada mudança e no servidor alguns segundos depois.
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!draft) return;
    saveLocal(draft);
    if (draft.etapa < 3) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      ImportService.patch(draft.importacao_id, { rascunho: serverDraft(draft) }).catch(() => undefined);
    }, 1500);
    return () => window.clearTimeout(timer.current);
  }, [draft]);

  const change = useCallback((patch: Partial<ImportDraft>) => setDraft(d => (d ? { ...d, ...patch, atualizado_em: new Date().toISOString() } : d)), []);
  const dirty = !!draft && !done && !leaving;
  const blocker = useUnsavedChanges(dirty);

  const reset = () => { setDraft(null); setRecord(null); setDone(null); setParams({}, { replace: true }); };
  async function cancelImport() {
    setConfirmCancel(false);
    if (!draft) return;
    try {
      await ImportService.cancel(draft.importacao_id);
      clearLocal(draft.importacao_id);
      toast.success("Importação cancelada. Nada foi importado.");
      reset();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Não foi possível cancelar."); }
  }

  const googleError = params.get("erro");
  const scanned = !!draft?.escaneado;

  if (loadError) return <div className="mx-auto max-w-3xl space-y-4"><Header /><ErrorBlock message={loadError} /></div>;
  if (importId && loadedId !== importId && draft?.importacao_id !== importId) return <LoadingBlock label="Abrindo importação..." />;

  return (
    <div className="mx-auto max-w-3xl space-y-4 sm:space-y-5">
      <Header onCancel={draft && !done ? () => setConfirmCancel(true) : undefined} />
      <Progress current={done ? 6 : draft?.etapa ?? 1} onJump={draft && !done ? (n => n < draft.etapa && n >= 2 && change({ etapa: n })) : undefined} />

      {done ? (
        <DoneView done={done} onNew={reset} />
      ) : record && record.status !== "RASCUNHO" && !draft ? (
        <FinishedNotice record={record} onNew={reset} />
      ) : !draft ? (
        <SelectStep info={info} googleError={googleError} onClearError={() => setParams({}, { replace: true })} onStarted={start} />
      ) : draft.etapa === 2 ? (
        <TextStep draft={draft} scanned={scanned} record={record} onChange={change} />
      ) : draft.etapa === 3 ? (
        <RecognizeStep draft={draft} onChange={change} />
      ) : draft.etapa === 4 ? (
        <ReviewStep draft={draft} onChange={change} />
      ) : (
        <ConfirmStep draft={draft} onChange={change} onDone={(rec, total) => { clearLocal(draft.importacao_id); setDone({ record: rec, total }); }} />
      )}

      <ConfirmDialog
        open={blocker.state === "blocked"}
        title="Sair da importação?"
        description="O progresso fica salvo como rascunho. Você pode continuar depois pelo histórico de importações. Nada é importado sem a sua confirmação."
        confirmText="Sair"
        cancelText="Continuar importando"
        onConfirm={() => { setLeaving(true); blocker.proceed?.(); }}
        onCancel={() => blocker.reset?.()}
      />
      <ConfirmDialog
        open={confirmCancel}
        title="Cancelar esta importação?"
        description="O rascunho e a revisão feitos até aqui serão descartados. O documento original continua no histórico. Nenhuma questão será importada."
        confirmText="Cancelar importação"
        cancelText="Voltar"
        onConfirm={cancelImport}
        onCancel={() => setConfirmCancel(false)}
      />
    </div>
  );
}

function Header({ onCancel }: { onCancel?: () => void }) {
  return (
    <header className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Link to="/avaliacoes" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700"><ArrowLeft size={18} aria-hidden /> Avaliações</Link>
        <div className="flex items-center gap-1">
          <Link to="/avaliacoes/importacoes" className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-slate-600 hover:bg-slate-100"><History size={17} aria-hidden /> Histórico</Link>
          {onCancel && <button type="button" onClick={onCancel} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-rose-600 hover:bg-rose-50"><X size={17} aria-hidden /> Cancelar</button>}
        </div>
      </div>
      <h1 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">Importar documento</h1>
    </header>
  );
}

function Progress({ current, onJump }: { current: number; onJump?: (n: Step) => void }) {
  return (
    <nav aria-label="Etapas da importação">
      <ol className="flex items-center gap-1">
        {STEPS.map(s => {
          const state = s.n < current ? "done" : s.n === current ? "current" : "todo";
          const clickable = !!onJump && state === "done" && s.n >= 2;
          return (
            <li key={s.n} className="flex min-w-0 flex-1 flex-col items-center gap-1">
              <button
                type="button"
                disabled={!clickable}
                onClick={() => clickable && onJump!(s.n)}
                aria-current={state === "current" ? "step" : undefined}
                aria-label={"Etapa " + s.n + ": " + s.label + (state === "done" ? " (concluída)" : "")}
                className={"h-1.5 w-full rounded-full transition " + (state === "done" ? "bg-blue-600" : state === "current" ? "bg-blue-400" : "bg-slate-200") + (clickable ? " cursor-pointer hover:bg-blue-700" : "")}
              />
              <span className={"truncate text-[11px] font-semibold sm:text-xs " + (state === "current" ? "text-blue-700" : state === "done" ? "text-slate-700" : "text-slate-400")}>
                <span className="sm:hidden">{state === "current" ? s.label : s.n}</span>
                <span className="hidden sm:inline">{s.n}. {s.label}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

// ---------- Etapa 1 ----------

function SelectStep({ info, googleError, onClearError, onStarted }: { info: ImportList | null; googleError: string | null; onClearError: () => void; onStarted: (rec: ImportRecord, d: ImportDraft) => void }) {
  const [mode, setMode] = useState<"arquivo" | "google" | "texto">(googleError ? "google" : "arquivo");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [link, setLink] = useState("");
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [duplicate, setDuplicate] = useState<{ rec: ImportRecord; previous: PreviousImport[]; file: File } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const max = info?.limites.max_bytes ?? 10 * 1024 * 1024;
  const drafts = info?.items.filter(i => i.status === "RASCUNHO").slice(0, 3) ?? [];

  function pick(f: File | null) {
    setError("");
    if (!f) { setFile(null); return; }
    if (!fileKind(f.name)) { setError("Formato não aceito. Envie um arquivo PDF ou DOCX."); setFile(null); return; }
    if (f.size > max) { setError("O arquivo tem " + formatBytes(f.size) + " e o limite é " + formatBytes(max) + "."); setFile(null); return; }
    if (!f.size) { setError("O arquivo está vazio."); setFile(null); return; }
    setFile(f);
  }

  async function extract(rec: ImportRecord, f: File) {
    setBusy("Extraindo o texto do documento...");
    try {
      const result = await extractFile(f, (p, total) => setBusy("Extraindo o texto... página " + p + " de " + total));
      await ImportService.patch(rec.id, result.escaneado ? { status_extracao: "SEM_TEXTO", mensagem_extracao: "PDF sem camada de texto" } : { texto_extraido: result.texto, status_extracao: "CONCLUIDA" });
      onStarted(rec, { ...emptyDraft(rec.id, rec.nome, rec.origem, result.escaneado ? "" : result.texto), escaneado: result.escaneado });
    } catch (e) {
      const message = e instanceof Error ? e.message : "Não foi possível ler o documento.";
      await ImportService.patch(rec.id, { status_extracao: "FALHOU", mensagem_extracao: message.slice(0, 300) }).catch(() => undefined);
      await ImportService.cancel(rec.id).catch(() => undefined);
      setError(message + " Você também pode colar o texto da avaliação.");
    } finally { setBusy(null); }
  }

  async function sendFile() {
    if (!file) return;
    const kind = fileKind(file.name)!;
    setError("");
    setBusy("Enviando " + file.name + "...");
    try {
      const res = await ImportService.uploadFile(file, MIME[kind], newIdempotencyKey());
      for (const aviso of res.avisos ?? []) toast.info(aviso, { duration: 8000 });
      if (res.anteriores.length) { setDuplicate({ rec: res.importacao, previous: res.anteriores, file }); setBusy(null); return; }
      await extract(res.importacao, file);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível enviar o arquivo.");
      setBusy(null);
    }
  }

  async function sendText() {
    if (!text.trim()) { setError("Cole o texto da avaliação."); return; }
    setBusy("Preparando o texto...");
    try {
      const res = await ImportService.createText(name.trim() || "Texto colado", text, newIdempotencyKey());
      onStarted(res.importacao, emptyDraft(res.importacao.id, res.importacao.nome, "TEXTO", res.importacao.texto_extraido ?? text));
    } catch (e) { setError(e instanceof Error ? e.message : "Não foi possível iniciar a importação."); }
    finally { setBusy(null); }
  }

  if (duplicate) {
    const last = duplicate.previous[0];
    return (
      <section className="space-y-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 sm:p-6" role="alert">
        <h2 className="flex items-center gap-2 text-base font-bold text-amber-900"><AlertTriangle size={20} aria-hidden /> Este arquivo já foi importado</h2>
        <p className="text-sm leading-6 text-amber-900">
          O mesmo documento foi enviado em {formatDateTime(last.created_at)} ({last.status === "CONCLUIDA" ? last.questoes_importadas + " questão(ões) importadas" : "importação em andamento"}).
          Importar de novo pode duplicar questões.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          {last.status === "RASCUNHO" && <Link to={"/avaliacoes/importar?importacao=" + last.id} onClick={() => ImportService.cancel(duplicate.rec.id).catch(() => undefined)} className={secondaryButton}>Continuar a importação anterior</Link>}
          <button type="button" className={secondaryButton} onClick={async () => { await ImportService.cancel(duplicate.rec.id).catch(() => undefined); setDuplicate(null); setFile(null); }}>Não importar</button>
          <button type="button" className={primaryButton} onClick={() => { const d = duplicate; setDuplicate(null); extract(d.rec, d.file); }}>Importar mesmo assim</button>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      {drafts.length > 0 && (
        <section className="rounded-2xl border border-blue-200 bg-blue-50/60 p-4">
          <h2 className="text-sm font-bold text-blue-900">Importações em andamento</h2>
          <ul className="mt-2 space-y-1.5">
            {drafts.map(d => (
              <li key={d.id}>
                <Link to={"/avaliacoes/importar?importacao=" + d.id} className="flex min-h-[48px] items-center gap-3 rounded-xl bg-white px-3 py-2 text-sm shadow-sm ring-1 ring-blue-100 hover:ring-blue-300">
                  <FileText size={18} className="shrink-0 text-blue-600" aria-hidden />
                  <span className="min-w-0 flex-1"><span className="block truncate font-semibold text-slate-900">{d.nome}</span><span className="text-xs text-slate-500">{ORIGIN_LABEL[d.origem]} · {formatDateTime(d.updated_at)}</span></span>
                  <span className="text-xs font-semibold text-blue-700">Continuar</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
        <div>
          <h2 className="text-base font-bold text-slate-900">De onde vem a avaliação?</h2>
          <p className="mt-1 text-sm text-slate-500">O texto é extraído e as questões são reconhecidas para você revisar. Nada é importado sem a sua confirmação.</p>
        </div>
        <Segmented
          label="Origem do documento"
          value={mode}
          onChange={v => { setMode(v); setError(""); if (googleError) onClearError(); }}
          options={[{ value: "arquivo", label: "PDF ou DOCX" }, { value: "google", label: "Google Docs" }, { value: "texto", label: "Colar texto" }]}
        />

        {mode === "arquivo" && (
          <div className="space-y-3">
            <input ref={input} type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="sr-only" aria-label="Escolher arquivo PDF ou DOCX" onChange={e => pick(e.target.files?.[0] ?? null)} />
            {!file ? (
              <button type="button" onClick={() => input.current?.click()} disabled={!info?.armazenamento_disponivel} className="flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center transition hover:border-blue-400 hover:bg-blue-50/50 disabled:opacity-60">
                <FileUp size={32} className="text-blue-600" aria-hidden />
                <span className="text-sm font-semibold text-slate-800">Escolher arquivo</span>
                <span className="text-xs text-slate-500">PDF ou DOCX · até {formatBytes(max)}</span>
              </button>
            ) : (
              <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-xs font-extrabold text-blue-700">{fileKind(file.name)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-slate-900">{file.name}</span>
                  <span className="text-xs text-slate-500">{fileKind(file.name)} · {formatBytes(file.size)}</span>
                </span>
                {!busy && <button type="button" aria-label="Remover arquivo" onClick={() => { pick(null); if (input.current) input.current.value = ""; }} className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200"><X size={18} aria-hidden /></button>}
              </div>
            )}
            {info && !info.armazenamento_disponivel && <p className="text-sm text-amber-700">O armazenamento de documentos não está disponível agora. Use a opção “Colar texto”.</p>}
            <button type="button" disabled={!file || !!busy} onClick={sendFile} className={primaryButton + " w-full"}>
              {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Upload size={18} aria-hidden />} {busy ?? "Enviar e extrair texto"}
            </button>
          </div>
        )}

        {mode === "google" && (
          <div className="space-y-3">
            {googleError && <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{GOOGLE_ERRORS[googleError] ?? GOOGLE_ERRORS.google_falhou}</div>}
            {info && !info.google_disponivel ? (
              <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">{GOOGLE_ERRORS.google_indisponivel}</p>
            ) : (
              <>
                <Field label="Link do documento" hint="Abra o documento no Google Docs e copie o endereço (docs.google.com/document/...).">
                  <input className={inputClass} inputMode="url" autoComplete="off" placeholder="https://docs.google.com/document/d/..." value={link} onChange={e => setLink(e.target.value)} />
                </Field>
                <p className="flex items-start gap-2 rounded-xl bg-emerald-50 p-3 text-xs leading-5 text-emerald-900">
                  <ShieldCheck size={16} className="mt-0.5 shrink-0" aria-hidden />
                  Você autoriza só a leitura, com a sua conta Google. O documento não é alterado nem compartilhado, e a autorização é descartada logo após a leitura.
                </p>
                <button
                  type="button"
                  disabled={!/^https:\/\/docs\.google\.com\/document\//.test(link.trim())}
                  onClick={() => { window.location.assign(ImportService.googleStartUrl(link.trim())); }}
                  className={primaryButton + " w-full"}
                >
                  <Link2 size={18} aria-hidden /> Autorizar e importar
                </button>
              </>
            )}
          </div>
        )}

        {mode === "texto" && (
          <div className="space-y-3">
            <Field label="Nome da importação"><input className={inputClass} value={name} maxLength={200} placeholder="Ex.: Prova da lição 5" onChange={e => setName(e.target.value)} /></Field>
            <Field label="Texto da avaliação" hint={text.length.toLocaleString("pt-BR") + " caracteres. Inclua o gabarito no final, se houver."}>
              <textarea className={textareaClass + " min-h-[220px] font-mono text-sm"} value={text} maxLength={200000} placeholder={"1. Quem construiu a arca?\nA) Moisés\nB) Noé\n\nGABARITO\n1 — B"} onChange={e => setText(e.target.value)} />
            </Field>
            <button type="button" disabled={!text.trim() || !!busy} onClick={sendText} className={primaryButton + " w-full"}>
              {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <ClipboardPaste size={18} aria-hidden />} {busy ?? "Continuar"}
            </button>
          </div>
        )}

        {error && <ErrorBlock message={error} />}
      </section>
    </div>
  );
}

// ---------- Etapa 2 ----------

function TextStep({ draft, scanned, record, onChange }: { draft: ImportDraft; scanned: boolean; record: ImportRecord | null; onChange: (p: Partial<ImportDraft>) => void }) {
  const [showKey, setShowKey] = useState(!!draft.gabarito_colado);
  const [busy, setBusy] = useState(false);

  async function recognize() {
    setBusy(true);
    try {
      const result = parseDocument(draft.texto, findRefs);
      const avisos = [...result.avisos];
      if (draft.gabarito_colado.trim()) {
        const key = parseAnswerKey(draft.gabarito_colado);
        if (!Object.keys(key).length) avisos.push("O gabarito colado não foi reconhecido. Use o formato “1 — B”, uma resposta por linha.");
        else avisos.push(...mergeAnswerKey(result.questoes, key));
      }
      await ImportService.patch(draft.importacao_id, { texto_extraido: draft.texto, questoes_identificadas: Math.min(1000, result.questoes.length) }).catch(e => { throw e; });
      onChange({ etapa: 3, questoes: result.questoes, titulo: result.titulo, instrucoes: result.instrucoes, avisos });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar o texto.");
    } finally { setBusy(false); }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><FileText size={20} aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-bold text-slate-900">{draft.nome}</h2>
          <p className="text-xs text-slate-500">{ORIGIN_LABEL[draft.origem as keyof typeof ORIGIN_LABEL] ?? draft.origem}{record?.documento ? " · " + formatBytes(record.documento.tamanho_bytes) : ""}</p>
        </div>
        {record?.tem_original && <button type="button" onClick={() => openOriginal(record).catch(e => toast.error(e.message))} className="shrink-0 text-sm font-semibold text-blue-700 hover:underline">Ver original</button>}
      </div>

      {scanned && (
        <div role="alert" className="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm leading-6 text-amber-900">
          <ScanLine size={20} className="mt-0.5 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">Este PDF parece ser uma imagem escaneada.</p>
            <p>Ele não tem texto selecionável, e o reconhecimento de imagem (OCR) não está disponível. Digite ou cole abaixo o texto da avaliação para continuar. O original continua guardado.</p>
          </div>
        </div>
      )}

      <Field label="Texto extraído" hint={draft.texto.length.toLocaleString("pt-BR") + " caracteres. Corrija o que for preciso antes de reconhecer as questões."}>
        <textarea
          className={textareaClass + " min-h-[320px] font-mono text-[13px] leading-6"}
          value={draft.texto}
          maxLength={200000}
          placeholder={scanned ? "Digite ou cole aqui o texto da avaliação..." : ""}
          onChange={e => onChange({ texto: e.target.value })}
        />
      </Field>

      {showKey ? (
        <Field label="Gabarito separado (opcional)" hint="Uma resposta por linha, como “1 — B”, “2 — Verdadeiro”, “3 — Discursiva”. Divergências com o documento ficam para sua revisão.">
          <textarea className={textareaClass + " min-h-[120px] font-mono text-sm"} value={draft.gabarito_colado} onChange={e => onChange({ gabarito_colado: e.target.value })} placeholder={"1 — B\n2 — A\n3 — Verdadeiro"} />
        </Field>
      ) : (
        <button type="button" onClick={() => setShowKey(true)} className="text-sm font-semibold text-blue-700 hover:underline">+ Colar gabarito separado</button>
      )}

      <div className="sticky bottom-0 -mx-4 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:p-0">
        <button type="button" disabled={!draft.texto.trim() || busy} onClick={recognize} className={primaryButton + " w-full"}>
          {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <CheckCircle2 size={18} aria-hidden />} Reconhecer questões
        </button>
      </div>
    </section>
  );
}

// ---------- Etapa 3 ----------

function RecognizeStep({ draft, onChange }: { draft: ImportDraft; onChange: (p: Partial<ImportDraft>) => void }) {
  const byType = useMemo(() => {
    const m = new Map<string, number>();
    for (const q of draft.questoes) m.set(TYPE_LABEL[q.tipo], (m.get(TYPE_LABEL[q.tipo]) ?? 0) + 1);
    return [...m.entries()];
  }, [draft.questoes]);
  const refs = draft.questoes.filter(q => q.referencia_biblica).length;
  return (
    <div className="space-y-4">
      <ImportStatsBar questions={draft.questoes} />
      <section className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
        <h2 className="text-base font-bold text-slate-900">{draft.questoes.length ? draft.questoes.length + " questão(ões) reconhecida(s)" : "Nenhuma questão reconhecida"}</h2>
        {draft.titulo && <p className="text-sm text-slate-600"><span className="font-semibold text-slate-800">Título:</span> {draft.titulo}</p>}
        {draft.instrucoes && <p className="whitespace-pre-line text-sm text-slate-600"><span className="font-semibold text-slate-800">Instruções:</span> {draft.instrucoes}</p>}
        {byType.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {byType.map(([label, n]) => <span key={label} className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{n} · {label}</span>)}
            {refs > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700"><BookOpen size={12} aria-hidden /> {refs} com referência bíblica</span>}
          </div>
        )}
        {draft.avisos.length > 0 && (
          <ul className="space-y-1 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
            {draft.avisos.map(a => <li key={a} className="flex gap-2"><AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden /> {a}</li>)}
          </ul>
        )}
        <p className="text-xs leading-5 text-slate-500">Nenhuma resposta, alternativa ou gabarito é inventado: o que não estava no documento aparece como pendência para você completar.</p>
      </section>
      <div className="sticky bottom-0 -mx-3 flex gap-2 border-t border-slate-200 bg-white/95 px-3 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
        <button type="button" onClick={() => onChange({ etapa: 2 })} className={secondaryButton + " flex-1 sm:flex-none"}>Ajustar texto</button>
        <button type="button" onClick={() => onChange({ etapa: 4 })} className={primaryButton + " flex-1 sm:ml-auto sm:flex-none"}>{draft.questoes.length ? "Revisar questões" : "Adicionar manualmente"}</button>
      </div>
    </div>
  );
}

// ---------- Etapa 4 ----------

function ReviewStep({ draft, onChange }: { draft: ImportDraft; onChange: (p: Partial<ImportDraft>) => void }) {
  const problems = draft.questoes.filter(q => blockingProblem(q)).length;
  return (
    <div className="space-y-3">
      <div className="sticky top-0 z-10 -mx-3 bg-slate-50/95 px-3 py-2 backdrop-blur sm:mx-0 sm:px-0">
        <ImportStatsBar questions={draft.questoes} />
      </div>
      <ImportReview questions={draft.questoes} onChange={questoes => onChange({ questoes })} />
      <div className="sticky bottom-0 -mx-3 flex flex-col gap-2 border-t border-slate-200 bg-white/95 px-3 py-3 backdrop-blur sm:static sm:mx-0 sm:flex-row sm:border-0 sm:bg-transparent sm:p-0">
        {problems > 0 && <p className="text-xs font-semibold text-rose-700 sm:self-center">{problems} questão(ões) precisam de correção antes de continuar.</p>}
        <button type="button" disabled={!draft.questoes.length || problems > 0} onClick={() => onChange({ etapa: 5 })} className={primaryButton + " sm:ml-auto"}>Continuar para confirmação</button>
      </div>
    </div>
  );
}

// ---------- Etapa 5 ----------

function ConfirmStep({ draft, onChange, onDone }: { draft: ImportDraft; onChange: (p: Partial<ImportDraft>) => void; onDone: (rec: ImportRecord, total: number) => void }) {
  const { scope } = useAssessmentScope();
  const [assessments, setAssessments] = useState<Assessment[] | null>(null);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const stats = reviewStats(draft.questoes);
  const informed = draft.questoes.some(q => q.pontuacao_informada);
  const dest = draft.destino;
  const setDest = (p: Partial<Destination>) => onChange({ destino: { ...dest, ...p } });

  useEffect(() => {
    AssessmentService.list(["RASCUNHO"]).then(items => setAssessments((items as Assessment[]).filter(a => a.pode_editar && a.status === "RASCUNHO"))).catch(() => setAssessments([]));
  }, []);
  // Valores iniciais sugeridos a partir do documento.
  useEffect(() => {
    if (dest.titulo) return;
    setDest({ titulo: (draft.titulo ?? baseName(draft.nome)).slice(0, 200), manter_pontos: informed, pontuacao_maxima: informed && stats.pontuacao_total > 0 ? Math.min(1000, stats.pontuacao_total) : 10 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (scope && scope.classes.length === 1 && !dest.classes.length) setDest({ classes: [scope.classes[0].id] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  const target = assessments?.find(a => a.id === dest.avaliacao_id) ?? null;
  const invalid =
    dest.tipo === "NOVA" ? (dest.titulo.trim().length < 3 ? "Informe um título com pelo menos 3 caracteres." : !dest.classes.length ? "Selecione ao menos uma classe." : !(dest.pontuacao_maxima > 0 && dest.pontuacao_maxima <= 1000) ? "Pontuação máxima entre 0 e 1000." : null)
    : dest.tipo === "AVALIACAO" ? (!target ? "Escolha a avaliação de destino." : target.total_questoes + draft.questoes.length > 200 ? "A avaliação passaria de 200 questões." : null)
    : null;

  async function submit() {
    if (invalid || !agree) return;
    setBusy(true);
    try {
      let avaliacaoId: string | undefined;
      if (dest.tipo === "NOVA") {
        const max = dest.pontuacao_maxima;
        const created = await AssessmentService.create({
          titulo: dest.titulo.trim(), classes: dest.classes, pontuacao_maxima: max, nota_minima: Math.round(max * 0.6 * 100) / 100,
          instrucoes: draft.instrucoes.slice(0, 5000),
        }, "imp" + draft.importacao_id.replace(/-/g, ""));
        avaliacaoId = created.id;
      } else if (dest.tipo === "AVALIACAO") avaliacaoId = dest.avaliacao_id!;
      if (avaliacaoId && dest.manter_pontos) await QuestionService.distribution(avaliacaoId, "MANUAL");
      const res = await ImportService.confirm(draft.importacao_id, {
        destino: dest.tipo === "BANCO" ? "BANCO" : "AVALIACAO",
        avaliacao_id: avaliacaoId,
        nova: dest.tipo === "NOVA",
        trimestre_id: dest.tipo === "BANCO" ? dest.trimestre_id : undefined,
        questoes: draft.questoes.map(toQuestionInput),
      });
      toast.success(res.importacao.questoes_importadas + " questão(ões) importada(s).");
      onDone(res.importacao, res.importacao.questoes_importadas);
    } catch (e) {
      const extra = (e as { extra?: { questao?: number } }).extra;
      toast.error(e instanceof Error ? e.message : "Não foi possível importar.");
      if (typeof extra?.questao === "number") onChange({ etapa: 4 });
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
        <h2 className="text-base font-bold text-slate-900">Para onde vão as questões?</h2>
        <Segmented label="Destino" value={dest.tipo} onChange={tipo => setDest({ tipo })} options={[{ value: "NOVA", label: "Nova avaliação" }, { value: "AVALIACAO", label: "Avaliação existente" }, { value: "BANCO", label: "Banco" }]} />

        {dest.tipo === "NOVA" && (
          <div className="space-y-3">
            <Field label="Título da avaliação" required><input className={inputClass} value={dest.titulo} maxLength={200} onChange={e => setDest({ titulo: e.target.value })} /></Field>
            <fieldset>
              <legend className="mb-1.5 text-sm font-semibold text-slate-700">Classes <span className="text-red-600">*</span></legend>
              {!scope ? <p className="text-sm text-slate-500">Carregando classes...</p> : scope.classes.length === 0 ? <p className="text-sm text-amber-700">Nenhuma classe disponível para você.</p> : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {scope.classes.map(c => (
                    <label key={c.id} className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-3 text-sm has-[:checked]:border-blue-500 has-[:checked]:bg-blue-50">
                      <input type="checkbox" className="h-5 w-5 accent-blue-600" checked={dest.classes.includes(c.id)} onChange={e => setDest({ classes: e.target.checked ? [...dest.classes, c.id] : dest.classes.filter(x => x !== c.id) })} />
                      {c.nome}
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
            <Field label="Pontuação máxima" hint="As demais configurações (datas, duração, tentativas) podem ser ajustadas depois, na avaliação em rascunho.">
              <input type="number" inputMode="decimal" min={0.01} max={1000} step="0.01" className={inputClass} value={dest.pontuacao_maxima} onChange={e => setDest({ pontuacao_maxima: Number(e.target.value) })} />
            </Field>
          </div>
        )}

        {dest.tipo === "AVALIACAO" && (
          <div className="space-y-2">
            {!assessments ? <p className="text-sm text-slate-500">Carregando avaliações em rascunho...</p> : !assessments.length ? <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">Você não tem avaliações em rascunho que possa editar. Escolha “Nova avaliação”.</p> : (
              <Field label="Avaliação em rascunho" required>
                <select className={inputClass} value={dest.avaliacao_id ?? ""} onChange={e => setDest({ avaliacao_id: e.target.value || null })}>
                  <option value="">Selecione...</option>
                  {assessments.map(a => <option key={a.id} value={a.id}>{a.titulo} ({a.total_questoes} questões)</option>)}
                </select>
              </Field>
            )}
            {target && <p className="text-xs text-slate-500">As questões entram depois das {target.total_questoes} já existentes. Distribuição de pontos atual: {target.distribuicao_pontos === "AUTOMATICA" ? "automática" : "manual"}.</p>}
          </div>
        )}

        {dest.tipo === "BANCO" && (
          <Field label="Trimestre (opcional)">
            <select className={inputClass} value={dest.trimestre_id ?? ""} onChange={e => setDest({ trimestre_id: e.target.value || null })}>
              <option value="">Sem trimestre</option>
              {(scope?.trimestres ?? []).map(t => <option key={t.id} value={t.id}>{t.numero}º trimestre de {t.ano}{t.tema ? " · " + t.tema : ""}</option>)}
            </select>
          </Field>
        )}

        {dest.tipo !== "BANCO" && (
          <div className="rounded-xl border border-slate-200">
            <Toggle
              label="Manter a pontuação de cada questão"
              hint={dest.manter_pontos ? "A avaliação passa a usar distribuição manual de pontos." : "Os pontos da avaliação serão divididos igualmente entre as questões (distribuição automática)."}
              checked={dest.manter_pontos}
              onChange={v => setDest({ manter_pontos: v })}
            />
          </div>
        )}
      </section>

      <section className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
        <h2 className="text-base font-bold text-slate-900">Resumo</h2>
        <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">Questões</dt><dd className="text-lg font-bold text-slate-900">{stats.identificadas}</dd></div>
          <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">Pontos no documento</dt><dd className="text-lg font-bold text-slate-900">{formatScore(stats.pontuacao_total)}</dd></div>
          <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">Sem gabarito</dt><dd className={"text-lg font-bold " + (stats.sem_gabarito ? "text-rose-700" : "text-slate-900")}>{stats.sem_gabarito}</dd></div>
          <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">Destino</dt><dd className="truncate font-bold text-slate-900">{dest.tipo === "BANCO" ? "Banco de questões" : dest.tipo === "NOVA" ? "Nova avaliação" : target?.titulo ?? "—"}</dd></div>
        </dl>
        {stats.sem_gabarito > 0 && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{stats.sem_gabarito} questão(ões) entram sem resposta correta e ficam marcadas como pendentes até você completar o gabarito.</p>}
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 p-3 text-sm text-slate-700">
          <input type="checkbox" className="mt-0.5 h-5 w-5 accent-blue-600" checked={agree} onChange={e => setAgree(e.target.checked)} />
          Revisei as questões e confirmo a importação.
        </label>
        {invalid && <p className="text-sm font-semibold text-rose-700">{invalid}</p>}
      </section>

      <div className="sticky bottom-0 -mx-3 flex gap-2 border-t border-slate-200 bg-white/95 px-3 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
        <button type="button" onClick={() => onChange({ etapa: 4 })} className={secondaryButton + " flex-1 sm:flex-none"}>Voltar</button>
        <button type="button" disabled={!!invalid || !agree || busy} onClick={submit} className={primaryButton + " flex-1 sm:ml-auto sm:flex-none"}>
          {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <CheckCircle2 size={18} aria-hidden />} Importar {stats.identificadas} questão(ões)
        </button>
      </div>
    </div>
  );
}

function DoneView({ done, onNew }: { done: Done; onNew: () => void }) {
  const r = done.record;
  return (
    <section className="space-y-4 rounded-2xl border border-emerald-200 bg-white p-6 text-center shadow-sm">
      <CheckCircle2 size={48} className="mx-auto text-emerald-500" aria-hidden />
      <div>
        <h2 className="text-lg font-bold text-slate-900">{done.total} questão(ões) importada(s)</h2>
        <p className="mt-1 text-sm text-slate-500">{r.destino_tipo === "BANCO" ? "As questões estão no banco de questões da igreja." : "As questões estão na avaliação “" + (r.avaliacao_titulo ?? "") + "”, em rascunho."}</p>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
        {r.avaliacao_id ? <Link to={"/avaliacoes/" + r.avaliacao_id + "#questoes"} className={primaryButton}>Abrir avaliação</Link> : <Link to="/avaliacoes/banco" className={primaryButton}><Library size={17} aria-hidden /> Ver banco de questões</Link>}
        <button type="button" onClick={onNew} className={secondaryButton}>Importar outro documento</button>
        <Link to="/avaliacoes/importacoes" className={secondaryButton}>Histórico</Link>
      </div>
    </section>
  );
}

function FinishedNotice({ record, onNew }: { record: ImportRecord; onNew: () => void }) {
  return (
    <section className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
      <h2 className="text-base font-bold text-slate-900">{record.nome}</h2>
      <p className="text-sm text-slate-600">{record.status === "CONCLUIDA" ? "Esta importação já foi concluída em " + formatDateTime(record.concluida_em) + " (" + record.questoes_importadas + " questões)." : "Esta importação foi cancelada."}</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        {record.avaliacao_id && <Link to={"/avaliacoes/" + record.avaliacao_id} className={primaryButton}>Abrir avaliação</Link>}
        <button type="button" onClick={onNew} className={secondaryButton}>Nova importação</button>
      </div>
    </section>
  );
}
