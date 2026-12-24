import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, BarChart3, Ban, Calculator, ChevronRight, Eye, EyeOff, Loader2, Megaphone, Save, Send } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { ErrorBlock, LoadingBlock } from "../components/shared";
import { StatCard } from "../components/grading";
import { Section, Segmented, Toggle } from "../components/form";
import { Sheet } from "../components/lifecycle";
import { formatDateTime } from "../format";
import { inputClass, primaryButton, secondaryButton, textareaClass } from "../ui";
import { DEFAULT_TIME_ZONE, utcToZonedInput, zonedInputToUtc, zoneLabel } from "../timezone";
import {
  ANNUL_LABEL, GradingService, POLICY_LABEL, RELEASE_LABEL, VISIBILITY, errorText, formatNumber, formatPercent,
  type AnnulPolicy, type AssessmentResults, type ReleaseMode, type Simulation, type VisibilityKey,
} from "../grading";

type ReleaseForm = { modo: ReleaseMode; em: string } & Record<VisibilityKey, boolean>;
const formFrom = (r: AssessmentResults): ReleaseForm => ({
  modo: r.divulgacao.modo, em: utcToZonedInput(r.divulgacao.divulgacao_em ?? (r.divulgacao.modo === "AGENDADA" ? r.divulgacao.em : null), DEFAULT_TIME_ZONE),
  ...Object.fromEntries(VISIBILITY.map(v => [v.key, r.divulgacao[v.key]])) as Record<VisibilityKey, boolean>,
});

export function AssessmentResultsPage() {
  const { id = "" } = useParams();
  const [data, setData] = useState<AssessmentResults | null>(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState<ReleaseForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<"divulgar" | "ocultar" | null>(null);

  const accept = useCallback((r: AssessmentResults) => { setData(r); setForm(formFrom(r)); }, []);
  useEffect(() => {
    let active = true;
    GradingService.results(id).then(r => { if (active) { accept(r); setError(""); } }).catch(e => { if (active) setError(errorText(e)); });
    return () => { active = false; };
  }, [id, accept]);

  if (error) return <div className="space-y-4"><Back id={id} /><ErrorBlock message={error} /></div>;
  if (!data || !form) return <LoadingBlock label="Carregando resultados..." />;
  const ind = data.indicadores, manage = data.avaliacao.pode_gerenciar;
  const changed = JSON.stringify(form) !== JSON.stringify(formFrom(data));

  async function saveRelease() {
    if (!form || !data) return;
    const em = form.modo === "AGENDADA" && form.em ? zonedInputToUtc(form.em, DEFAULT_TIME_ZONE) : null;
    if (form.modo === "AGENDADA" && form.em && !em) { toast.error("Data de divulgação inválida."); return; }
    setBusy(true);
    try {
      accept(await GradingService.saveRelease(data.avaliacao.id, {
        versao: data.avaliacao.versao, divulgacao_modo: form.modo, divulgacao_em: em,
        ...Object.fromEntries(VISIBILITY.map(v => [v.key, form[v.key]])),
      }));
      toast.success("Configuração de divulgação salva.");
    } catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
  }

  async function publish(kind: "divulgar" | "ocultar") {
    if (!data) return;
    setBusy(true);
    try {
      accept(kind === "divulgar" ? await GradingService.publish(data.avaliacao.id, data.avaliacao.versao) : await GradingService.hide(data.avaliacao.id, data.avaliacao.versao));
      toast.success(kind === "divulgar" ? "Resultados divulgados aos alunos." : "Resultados ocultados dos alunos.");
      setConfirm(null);
    } catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
  }

  const releaseStatus = data.divulgacao.alcancada
    ? "Resultados com correção concluída estão visíveis para os alunos."
    : data.divulgacao.modo === "AGENDADA" ? (data.divulgacao.em ? "Divulgação agendada para " + formatDateTime(data.divulgacao.em) + "." : "Divulgação no encerramento da avaliação.") : "Os resultados ainda não foram divulgados.";

  return (
    <div className="space-y-4 sm:space-y-6">
      <Back id={id} />
      <PageHeader title="Resultados e divulgação" icon={BarChart3} subtitle={data.avaliacao.titulo} />

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-4">
        <StatCard label="Alunos com entrega" value={ind.alunos} hint={ind.pendentes + " com correção pendente"} />
        <StatCard label="Média" value={formatNumber(ind.media_nota)} hint={"Aproveitamento " + formatPercent(ind.media_aproveitamento)} />
        <StatCard label="Aprovados" value={ind.aprovados} tone="text-emerald-700" hint={"Nota mínima " + formatNumber(data.avaliacao.nota_minima)} />
        <StatCard label="Abaixo da mínima" value={ind.abaixo_minima} tone={ind.abaixo_minima ? "text-rose-700" : "text-slate-900"} hint={ind.divulgados + " resultado(s) divulgado(s)"} />
      </div>

      <Section icon={Megaphone} title="Divulgação" aside={<span className={"rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset " + (data.divulgacao.alcancada ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-slate-100 text-slate-600 ring-slate-200")}>{data.divulgacao.alcancada ? "Divulgados" : "Não divulgados"}</span>}>
        <p className="text-sm text-slate-600">{releaseStatus} Nenhum resultado com correção pendente é exibido. Política de nota: <strong>{POLICY_LABEL[data.avaliacao.politica_nota]}</strong>.</p>
        <fieldset disabled={!manage || busy} className="space-y-4">
          <Segmented label="Modo de divulgação" value={form.modo} onChange={modo => setForm({ ...form, modo })} options={(["AUTOMATICA", "MANUAL", "AGENDADA"] as ReleaseMode[]).map(v => ({ value: v, label: v === "AUTOMATICA" ? "Automática" : v === "MANUAL" ? "Manual" : "Agendada" }))} />
          <p className="text-xs text-slate-500">{RELEASE_LABEL[form.modo]}: {form.modo === "AUTOMATICA" ? "cada resultado aparece assim que a correção do aluno é concluída." : form.modo === "MANUAL" ? "os resultados aparecem quando você clicar em Divulgar agora." : "os resultados aparecem no horário escolhido (ou no encerramento, se nenhum horário for informado)."}</p>
          {form.modo === "AGENDADA" && (
            <label className="block max-w-xs text-sm font-semibold text-slate-700">Divulgar em ({zoneLabel(DEFAULT_TIME_ZONE)})
              <input type="datetime-local" className={inputClass + " mt-1"} value={form.em} onChange={e => setForm({ ...form, em: e.target.value })} />
              <span className="mt-1 block text-xs font-normal text-slate-500">Em branco: divulga no encerramento ({formatDateTime(data.divulgacao.encerra_em)}).</span>
            </label>
          )}
          <div className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
            {VISIBILITY.map(v => <Toggle key={v.key} label={v.label} hint={v.hint} checked={form[v.key]} onChange={c => setForm({ ...form, [v.key]: c })} />)}
          </div>
          {manage && (
            <div className="flex flex-wrap gap-2">
              <button type="button" className={primaryButton} disabled={!changed || busy} onClick={() => void saveRelease()}>{busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Save size={16} aria-hidden />} Salvar configuração</button>
              <button type="button" className={secondaryButton} disabled={busy || changed} onClick={() => setConfirm("divulgar")}><Send size={16} aria-hidden /> Divulgar agora</button>
              {data.divulgacao.alcancada && <button type="button" className={secondaryButton} disabled={busy || changed} onClick={() => setConfirm("ocultar")}><EyeOff size={16} aria-hidden /> Ocultar resultados</button>}
            </div>
          )}
          {!manage && <p className="text-xs text-slate-500">Somente quem criou a avaliação, o administrador ou o superintendente alteram a divulgação.</p>}
        </fieldset>
      </Section>

      <Section icon={Eye} title={"Alunos (" + data.alunos.length + ")"}>
        {!data.alunos.length && <p className="text-sm text-slate-500">Nenhuma entrega até o momento.</p>}
        <ul className="divide-y divide-slate-100">
          {data.alunos.map(a => (
            <li key={a.pessoa_id}>
              <Link to={"/avaliacoes/correcoes/" + a.tentativa_id + "?avaliacao_id=" + data.avaliacao.id} className="flex items-center gap-3 py-3 hover:bg-slate-50 sm:px-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-slate-900">{a.nome}</p>
                  <p className="text-xs text-slate-500">{[a.classe, a.tentativas + " tentativa(s)", a.status === "FINAL" ? (a.divulgado ? "divulgado" : "aguardando divulgação") : a.pendentes + " correção(ões) pendente(s)"].filter(Boolean).join(" · ")}</p>
                </div>
                <div className="text-right">
                  <p className={"font-extrabold tabular-nums " + (a.status !== "FINAL" ? "text-slate-400" : a.aprovado === 0 ? "text-rose-700" : "text-emerald-700")}>{a.status === "FINAL" ? formatNumber(a.nota) : "—"}</p>
                  <p className="text-[11px] text-slate-500">{a.status === "FINAL" ? formatPercent(a.percentual) + (a.aprovado ? " · aprovado" : " · abaixo da mínima") : "em correção"}</p>
                </div>
                <ChevronRight size={18} className="text-slate-400" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </Section>

      <AnnulSection data={data} onDone={accept} />

      {confirm && (
        <Sheet title={confirm === "divulgar" ? "Divulgar resultados agora?" : "Ocultar resultados?"} onClose={() => setConfirm(null)} footer={<>
          <button type="button" className={secondaryButton + " flex-1"} onClick={() => setConfirm(null)}>Voltar</button>
          <button type="button" className={primaryButton + " flex-1"} disabled={busy} onClick={() => void publish(confirm)}>{busy && <Loader2 size={16} className="animate-spin" aria-hidden />}{confirm === "divulgar" ? "Divulgar" : "Ocultar"}</button>
        </>}>
          <p className="text-sm text-slate-700">{confirm === "divulgar"
            ? "Os alunos com correção concluída passam a ver o resultado conforme as opções de exibição. Quem ainda tiver questões pendentes verá o resultado assim que a correção terminar."
            : "Os alunos deixam de ver notas, respostas e feedback até uma nova divulgação. Nenhuma correção é apagada."}</p>
        </Sheet>
      )}
    </div>
  );
}

function AnnulSection({ data, onDone }: { data: AssessmentResults; onDone: (r: AssessmentResults) => void }) {
  const available = data.questoes.filter(q => !q.anulada);
  const [questao, setQuestao] = useState(available[0]?.id ?? "");
  const [politica, setPolitica] = useState<AnnulPolicy>("PONTUACAO_INTEGRAL");
  const [justificativa, setJustificativa] = useState("");
  const [sim, setSim] = useState<Simulation | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const manage = data.avaliacao.pode_gerenciar;

  async function simulate() {
    setBusy(true);
    try { setSim(await GradingService.simulate(data.avaliacao.id, questao, politica)); setOpen(true); }
    catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
  }
  async function confirm() {
    setBusy(true);
    try {
      onDone(await GradingService.annul(data.avaliacao.id, questao, politica, justificativa.trim()));
      toast.success("Questão anulada e notas recalculadas.");
      setOpen(false); setSim(null); setJustificativa(""); setQuestao("");
    } catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
  }

  return (
    <Section icon={Ban} title="Anulação de questões">
      <p className="text-sm text-slate-600">A anulação não altera o gabarito publicado nem as respostas dos alunos: ela fica registrada com justificativa e as notas são recalculadas. Confira a simulação antes de confirmar.</p>
      {data.anulacoes.length > 0 && (
        <ul className="space-y-2">
          {data.anulacoes.map(a => {
            const q = data.questoes.find(x => x.id === a.questao_id);
            return (
              <li key={a.questao_id} className="rounded-xl bg-zinc-50 p-3 text-sm ring-1 ring-inset ring-zinc-200">
                <p className="font-semibold text-slate-900">Questão {q?.numero} · {ANNUL_LABEL[a.politica].label}</p>
                <p className="text-slate-700">{a.justificativa}</p>
                <p className="mt-1 text-xs text-slate-500">{formatDateTime(a.created_at)}{a.autor ? " · " + a.autor : ""}{a.resumo.media_antes !== undefined ? " · média " + formatNumber(a.resumo.media_antes) + " → " + formatNumber(a.resumo.media_depois) : ""}</p>
              </li>
            );
          })}
        </ul>
      )}
      {manage && available.length > 0 && (
        <div className="space-y-3">
          <label className="block text-sm font-semibold text-slate-700">Questão
            <select className={inputClass + " mt-1"} value={questao} onChange={e => { setQuestao(e.target.value); setSim(null); }}>
              <option value="">Selecione</option>
              {available.map(q => <option key={q.id} value={q.id}>{q.numero}. {q.enunciado.slice(0, 90)}</option>)}
            </select>
          </label>
          <div role="radiogroup" aria-label="Política de anulação" className="grid gap-2 sm:grid-cols-2">
            {(Object.keys(ANNUL_LABEL) as AnnulPolicy[]).map(p => (
              <label key={p} className={"flex cursor-pointer gap-3 rounded-xl p-3 ring-1 ring-inset " + (politica === p ? "bg-blue-50 ring-blue-300" : "bg-white ring-slate-200")}>
                <input type="radio" name="politica" className="mt-1" checked={politica === p} onChange={() => { setPolitica(p); setSim(null); }} />
                <span><span className="block text-sm font-semibold text-slate-900">{ANNUL_LABEL[p].label}</span><span className="text-xs text-slate-600">{ANNUL_LABEL[p].hint}</span></span>
              </label>
            ))}
          </div>
          <button type="button" className={secondaryButton} disabled={!questao || busy} onClick={() => void simulate()}><Calculator size={16} aria-hidden /> Simular impacto</button>
        </div>
      )}
      {open && sim && (
        <Sheet title={"Anular a questão " + sim.questao.numero + "?"} onClose={() => setOpen(false)} footer={<>
          <button type="button" className={secondaryButton + " flex-1"} onClick={() => setOpen(false)}>Voltar</button>
          <button type="button" className={primaryButton + " flex-1 bg-rose-600 hover:bg-rose-700"} disabled={busy || justificativa.trim().length < 10} onClick={() => void confirm()}>{busy && <Loader2 size={16} className="animate-spin" aria-hidden />}Confirmar anulação</button>
        </>}>
          <p className="text-sm text-slate-700">{ANNUL_LABEL[sim.politica].hint}</p>
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">Média da turma</dt><dd className="font-bold">{formatNumber(sim.media_antes)} → {formatNumber(sim.media_depois)}</dd></div>
            <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">Aprovados</dt><dd className="font-bold">{sim.aprovados_antes} → {sim.aprovados_depois}</dd></div>
            <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">Tentativas recalculadas</dt><dd className="font-bold">{sim.tentativas}</dd></div>
            <div className="rounded-xl bg-slate-50 p-3"><dt className="text-xs text-slate-500">Mudam de situação</dt><dd className="font-bold">{sim.mudam_situacao}</dd></div>
          </dl>
          {sim.alunos.length > 0 && (
            <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-xl ring-1 ring-slate-200" aria-label="Impacto por aluno">
              {sim.alunos.map(a => (
                <li key={a.pessoa_id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="truncate">{a.nome}</span>
                  <span className="shrink-0 tabular-nums text-slate-700">{formatNumber(a.antes.nota)} → <strong>{formatNumber(a.depois.nota)}</strong></span>
                </li>
              ))}
            </ul>
          )}
          <label className="block text-sm font-semibold text-slate-700">Justificativa <span className="text-red-600">*</span>
            <textarea rows={3} maxLength={1000} className={textareaClass + " mt-1"} value={justificativa} onChange={e => setJustificativa(e.target.value)} placeholder="Ex.: enunciado ambíguo; alternativa correta com erro de digitação." />
          </label>
          <p className="text-xs text-slate-500">A anulação é definitiva e fica registrada na auditoria. As correções anteriores são preservadas no histórico.</p>
        </Sheet>
      )}
    </Section>
  );
}

function Back({ id }: { id: string }) {
  return <Link to={"/avaliacoes/" + id} className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700"><ArrowLeft size={18} aria-hidden /> Avaliação</Link>;
}
