import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  AlertTriangle, ArrowLeft, ArrowRight, BookOpen, CalendarClock, CheckCircle2, Clock, ListChecks, Loader2, RefreshCcw, Send, ShieldCheck, Target, Trophy, Users,
} from "lucide-react";
import { toast } from "sonner";
import { AssessmentService } from "../services/AssessmentService";
import type { PublicationCheck, PublicationIssue } from "../types";
import { ErrorBlock, LoadingBlock } from "../components/shared";
import { formatDuration, formatScore } from "../format";
import { formatInZone, zoneLabel } from "../timezone";
import { primaryButton, secondaryButton } from "../ui";

const SECTION_LABEL: Record<PublicationIssue["secao"], string> = {
  permissao: "Permissão", situacao: "Situação", questoes: "Questões", regras: "Regras", publico: "Público", disponibilidade: "Disponibilidade", divulgacao: "Divulgação",
};
const fixLink = (id: string, issue: PublicationIssue) =>
  issue.secao === "questoes" ? "/avaliacoes/" + id + "#questoes"
    : issue.secao === "permissao" || issue.secao === "situacao" ? "/avaliacoes/" + id
      : "/avaliacoes/" + id + "/editar#" + (issue.secao === "regras" && issue.codigo === "pontuacao" ? "regras" : issue.secao);

export function AssessmentPublishPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [check, setCheck] = useState<PublicationCheck | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    AssessmentService.publication(id)
      .then(c => { if (active) { setError(""); setCheck(c); setConfirmed(false); } })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Não foi possível verificar a publicação."); });
    return () => { active = false; };
  }, [id, revision]);

  async function publish() {
    if (!check) return;
    setBusy(true);
    try {
      const r = await AssessmentService.publish(id, check.versao);
      toast.success(r.situacao === "AGENDADA" ? "Avaliação agendada." : "Avaliação publicada e disponível para os alunos.");
      navigate("/avaliacoes/" + id, { replace: true });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível publicar.");
      setBusy(false);
      setRevision(r => r + 1);
    }
  }

  const back = (
    <Link to={"/avaliacoes/" + id} className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700">
      <ArrowLeft size={18} aria-hidden /> Voltar à avaliação
    </Link>
  );
  if (error) return <div className="space-y-4">{back}<ErrorBlock message={error} /></div>;
  if (!check) return <LoadingBlock label="Verificando pendências..." />;
  const r = check.resumo, tz = r.fuso_horario;
  const audience = r.publico_modo === "ALUNOS" ? r.alunos_selecionados + " aluno(s) selecionado(s)" : r.classes.map(c => c.nome).join(", ");

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-4 sm:space-y-6">
      {back}
      <header>
        <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">Publicação</p>
        <h1 className="mt-1 text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">{r.titulo}</h1>
      </header>

      {check.pendencias.length > 0 ? (
        <section aria-labelledby="pendencias" className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-amber-600" aria-hidden />
            <h2 id="pendencias" className="flex-1 text-base font-bold text-amber-950">{check.pendencias.length === 1 ? "1 pendência impede a publicação" : check.pendencias.length + " pendências impedem a publicação"}</h2>
            <button type="button" onClick={() => setRevision(v => v + 1)} className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-amber-900 hover:bg-amber-100" aria-label="Verificar novamente"><RefreshCcw size={16} aria-hidden /></button>
          </div>
          <ul className="space-y-2.5">
            {check.pendencias.map(p => (
              <li key={p.codigo + p.mensagem} className="rounded-xl bg-white p-3.5 shadow-sm ring-1 ring-amber-100">
                <p className="text-[11px] font-bold uppercase tracking-wide text-amber-700">{SECTION_LABEL[p.secao]}</p>
                <p className="mt-0.5 text-sm font-semibold text-slate-900">{p.mensagem}</p>
                <p className="mt-1 text-sm text-slate-600">{p.orientacao}</p>
                {p.secao !== "permissao" && p.secao !== "situacao" && (
                  <Link to={fixLink(id, p)} className="mt-2 inline-flex min-h-[40px] items-center gap-1 text-sm font-semibold text-blue-700 hover:underline">Corrigir <ArrowRight size={16} aria-hidden /></Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="flex items-center gap-2 rounded-2xl bg-emerald-50 p-4 text-sm font-semibold text-emerald-800"><CheckCircle2 className="h-5 w-5" aria-hidden /> Nenhuma pendência. Revise o resumo e confirme.</p>
      )}

      <section aria-labelledby="resumo" className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
        <h2 id="resumo" className="mb-3 text-base font-bold text-slate-900">Resumo da publicação</h2>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          <Item icon={ListChecks} label="Questões" value={r.total_questoes} />
          <Item icon={Trophy} label="Pontuação máxima" value={formatScore(r.pontuacao_maxima)} />
          <Item icon={Target} label="Nota mínima" value={formatScore(r.nota_minima)} />
          <Item icon={Users} label="Alunos" value={r.alunos_elegiveis} />
          <Item icon={Users} label={r.publico_modo === "ALUNOS" ? "Público" : "Classes"} value={audience || "—"} wide />
          <Item icon={CalendarClock} label="Início" value={r.modo === "IMEDIATA" ? "Imediatamente ao confirmar" : formatInZone(r.libera_em, tz)} />
          <Item icon={CalendarClock} label="Encerramento" value={r.encerra_em ? formatInZone(r.encerra_em, tz) : "Manual"} />
          <Item icon={Clock} label="Duração" value={formatDuration(r.duracao_minutos)} />
          <Item icon={RefreshCcw} label="Tentativas" value={r.tentativas_max} />
          <Item icon={BookOpen} label="Consulta bíblica" value={r.permite_biblia ? "Permitida" : "Bloqueada no aplicativo"} wide />
        </dl>
        <p className="mt-3 text-xs text-slate-500">Horários em {zoneLabel(tz)}.{r.alunos_excluidos ? " " + r.alunos_excluidos + " aluno(s) excluído(s) individualmente." : ""}</p>
      </section>

      <section className="flex gap-3 rounded-2xl bg-slate-50 p-4 text-sm text-slate-600">
        <ShieldCheck className="h-5 w-5 shrink-0 text-blue-600" aria-hidden />
        <p>Ao publicar, enunciados, alternativas, gabarito, pontuação, referências bíblicas, critérios e regras ficam congelados em uma versão. Alterações no banco de questões não afetam a avaliação publicada.</p>
      </section>

      <div className="sticky bottom-0 z-20 -mx-3 space-y-3 border-t border-slate-200 bg-white/95 px-3 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
        {check.pode_publicar && (
          <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-white p-3 ring-1 ring-slate-200">
            <input type="checkbox" className="mt-0.5 h-5 w-5 accent-blue-600" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
            <span className="text-sm text-slate-800">Revisei o resumo e confirmo a {r.modo === "IMEDIATA" ? "liberação imediata" : "liberação agendada para " + formatInZone(r.libera_em, tz)}.</span>
          </label>
        )}
        <div className="flex gap-3">
          <Link to={"/avaliacoes/" + id} className={secondaryButton + " h-12 flex-1 sm:flex-none"}>Voltar</Link>
          <button type="button" onClick={publish} disabled={!check.pode_publicar || !confirmed || busy} className={primaryButton + " h-12 flex-[2] sm:flex-none"}>
            {busy ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Send size={18} aria-hidden />}
            {r.modo === "IMEDIATA" ? "Publicar agora" : "Agendar publicação"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Item({ icon: Icon, label, value, wide }: { icon: typeof Clock; label: string; value: ReactNode; wide?: boolean }) {
  return (
    <div className={"flex gap-2.5 " + (wide ? "col-span-2" : "")}>
      <Icon size={16} className="mt-0.5 shrink-0 text-slate-400" aria-hidden />
      <div className="min-w-0"><dt className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</dt><dd className="break-words font-semibold text-slate-800">{value}</dd></div>
    </div>
  );
}
