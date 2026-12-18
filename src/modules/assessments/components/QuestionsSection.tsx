import { Fragment, useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle, ArrowDown, ArrowUp, Check, CheckCircle2, Copy, Eye, Library, ListChecks, Loader2, Pencil, Plus, Scale, Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import { QuestionService } from "../services/QuestionService";
import type { DistributionMode, Question, QuestionList } from "../types";
import { DIFFICULTY_LABEL, DIFFICULTY_TONE, TYPE_LABEL, letter } from "../questionFormat";
import { formatScore } from "../format";
import { iconButton, primaryButton, secondaryButton } from "../ui";
import { ErrorBlock } from "./shared";
import { Segmented } from "./form";
import { BibleReferenceChips } from "./BibleReference";

// Seção "Questões" da tela de detalhes (Missão 02).
export function QuestionsSection({ assessmentId, onChanged }: { assessmentId: string; onChanged?: () => void }) {
  const [data, setData] = useState<QuestionList | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Question | null>(null);

  useEffect(() => {
    let active = true;
    QuestionService.list(assessmentId)
      .then(d => { if (active) setData(d); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Não foi possível carregar as questões."); });
    return () => { active = false; };
  }, [assessmentId]);

  const run = useCallback(async (key: string, action: () => Promise<QuestionList | void>, success?: string) => {
    setBusy(key);
    try {
      const result = await action();
      if (result) { setData(result); onChanged?.(); }
      if (success) toast.success(success);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível concluir a operação.");
      QuestionService.list(assessmentId).then(setData).catch(() => undefined);
    } finally {
      setBusy(null);
    }
  }, [assessmentId, onChanged]);

  if (error) return <section id="questoes"><ErrorBlock message={error} /></section>;
  if (!data) return <section id="questoes" className="rounded-2xl border border-slate-200/80 bg-white p-6 text-sm text-slate-500 shadow-sm">Carregando questões...</section>;

  const { resumo, questoes, pode_editar: editable, avaliacao } = data;
  const auto = avaliacao.distribuicao_pontos === "AUTOMATICA";
  const move = (index: number, delta: number) => {
    const ids = questoes.map(q => q.id);
    const [item] = ids.splice(index, 1);
    ids.splice(index + delta, 0, item);
    run("move-" + item, () => QuestionService.reorder(assessmentId, ids));
  };

  return (
    <section id="questoes" aria-labelledby="questoes-titulo" className="scroll-mt-20 space-y-3 sm:space-y-4">
      <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="questoes-titulo" className="flex flex-1 items-center gap-2 text-lg font-bold text-slate-900"><ListChecks size={20} className="text-blue-600" aria-hidden /> Questões</h2>
          <span className={"inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ring-1 ring-inset " + (resumo.completa ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-amber-50 text-amber-800 ring-amber-200")}>
            {resumo.completa ? <CheckCircle2 size={14} aria-hidden /> : <AlertTriangle size={14} aria-hidden />}
            {resumo.completa ? "Configuração completa" : "Configuração incompleta"}
          </span>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Metric label="Questões" value={String(resumo.total_questoes)} />
          <Metric label="Pontuação máxima" value={formatScore(resumo.pontuacao_maxima)} />
          <Metric label="Distribuída" value={formatScore(resumo.pontuacao_distribuida)} />
          <Metric label="Disponível" value={formatScore(resumo.pontuacao_restante)} tone={resumo.pontuacao_restante === 0 ? "text-emerald-700" : resumo.pontuacao_restante < 0 ? "text-red-700" : "text-amber-700"} />
        </dl>

        {resumo.pendencias.length > 0 && (
          <ul className="mt-3 space-y-1 rounded-xl bg-amber-50 p-3 text-sm text-amber-900" aria-label="Pendências para a liberação">
            {resumo.pendencias.map(p => <li key={p} className="flex gap-2"><AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden /> {p}</li>)}
            <li className="pt-1 text-xs text-amber-800">O rascunho pode ser salvo assim, mas essas pendências impedirão a liberação.</li>
          </ul>
        )}

        {editable && (
          <div className="mt-4 space-y-2">
            <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-700"><Scale size={16} aria-hidden /> Distribuição de pontos</span>
            <Segmented<DistributionMode>
              label="Distribuição de pontos"
              value={avaliacao.distribuicao_pontos}
              onChange={modo => modo !== avaliacao.distribuicao_pontos && run("dist", () => QuestionService.distribution(assessmentId, modo), modo === "AUTOMATICA" ? "Pontos distribuídos igualmente." : "Distribuição manual ativada.")}
              options={[{ value: "AUTOMATICA", label: "Automática" }, { value: "MANUAL", label: "Manual" }]}
            />
            <p className="text-xs text-slate-500">
              {auto ? "A pontuação máxima é dividida igualmente entre as questões, com arredondamento em centésimos." : "Defina a pontuação de cada questão. A soma deve fechar a pontuação máxima antes da liberação."}
              {!auto && questoes.length > 0 && (
                <button type="button" onClick={() => run("dist", () => QuestionService.distribution(assessmentId, "MANUAL", true), "Pontos igualados.")} className="ml-1 font-semibold text-blue-700 underline">Igualar agora</button>
              )}
            </p>
          </div>
        )}

        <div className="mt-4 grid gap-2 sm:flex sm:flex-wrap">
          {editable && <Link to={"/avaliacoes/" + assessmentId + "/questoes/nova"} className={primaryButton}><Plus size={18} aria-hidden /> Adicionar questão</Link>}
          {editable && <Link to={"/avaliacoes/banco?importar=" + assessmentId} className={secondaryButton}><Library size={18} aria-hidden /> Importar do banco de questões</Link>}
          <Link to={"/avaliacoes/" + assessmentId + "/previa"} className={secondaryButton}><Eye size={18} aria-hidden /> Pré-visualizar avaliação</Link>
        </div>
        {!editable && <p className="mt-3 text-xs text-slate-500">Somente leitura: as questões só podem ser alteradas por quem edita a avaliação e enquanto ela estiver em rascunho ou agendada.</p>}
      </div>

      {questoes.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-10 text-center">
          <ListChecks className="mb-3 h-10 w-10 text-slate-300" aria-hidden />
          <p className="font-semibold text-slate-700">Nenhuma questão ainda</p>
          <p className="mt-1 max-w-sm text-sm text-slate-500">Adicione questões manualmente ou importe do banco de questões da sua igreja.</p>
        </div>
      ) : (
        <ol className="space-y-3">
          {questoes.map((q, i) => (
            <li key={q.id}>
              <QuestionCard
                question={q}
                index={i}
                editable={editable}
                manual={!auto}
                busy={busy}
                editTo={"/avaliacoes/" + assessmentId + "/questoes/" + q.id}
                onMove={delta => move(i, delta)}
                last={i === questoes.length - 1}
                onDuplicate={() => run("dup-" + q.id, () => QuestionService.duplicate(assessmentId, q.id), "Questão duplicada.")}
                onDelete={() => setConfirmDelete(q)}
                onBank={() => run("bank-" + q.id, async () => { const r = await QuestionService.saveToBank(assessmentId, q.id); toast.success(r.ja_existia ? "Esta versão já está no banco de questões." : "Questão adicionada ao banco."); })}
                onScore={value => run("score-" + q.id, () => QuestionService.update(assessmentId, q.id, { versao: q.versao, pontuacao: value }))}
              />
            </li>
          ))}
        </ol>
      )}

      <ConfirmDialog
        open={!!confirmDelete}
        title="Excluir questão?"
        description="A questão sairá desta avaliação. O registro é preservado no histórico e cópias no banco de questões não são afetadas."
        confirmText="Excluir"
        onConfirm={() => { const q = confirmDelete!; setConfirmDelete(null); run("del-" + q.id, () => QuestionService.remove(assessmentId, q.id, q.versao), "Questão excluída."); }}
        onCancel={() => setConfirmDelete(null)}
      />
    </section>
  );
}

function Metric({ label, value, tone = "text-slate-900" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2.5">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className={"text-lg font-extrabold " + tone}>{value}</dd>
    </div>
  );
}

type CardProps = {
  question: Question;
  index: number;
  editable: boolean;
  manual: boolean;
  busy: string | null;
  last: boolean;
  editTo: string;
  onMove: (delta: number) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onBank: () => void;
  onScore: (value: number) => void;
};

function QuestionCard({ question: q, index, editable, manual, busy, last, editTo, onMove, onDuplicate, onDelete, onBank, onScore }: CardProps) {
  const working = !!busy && busy.endsWith(q.id);
  return (
    <article className={"rounded-2xl border bg-white p-4 shadow-sm transition sm:p-5 " + (q.pendencias.length ? "border-amber-300" : "border-slate-200/80")}>
      <header className="flex items-start gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-sm font-extrabold text-white">{index + 1}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">{TYPE_LABEL[q.tipo]}</span>
            {q.dificuldade && <span className={"rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset " + DIFFICULTY_TONE[q.dificuldade]}>{DIFFICULTY_LABEL[q.dificuldade]}</span>}
            {q.categoria && <span className="rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-bold text-violet-700">{q.categoria}</span>}
            {!q.obrigatoria && <span className="rounded-full bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-500 ring-1 ring-inset ring-slate-200">Opcional</span>}
          </div>
        </div>
        {editable && manual ? (
          <ScoreInput value={q.pontuacao} disabled={working} onSave={onScore} />
        ) : (
          <span className="shrink-0 rounded-xl bg-blue-50 px-2.5 py-1 text-sm font-extrabold text-blue-700">{formatScore(q.pontuacao)} pt</span>
        )}
      </header>

      <QuestionBody question={q} showAnswers />

      {q.referencia_biblica && <div className="mt-3"><BibleReferenceChips text={q.referencia_biblica} /></div>}

      {q.pendencias.length > 0 && (
        <ul className="mt-3 space-y-1 rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
          {q.pendencias.map(p => <li key={p} className="flex gap-1.5"><AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden /> {p}</li>)}
        </ul>
      )}

      <footer className="mt-3 flex flex-wrap items-center gap-1 border-t border-slate-100 pt-2">
        {editable && (
          <>
            <button type="button" className={iconButton} disabled={index === 0 || !!busy} onClick={() => onMove(-1)} aria-label={"Mover questão " + (index + 1) + " para cima"}><ArrowUp size={18} aria-hidden /></button>
            <button type="button" className={iconButton} disabled={last || !!busy} onClick={() => onMove(1)} aria-label={"Mover questão " + (index + 1) + " para baixo"}><ArrowDown size={18} aria-hidden /></button>
            <span className="mx-1 h-6 w-px bg-slate-200" aria-hidden />
            <Link to={editTo} aria-label={"Editar questão " + (index + 1)} className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-blue-700 hover:bg-blue-50"><Pencil size={16} aria-hidden /> Editar</Link>
            <button type="button" aria-label={"Duplicar questão " + (index + 1)} disabled={!!busy} onClick={onDuplicate} className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"><Copy size={16} aria-hidden /> <span className="hidden sm:inline">Duplicar</span></button>
          </>
        )}
        <button type="button" aria-label={"Adicionar questão " + (index + 1) + " ao banco"} disabled={!!busy} onClick={onBank} className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"><Library size={16} aria-hidden /> <span className="hidden sm:inline">Adicionar ao banco</span><span className="sm:hidden">Banco</span></button>
        {editable && <button type="button" aria-label={"Excluir questão " + (index + 1)} disabled={!!busy} onClick={onDelete} className="ml-auto inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"><Trash2 size={16} aria-hidden /> <span className="hidden sm:inline">Excluir</span></button>}
        {working && <Loader2 className="ml-1 h-4 w-4 animate-spin text-blue-600" aria-label="Salvando" />}
      </footer>
    </article>
  );
}

function ScoreInput({ value, disabled, onSave }: { value: number; disabled: boolean; onSave: (v: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  const [seen, setSeen] = useState(value);
  if (seen !== value) { setSeen(value); setDraft(String(value)); }
  const commit = () => {
    const n = Math.round(Number(draft.replace(",", ".")) * 100) / 100;
    if (!Number.isFinite(n) || n < 0 || n > 1000) { setDraft(String(value)); toast.error("Pontuação deve estar entre 0 e 1000."); return; }
    if (n !== value) onSave(n);
  };
  return (
    <label className="flex shrink-0 items-center gap-1 rounded-xl bg-blue-50 px-2 py-1 text-sm font-bold text-blue-700">
      <input aria-label="Pontuação da questão" inputMode="decimal" disabled={disabled} value={draft} onChange={e => setDraft(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} className="w-14 rounded-lg border border-blue-200 bg-white px-1.5 py-1 text-right text-base font-extrabold text-blue-800 outline-none focus:ring-2 focus:ring-blue-300 sm:text-sm" />
      pt
    </label>
  );
}

// Enunciado com lacunas destacadas e, para o gestor, a resposta correta em destaque.
export function QuestionBody({ question: q, showAnswers }: { question: Question; showAnswers: boolean }) {
  return (
    <div className="mt-3 space-y-3">
      <p className="whitespace-pre-line text-[15px] font-medium leading-7 text-slate-900"><Statement text={q.enunciado} answers={showAnswers && q.tipo === "LACUNAS" ? q.lacunas?.respostas : undefined} /></p>
      {q.alternativas.length > 0 && (
        <ul className={q.tipo === "VERDADEIRO_FALSO" ? "grid grid-cols-2 gap-2" : "space-y-1.5"}>
          {q.alternativas.map((a, i) => (
            <li key={a.id} className={"flex items-center gap-2.5 rounded-xl border px-3 py-2 text-sm " + (showAnswers && a.correta ? "border-emerald-300 bg-emerald-50 font-semibold text-emerald-900" : "border-slate-200 text-slate-700")}>
              {q.tipo !== "VERDADEIRO_FALSO" && <span className={"flex h-6 w-6 shrink-0 items-center justify-center text-xs font-bold " + (q.tipo === "MULTIPLA_UMA" ? "rounded-full " : "rounded-md ") + (showAnswers && a.correta ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-600")}>{showAnswers && a.correta ? <Check size={13} aria-hidden /> : letter(i)}</span>}
              <span className="min-w-0 flex-1">{a.texto}</span>
              {showAnswers && a.correta && <span className="sr-only">(correta)</span>}
            </li>
          ))}
        </ul>
      )}
      {showAnswers && q.tipo === "MULTIPLA_VARIAS" && <p className="text-xs text-slate-500">Correção {q.correcao_modo === "PROPORCIONAL" ? "proporcional" : "integral"}.</p>}
      {showAnswers && q.tipo === "DISCURSIVA" && (q.resposta_esperada || q.criterios_correcao) && (
        <div className="space-y-1 rounded-xl bg-emerald-50/70 p-3 text-sm text-emerald-950">
          {q.resposta_esperada && <p><span className="font-bold">Resposta esperada:</span> {q.resposta_esperada}</p>}
          {q.criterios_correcao && <p><span className="font-bold">Critérios:</span> {q.criterios_correcao}</p>}
        </div>
      )}
      {showAnswers && q.tipo === "LACUNAS" && q.lacunas && (
        <p className="text-xs text-slate-500">
          {q.lacunas.diferenciar_maiusculas ? "Diferencia" : "Não diferencia"} maiúsculas · {q.lacunas.diferenciar_acentos ? "diferencia" : "não diferencia"} acentos
        </p>
      )}
      {showAnswers && q.explicacao && <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700"><span className="font-bold">Explicação:</span> {q.explicacao}</p>}
    </div>
  );
}

function Statement({ text, answers }: { text: string; answers?: string[][] }) {
  const parts = text.split(/_{3,}/);
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {part}
          {i < parts.length - 1 && (
            <span className={"mx-0.5 inline-flex min-w-[64px] items-center justify-center rounded-md border-b-2 px-2 align-baseline text-sm font-bold " + (answers ? "border-emerald-500 bg-emerald-50 text-emerald-800" : "border-violet-400 bg-violet-50 text-violet-700")}>
              {answers ? (answers[i]?.join(" / ") || "?") : i + 1}
            </span>
          )}
        </Fragment>
      ))}
    </>
  );
}
