import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Loader2, Plus, Save } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/shared/components/ui/ConfirmDialog";
import { BankService, QuestionService } from "../services/QuestionService";
import type { QuestionInput } from "../types";
import { countBlanks, emptyQuestion, toInput } from "../questionFormat";
import { ErrorBlock, LoadingBlock } from "../components/shared";
import { QuestionEditor } from "../components/QuestionEditor";
import { useAssessmentScope } from "../useAssessmentScope";
import { useUnsavedChanges } from "../useUnsavedChanges";
import { formatScore } from "../format";

// Remove espaços e alinha os grupos de respostas à quantidade de lacunas antes de enviar.
function normalize(q: QuestionInput): QuestionInput {
  const out = { ...q, enunciado: q.enunciado.trim() };
  if (q.tipo === "LACUNAS" && q.lacunas) {
    const n = countBlanks(q.enunciado);
    out.lacunas = { ...q.lacunas, respostas: Array.from({ length: n }, (_, i) => q.lacunas!.respostas[i] ?? []) };
  }
  if (q.tipo === "MULTIPLA_UMA" || q.tipo === "MULTIPLA_VARIAS") out.alternativas = q.alternativas.map(a => ({ ...a, texto: a.texto.trim() })).filter(a => a.texto || a.correta);
  return out;
}

type Loaded = { form: QuestionInput; versao: number | null; title: string; pointsLocked: boolean; maxScore?: number; categories: string[] };

export function QuestionEditorPage() {
  const { id, qid } = useParams();
  const navigate = useNavigate();
  const bank = !id;
  const back = bank ? "/avaliacoes/banco" : "/avaliacoes/" + id;
  const { scope } = useAssessmentScope();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [form, setForm] = useState<QuestionInput | null>(null);
  const [baseline, setBaseline] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [leaveTo, setLeaveTo] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const categories = BankService.list().then(r => r.categorias).catch(() => [] as string[]);
    const task = bank
      ? Promise.all([qid ? BankService.get(qid) : Promise.resolve(null), categories]).then(([q, cats]): Loaded => {
          if (q && !q.pode_editar) throw new Error("Somente quem criou a questão ou a administração pode alterá-la.");
          if (q?.arquivada) throw new Error("Reative a questão antes de editá-la.");
          return { form: q ? toInput(q) : { ...emptyQuestion(), trimestre_id: null }, versao: q?.versao ?? null, title: q ? "Editar questão do banco" : "Nova questão no banco", pointsLocked: false, categories: cats };
        })
      : Promise.all([QuestionService.list(id!), categories]).then(([list, cats]): Loaded => {
          if (!list.pode_editar) throw new Error("As questões desta avaliação não podem ser alteradas por você ou a avaliação não está mais em rascunho.");
          const q = qid ? list.questoes.find(x => x.id === qid) : null;
          if (qid && !q) throw new Error("Questão não encontrada.");
          const locked = list.avaliacao.distribuicao_pontos === "AUTOMATICA";
          const form = q ? toInput(q) : { ...emptyQuestion(), pontuacao: locked ? 0 : Math.max(0, list.resumo.pontuacao_restante) || 1 };
          return { form, versao: q?.versao ?? null, title: (q ? "Editar questão" : "Nova questão") + " · " + list.avaliacao.titulo, pointsLocked: locked, maxScore: list.avaliacao.pontuacao_maxima, categories: cats };
        });
    task
      .then(l => { if (!active) return; setLoaded(l); setForm(l.form); setBaseline(JSON.stringify(l.form)); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Não foi possível carregar a questão."); });
    return () => { active = false; };
  }, [bank, id, qid]);

  const dirty = useMemo(() => !!form && JSON.stringify(form) !== baseline, [form, baseline]);
  const blocker = useUnsavedChanges(dirty && !leaveTo);

  useEffect(() => { if (leaveTo && !dirty) navigate(leaveTo); }, [leaveTo, dirty, navigate]);

  async function save(another: boolean) {
    if (!form || !loaded) return;
    const payload = normalize(form);
    if (!payload.enunciado) { toast.error("Informe o enunciado da questão."); return; }
    setSaving(true);
    try {
      if (bank) {
        if (loaded.versao === null) await BankService.create(payload);
        else await BankService.update(qid!, { ...payload, versao: loaded.versao });
      } else if (loaded.versao === null) await QuestionService.create(id!, payload);
      else await QuestionService.update(id!, qid!, { ...payload, versao: loaded.versao });
      toast.success(loaded.versao === null ? "Questão adicionada." : "Alterações salvas.");
      if (another) {
        const next = { ...emptyQuestion(form.tipo), pontuacao: loaded.pointsLocked ? 0 : 1, trimestre_id: form.trimestre_id, categoria: form.categoria };
        setForm(next);
        setBaseline(JSON.stringify(next));
        document.querySelector(".ebd-main-scroll")?.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        setBaseline(JSON.stringify(form));
        setLeaveTo(back + (bank ? "" : "#questoes"));
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível salvar a questão.");
    } finally {
      setSaving(false);
    }
  }

  if (error) return <div className="space-y-4"><BackLink to={back} bank={bank} /><ErrorBlock message={error} /></div>;
  if (!form || !loaded) return <LoadingBlock label="Carregando questão..." />;

  return (
    <>
    <form className="mx-auto max-w-3xl space-y-4 sm:space-y-6" onSubmit={e => { e.preventDefault(); save(false); }}>
      <BackLink to={back} bank={bank} />
      <header>
        <h1 className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">{loaded.title}</h1>
        {dirty && <p className="mt-1 text-xs font-semibold text-amber-700">Alterações não salvas</p>}
        {loaded.pointsLocked && <p className="mt-1 text-sm text-slate-500">Distribuição automática: os {formatScore(loaded.maxScore ?? 0)} pontos da avaliação são divididos igualmente entre as questões.</p>}
      </header>

      <QuestionEditor value={form} onChange={setForm} pointsLocked={loaded.pointsLocked} categories={loaded.categories} trimesters={bank ? scope?.trimestres ?? [] : undefined} />

      <div className="sticky bottom-0 z-20 -mx-3 border-t border-slate-200 bg-white/95 px-3 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
        <div className="mx-auto flex max-w-3xl flex-wrap gap-2 sm:justify-end">
          <Link to={back} className="hidden h-12 items-center rounded-xl px-5 text-sm font-semibold text-slate-600 hover:bg-slate-100 sm:inline-flex">Cancelar</Link>
          {loaded.versao === null && (
            <button type="button" disabled={saving} onClick={() => save(true)} className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-60 sm:flex-none">
              <Plus size={18} aria-hidden /> Salvar e adicionar outra
            </button>
          )}
          <button type="submit" disabled={saving} className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60 sm:flex-none">
            {saving ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Save size={18} aria-hidden />} Salvar questão
          </button>
        </div>
      </div>

    </form>
    <ConfirmDialog
      open={blocker.state === "blocked"}
      title="Sair sem salvar?"
      description="As alterações feitas nesta questão serão perdidas."
      confirmText="Sair sem salvar"
      cancelText="Continuar editando"
      onConfirm={() => blocker.proceed?.()}
      onCancel={() => blocker.reset?.()}
    />
    </>
  );
}

function BackLink({ to, bank }: { to: string; bank: boolean }) {
  return (
    <Link to={to} className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700">
      <ArrowLeft size={18} aria-hidden /> {bank ? "Banco de questões" : "Voltar à avaliação"}
    </Link>
  );
}
