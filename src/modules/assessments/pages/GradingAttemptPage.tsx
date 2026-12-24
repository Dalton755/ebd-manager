import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, ChevronLeft, ChevronRight, FastForward, History, Info, Loader2, Save, Users } from "lucide-react";
import { toast } from "sonner";
import { ErrorBlock, LoadingBlock } from "../components/shared";
import { AnswerView, ItemBadge } from "../components/grading";
import { BibleReferenceChips } from "../components/BibleReference";
import { formatDateTime } from "../format";
import { inputClass, primaryButton, secondaryButton, textareaClass } from "../ui";
import { GradingService, ITEM_STATE, errorText, formatNumber, formatPercent, type AttemptGrading, type GradingQuestion } from "../grading";
import { TYPE_LABEL } from "../questionFormat";

type Draft = { pontuacao: string; feedback: string; justificativa: string };
const toDraft = (q: GradingQuestion): Draft => ({ pontuacao: q.correcao?.pontuacao === null || q.correcao?.pontuacao === undefined ? "" : String(q.correcao.pontuacao).replace(".", ","), feedback: q.correcao?.feedback ?? "", justificativa: "" });
const parseScore = (s: string) => { const t = s.trim().replace(",", "."); return t === "" ? null : Number(t); };

export function GradingAttemptPage() {
  const { tid = "" } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [data, setData] = useState<AttemptGrading | null>(null);
  const [error, setError] = useState("");
  const [index, setIndex] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const back = "/avaliacoes/correcoes" + (params.toString() ? "?" + params.toString() : "");
  const suffix = params.toString() ? "?" + params.toString() : "";

  const accept = useCallback((d: AttemptGrading, keepIndex: boolean) => {
    setData(d);
    setDrafts(Object.fromEntries(d.questoes.map(q => [q.id, toDraft(q)])));
    if (!keepIndex) {
      const first = d.questoes.findIndex(q => q.correcao?.situacao === "PENDENTE");
      setIndex(first >= 0 ? first : 0);
    }
  }, []);

  useEffect(() => {
    let active = true;
    GradingService.attempt(tid)
      .then(d => { if (active) { accept(d, false); setError(""); } })
      .catch(e => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [tid, accept]);

  const q = data?.questoes[index];
  const draft = q ? drafts[q.id] : undefined;
  const dirty = useMemo(() => {
    if (!data) return new Set<string>();
    return new Set(data.questoes.filter(x => {
      const d = drafts[x.id], o = toDraft(x);
      return d && (d.pontuacao.trim() !== o.pontuacao || d.feedback.trim() !== o.feedback.trim());
    }).map(x => x.id));
  }, [data, drafts]);

  if (error) return <div className="space-y-4"><BackLink to={back} /><ErrorBlock message={error} /></div>;
  if (!data || !q || !draft) return <LoadingBlock label="Carregando correção..." />;

  const t = data.tentativa, nav = data.navegacao;
  const item = q.correcao;
  const score = parseScore(draft.pontuacao);
  const scoreChanged = item ? (score ?? null) !== (item.pontuacao ?? null) : false;
  const needsJustification = !!item && item.situacao !== "PENDENTE" && item.situacao !== "ANULADA" && scoreChanged && score !== null;
  const invalid = score !== null && (!Number.isFinite(score) || score < 0 || score > q.pontuacao);
  const update = (patch: Partial<Draft>) => setDrafts(d => ({ ...d, [q.id]: { ...d[q.id], ...patch } }));
  const go = (i: number) => { setIndex(i); setShowHistory(false); window.scrollTo?.({ top: 0, behavior: "smooth" }); };

  const save = async (next: boolean) => {
    if (!item) return;
    if (invalid) { toast.error("A pontuação deve estar entre 0 e " + formatNumber(q.pontuacao) + "."); return; }
    if (needsJustification && draft.justificativa.trim().length < 10) { toast.error("Explique o motivo da alteração da nota (mínimo de 10 caracteres)."); return; }
    setSaving(true);
    try {
      const d = await GradingService.saveItem(t.id, q.id, {
        versao: item.versao, feedback: draft.feedback.trim() || null,
        ...(score !== null ? { pontuacao: score } : {}), ...(needsJustification ? { justificativa: draft.justificativa.trim() } : {}),
      });
      const keep = { ...drafts };
      delete keep[q.id];
      setData(d);
      setDrafts(Object.fromEntries(d.questoes.map(x => [x.id, x.id in keep ? keep[x.id] : toDraft(x)])));
      toast.success(d.tentativa.correcao_status === "CONCLUIDA" && t.correcao_status !== "CONCLUIDA" ? "Correção concluída. A nota foi calculada." : "Correção salva.");
      if (next) {
        const after = d.questoes.findIndex((x, i) => i > index && x.correcao?.situacao === "PENDENTE");
        if (after >= 0) go(after); else if (index < d.questoes.length - 1) go(index + 1);
      }
    } catch (e) {
      toast.error(errorText(e));
    } finally { setSaving(false); }
  };

  const history = data.historico.filter(h => h.questao_id === q.id);
  const pendingCount = data.questoes.filter(x => x.correcao?.situacao === "PENDENTE").length;

  return (
    <div className="space-y-4 pb-24 sm:space-y-5">
      <BackLink to={back} />

      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{data.avaliacao.titulo}</p>
            <h1 className="mt-0.5 text-xl font-extrabold text-slate-900 sm:text-2xl">{data.aluno.nome}</h1>
            <p className="mt-0.5 text-sm text-slate-600">{[data.aluno.classe, "Tentativa " + t.numero, t.status === "EXPIRADA" ? "entregue automaticamente ao fim do tempo" : "entregue pelo aluno", formatDateTime(t.finalizada_em)].filter(Boolean).join(" · ")}</p>
          </div>
          <div className="text-right">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t.correcao_status === "CONCLUIDA" ? "Nota final" : "Nota provisória"}</p>
            <p className={"text-3xl font-extrabold tabular-nums " + (t.correcao_status !== "CONCLUIDA" ? "text-slate-400" : t.aprovado === 0 ? "text-rose-700" : "text-emerald-700")}>
              {formatNumber(t.nota)}<span className="text-base font-semibold text-slate-400"> / {formatNumber(data.avaliacao.escala)}</span>
            </p>
            <p className="text-xs text-slate-500">
              {t.correcao_status === "CONCLUIDA" ? formatPercent(t.percentual) + " · " + (t.aprovado ? "Aprovado" : "Abaixo da nota mínima (" + formatNumber(data.avaliacao.nota_minima) + ")") : pendingCount + " questão(ões) aguardando correção"}
            </p>
          </div>
        </div>
        <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
          {[["Corretas", t.acertos], ["Parciais", t.parciais], ["Incorretas", t.erros], ["Em branco", t.nao_respondidas], ["Pendentes", t.pendentes], ["Anuladas", t.anuladas]].map(([l, v]) =>
            <div key={l as string} className="flex gap-1"><dt>{l}:</dt><dd className="font-semibold text-slate-900">{v as number}</dd></div>)}
        </dl>
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
          <span className="inline-flex items-center gap-1.5 text-sm text-slate-600"><Users size={16} aria-hidden /> Aluno {nav.posicao} de {nav.total}</span>
          <div className="ml-auto flex flex-wrap gap-2">
            <button type="button" className={secondaryButton} disabled={!nav.anterior} onClick={() => nav.anterior && navigate("/avaliacoes/correcoes/" + nav.anterior + suffix)}><ChevronLeft size={16} aria-hidden /> Anterior</button>
            <button type="button" className={secondaryButton} disabled={!nav.proxima} onClick={() => nav.proxima && navigate("/avaliacoes/correcoes/" + nav.proxima + suffix)}>Próximo <ChevronRight size={16} aria-hidden /></button>
            <button type="button" className={secondaryButton} disabled={!nav.proxima_pendente} onClick={() => nav.proxima_pendente && navigate("/avaliacoes/correcoes/" + nav.proxima_pendente + suffix)}><FastForward size={16} aria-hidden /> Próximo pendente</button>
          </div>
        </div>
      </section>

      <nav aria-label="Questões" className="sticky top-0 z-10 -mx-1 flex gap-1.5 overflow-x-auto bg-slate-50/95 px-1 py-2 backdrop-blur">
        {data.questoes.map((x, i) => {
          const st = x.correcao?.situacao ?? "PENDENTE";
          return (
            <button key={x.id} type="button" onClick={() => go(i)} aria-current={i === index ? "step" : undefined} aria-label={"Questão " + x.numero + ": " + ITEM_STATE[st].label + (dirty.has(x.id) ? ", alteração não salva" : "")}
              className={"relative flex h-10 min-w-10 shrink-0 items-center justify-center rounded-xl px-2 text-sm font-bold ring-1 ring-inset transition " + (i === index ? "bg-blue-600 text-white ring-blue-600" : ITEM_STATE[st].className)}>
              {x.numero}
              {dirty.has(x.id) && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-white" aria-hidden />}
            </button>
          );
        })}
      </nav>

      <article className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6" aria-labelledby="questao-atual">
        <header className="flex flex-wrap items-center gap-2">
          <h2 id="questao-atual" className="text-base font-bold text-slate-900">Questão {q.numero}</h2>
          <span className="text-xs font-medium text-slate-500">{TYPE_LABEL[q.tipo]} · vale {formatNumber(q.pontuacao)} ponto(s){q.tipo === "MULTIPLA_VARIAS" ? " · correção " + (q.correcao_modo === "PROPORCIONAL" ? "proporcional" : "integral") : ""}</span>
          {item && <span className="ml-auto"><ItemBadge state={item.situacao} /></span>}
        </header>
        <p className="whitespace-pre-line text-[15px] leading-7 text-slate-900">{q.enunciado}</p>
        {q.referencia_biblica && <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">Referências: <BibleReferenceChips text={q.referencia_biblica} compact /></div>}

        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-700">Resposta apresentada</h3>
          <AnswerView tipo={q.tipo} answer={q.resposta} alternatives={q.alternativas} showCorrect accepted={q.lacunas?.respostas} />
        </div>
        {(q.resposta_esperada || q.criterios_correcao || q.explicacao) && (
          <div className="grid gap-3 sm:grid-cols-2">
            {q.resposta_esperada && <Note title="Resposta esperada" text={q.resposta_esperada} />}
            {q.criterios_correcao && <Note title="Critérios de correção" text={q.criterios_correcao} />}
            {q.explicacao && <Note title="Explicação" text={q.explicacao} />}
          </div>
        )}
        {q.tipo === "LACUNAS" && q.lacunas && <p className="text-xs text-slate-500">Comparação {q.lacunas.diferenciar_maiusculas ? "diferencia" : "ignora"} maiúsculas e {q.lacunas.diferenciar_acentos ? "diferencia" : "ignora"} acentos; espaços extras são sempre ignorados.</p>}

        {q.anulacao ? (
          <div className="flex gap-2 rounded-xl bg-zinc-50 p-3 text-sm text-zinc-700 ring-1 ring-inset ring-zinc-200"><Info size={16} className="mt-0.5 shrink-0" aria-hidden />
            <span>Questão anulada ({q.anulacao.politica === "DESCONSIDERAR" ? "desconsiderada no cálculo" : "pontuação integral para todos"}). Motivo: {q.anulacao.justificativa}</span></div>
        ) : item && (
          <form className="space-y-3 border-t border-slate-100 pt-4" onSubmit={e => { e.preventDefault(); void save(false); }}>
            <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
              <label className="block text-sm font-semibold text-slate-700">Pontuação atribuída
                <div className="mt-1 flex items-center gap-2">
                  <input inputMode="decimal" aria-invalid={invalid} className={inputClass + (invalid ? " border-rose-400" : "")} value={draft.pontuacao} placeholder="—" onChange={e => update({ pontuacao: e.target.value })} />
                  <span className="shrink-0 text-sm text-slate-500">/ {formatNumber(q.pontuacao)}</span>
                </div>
                {item.automatica !== null && item.origem !== "AUTOMATICA" && <span className="mt-1 block text-xs font-normal text-slate-500">Correção automática: {formatNumber(item.automatica)}</span>}
              </label>
              <div className="flex flex-wrap items-end gap-2">
                {[["Zero", 0], ["Metade", Math.round(q.pontuacao * 50) / 100], ["Total", q.pontuacao]].map(([l, v]) => (
                  <button key={l as string} type="button" className={secondaryButton} onClick={() => update({ pontuacao: String(v).replace(".", ",") })}>{l as string}</button>
                ))}
              </div>
            </div>
            <label className="block text-sm font-semibold text-slate-700">Feedback para o aluno
              <textarea rows={3} maxLength={5000} className={textareaClass + " mt-1"} value={draft.feedback} onChange={e => update({ feedback: e.target.value })} placeholder="Comentário individual, respeitoso e construtivo (opcional)." />
            </label>
            {needsJustification && (
              <label className="block text-sm font-semibold text-slate-700">Justificativa da alteração da nota <span className="text-red-600">*</span>
                <textarea rows={2} maxLength={1000} className={textareaClass + " mt-1"} value={draft.justificativa} onChange={e => update({ justificativa: e.target.value })} placeholder="Ex.: revisão solicitada pelo aluno; resposta conferida com o professor." />
                <span className="mt-1 block text-xs font-normal text-slate-500">A nota anterior ({formatNumber(item.pontuacao)}) fica registrada no histórico.</span>
              </label>
            )}
            <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap gap-2 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:p-0">
              <button type="submit" className={secondaryButton + " flex-1 sm:flex-none"} disabled={saving || invalid || !dirty.has(q.id)}>
                {saving ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Save size={16} aria-hidden />} Salvar
              </button>
              <button type="button" className={primaryButton + " flex-1 sm:flex-none"} disabled={saving || invalid} onClick={() => dirty.has(q.id) ? void save(true) : go(Math.min(index + 1, data.questoes.length - 1))}>
                <span className="whitespace-nowrap">{dirty.has(q.id) ? "Salvar e avançar" : "Próxima questão"}</span> <ChevronRight size={16} aria-hidden />
              </button>
            </div>
            {item.corretor && <p className="text-xs text-slate-500">Última correção por {item.corretor} em {formatDateTime(item.corrigida_em)}.</p>}
          </form>
        )}

        <div className="flex items-center justify-between border-t border-slate-100 pt-3">
          <button type="button" className={secondaryButton} disabled={index === 0} onClick={() => go(index - 1)}><ChevronLeft size={16} aria-hidden /> Questão anterior</button>
          <button type="button" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700" onClick={() => setShowHistory(s => !s)} aria-expanded={showHistory}>
            <History size={16} aria-hidden /> Histórico ({history.length})
          </button>
        </div>
        {showHistory && (
          <ol className="space-y-2" aria-label="Histórico da questão">
            {history.map(h => (
              <li key={h.id} className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">
                <span className="font-semibold text-slate-800">{HISTORY_LABEL[h.tipo] ?? h.tipo}</span> · {formatDateTime(h.created_at)}{h.autor ? " · " + h.autor : ""}
                {(h.pontuacao_anterior !== null || h.pontuacao_nova !== null) && <span> · {formatNumber(h.pontuacao_anterior)} → {formatNumber(h.pontuacao_nova)}</span>}
                {h.justificativa && <span className="block text-slate-700">Justificativa: {h.justificativa}</span>}
              </li>
            ))}
            {!history.length && <li className="text-xs text-slate-500">Sem registros.</li>}
          </ol>
        )}
      </article>
    </div>
  );
}

const HISTORY_LABEL: Record<string, string> = { AUTOMATICA: "Correção automática", MANUAL: "Correção manual", REVISAO: "Revisão de nota", FEEDBACK: "Feedback atualizado", ANULACAO: "Anulação" };

function Note({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-xl bg-amber-50/60 p-3 ring-1 ring-inset ring-amber-100">
      <p className="text-xs font-semibold uppercase tracking-wide text-amber-800">{title}</p>
      <p className="mt-1 whitespace-pre-line text-sm leading-6 text-slate-800">{text}</p>
    </div>
  );
}

function BackLink({ to }: { to: string }) {
  return <Link to={to} className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700"><ArrowLeft size={18} aria-hidden /> Central de correção</Link>;
}
