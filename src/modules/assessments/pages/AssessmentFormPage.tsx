import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, BookOpen, CalendarClock, Check, FilePlus2, Loader2, Save, Settings2, Users } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { AssessmentApiError, AssessmentService, newIdempotencyKey } from "../services/AssessmentService";
import type { Assessment, AssessmentSettings, ResultMode } from "../types";
import { ErrorBlock, LoadingBlock } from "../components/shared";
import { useAssessmentScope } from "../useAssessmentScope";

type Lesson = { id: string; numero: number; titulo: string; data: string; classe_id: string };

const EMPTY: AssessmentSettings = {
  titulo: "", descricao: "", instrucoes: "", congregacao_id: null, trimestre_id: null, aula_id: null,
  modo_liberacao: "MANUAL", libera_em: null, encerra_em: null, duracao_minutos: 30, tentativas_max: 1,
  pontuacao_maxima: 10, nota_minima: 6, embaralhar_questoes: false, embaralhar_alternativas: false,
  exibicao_resultado: "APOS_ENCERRAMENTO", permite_biblia: true,
};

// Converte ISO (UTC) para o valor de <input type="datetime-local"> no fuso do dispositivo, e vice-versa.
const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const fromLocalInput = (value: string) => (value ? new Date(value).toISOString() : null);

const input = "h-12 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-base text-slate-900 shadow-sm outline-none transition focus:border-blue-500 focus:ring-4 focus:ring-blue-100 sm:text-sm";

export function AssessmentFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { scope, error } = useAssessmentScope();
  const [form, setForm] = useState<AssessmentSettings>(EMPTY);
  const [classes, setClasses] = useState<string[]>([]);
  const [versao, setVersao] = useState<number | null>(null);
  const [loading, setLoading] = useState(!!id);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [lessons, setLessons] = useState<{ trimestre: string | null; rows: Lesson[] }>({ trimestre: null, rows: [] });
  const idempotency = useRef(newIdempotencyKey());

  useEffect(() => {
    if (!id) return;
    AssessmentService.get(id)
      .then(data => {
        const a = data as Assessment;
        if (!("pode_editar" in a) || !a.pode_editar) throw new Error("Você não possui permissão para editar esta avaliação.");
        const { classes: cls, versao: v } = a;
        setForm(Object.fromEntries(Object.keys(EMPTY).map(k => [k, a[k as keyof AssessmentSettings]])) as AssessmentSettings);
        setClasses(cls.map(c => c.id));
        setVersao(v);
      })
      .catch(e => setFormError(e instanceof Error ? e.message : "Não foi possível carregar."))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    const trimestre = form.trimestre_id;
    if (!trimestre) return;
    let active = true;
    fetch("/api/lessons/aulas?trimestre_id=" + encodeURIComponent(trimestre), { credentials: "same-origin", cache: "no-store" })
      .then(r => (r.ok ? r.json() : []))
      .then((rows: Lesson[]) => { if (active) setLessons({ trimestre, rows: Array.isArray(rows) ? rows : [] }); })
      .catch(() => { if (active) setLessons({ trimestre, rows: [] }); });
    return () => { active = false; };
  }, [form.trimestre_id]);

  const lessonOptions = useMemo(
    () => (lessons.trimestre === form.trimestre_id ? lessons.rows.filter(l => classes.includes(l.classe_id)) : []),
    [lessons, classes, form.trimestre_id],
  );
  const set = <K extends keyof AssessmentSettings>(key: K, value: AssessmentSettings[K]) => setForm(f => ({ ...f, [key]: value }));
  const toggleClass = (classId: string) => setClasses(c => (c.includes(classId) ? c.filter(x => x !== classId) : [...c, classId]));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError("");
    if (form.titulo.trim().length < 3) return setFormError("Informe um título com pelo menos 3 caracteres.");
    if (!classes.length) return setFormError("Selecione ao menos uma classe.");
    const payload = { ...form, aula_id: lessonOptions.some(l => l.id === form.aula_id) ? form.aula_id : null, classes };
    setSaving(true);
    try {
      const saved = id
        ? await AssessmentService.update(id, { ...payload, versao: versao ?? 0 })
        : await AssessmentService.create(payload, idempotency.current);
      toast.success(id ? "Avaliação atualizada." : "Avaliação criada como rascunho.");
      navigate("/avaliacoes/" + saved.id, { replace: true });
    } catch (err) {
      setFormError(err instanceof AssessmentApiError || err instanceof Error ? err.message : "Não foi possível salvar.");
    } finally {
      setSaving(false);
    }
  }

  if (error) return <ErrorBlock message={error} />;
  if (!scope || loading) return <LoadingBlock />;
  if (!scope.capacidades.criar) return <ErrorBlock message="Você não possui permissão para criar avaliações." />;
  if (id && versao === null) return <ErrorBlock message={formError || "Avaliação indisponível para edição."} />;

  return (
    <form onSubmit={submit} className="mx-auto max-w-3xl space-y-4 sm:space-y-6" noValidate>
      <Link to={id ? "/avaliacoes/" + id : "/avaliacoes"} className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700">
        <ArrowLeft size={18} aria-hidden /> Voltar
      </Link>
      <PageHeader title={id ? "Editar avaliação" : "Nova avaliação"} icon={FilePlus2} subtitle="As questões serão adicionadas no editor após salvar o rascunho." />

      <Section icon={BookOpen} title="Identificação">
        <Field label="Título" required>
          <input className={input} value={form.titulo} maxLength={200} onChange={e => set("titulo", e.target.value)} placeholder="Ex.: Avaliação da Lição 13" autoFocus={!id} />
        </Field>
        <Field label="Descrição">
          <textarea className={input + " h-24 py-3"} value={form.descricao} maxLength={5000} onChange={e => set("descricao", e.target.value)} />
        </Field>
        <Field label="Instruções para o aluno">
          <textarea className={input + " h-24 py-3"} value={form.instrucoes} maxLength={5000} onChange={e => set("instrucoes", e.target.value)} placeholder="Ex.: Leia cada questão com atenção antes de responder." />
        </Field>
      </Section>

      <Section icon={Users} title="Público">
        {scope.congregacoes.length > 0 && (
          <Field label="Congregação">
            <select className={input} value={form.congregacao_id ?? ""} onChange={e => set("congregacao_id", e.target.value || null)}>
              <option value="">Todas / não se aplica</option>
              {scope.congregacoes.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </Field>
        )}
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-slate-700">Classes <span className="text-red-600">*</span></legend>
          {scope.classes.length === 0 ? (
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Nenhuma classe sob sua responsabilidade foi encontrada.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {scope.classes.map(c => {
                const on = classes.includes(c.id);
                return (
                  <button type="button" key={c.id} aria-pressed={on} onClick={() => toggleClass(c.id)}
                    className={"inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition " + (on ? "bg-blue-600 text-white shadow-sm" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50")}>
                    {on && <Check size={16} aria-hidden />} {c.nome}
                  </button>
                );
              })}
            </div>
          )}
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Trimestre">
            <select className={input} value={form.trimestre_id ?? ""} onChange={e => setForm(f => ({ ...f, trimestre_id: e.target.value || null, aula_id: null }))}>
              <option value="">Nenhum</option>
              {scope.trimestres.map(t => <option key={t.id} value={t.id}>{t.numero}º trimestre de {t.ano}{t.ativo ? " (atual)" : ""}</option>)}
            </select>
          </Field>
          <Field label="Aula relacionada (opcional)">
            <select className={input} value={form.aula_id ?? ""} disabled={!lessonOptions.length} onChange={e => set("aula_id", e.target.value || null)}>
              <option value="">{form.trimestre_id ? (lessonOptions.length ? "Nenhuma" : "Sem aulas para as classes") : "Escolha um trimestre"}</option>
              {lessonOptions.map(l => <option key={l.id} value={l.id}>Aula {l.numero} — {l.titulo}</option>)}
            </select>
          </Field>
        </div>
      </Section>

      <Section icon={CalendarClock} title="Liberação e prazos">
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
          {(["MANUAL", "AGENDADA"] as const).map(m => (
            <button type="button" key={m} aria-pressed={form.modo_liberacao === m} onClick={() => set("modo_liberacao", m)}
              className={"h-11 rounded-lg text-sm font-semibold transition " + (form.modo_liberacao === m ? "bg-white text-blue-700 shadow-sm" : "text-slate-600")}>
              {m === "MANUAL" ? "Liberação manual" : "Liberação agendada"}
            </button>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={form.modo_liberacao === "AGENDADA" ? "Liberar em" : "Disponível a partir de (opcional)"} required={form.modo_liberacao === "AGENDADA"}>
            <input type="datetime-local" className={input} value={toLocalInput(form.libera_em)} onChange={e => set("libera_em", fromLocalInput(e.target.value))} />
          </Field>
          <Field label="Encerrar em (opcional)">
            <input type="datetime-local" className={input} value={toLocalInput(form.encerra_em)} onChange={e => set("encerra_em", fromLocalInput(e.target.value))} />
          </Field>
        </div>
        <p className="text-xs text-slate-500">A liberação efetiva e o encerramento automático serão ativados na etapa de liberação. Os horários são salvos no servidor em UTC.</p>
      </Section>

      <Section icon={Settings2} title="Regras">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Field label="Duração (min)">
            <input type="number" inputMode="numeric" min={1} max={600} className={input} value={form.duracao_minutos ?? ""} onChange={e => set("duracao_minutos", e.target.value ? Math.trunc(Number(e.target.value)) : null)} placeholder="Sem limite" />
          </Field>
          <Field label="Tentativas">
            <input type="number" inputMode="numeric" min={1} max={10} className={input} value={form.tentativas_max} onChange={e => set("tentativas_max", Math.trunc(Number(e.target.value)))} />
          </Field>
          <Field label="Pontuação máx.">
            <input type="number" inputMode="decimal" min={0.01} max={1000} step="0.01" className={input} value={form.pontuacao_maxima} onChange={e => set("pontuacao_maxima", Number(e.target.value))} />
          </Field>
          <Field label="Nota mínima">
            <input type="number" inputMode="decimal" min={0} step="0.01" className={input} value={form.nota_minima} onChange={e => set("nota_minima", Number(e.target.value))} />
          </Field>
        </div>
        <Field label="Exibição do resultado">
          <select className={input} value={form.exibicao_resultado} onChange={e => set("exibicao_resultado", e.target.value as ResultMode)}>
            <option value="IMEDIATA">Imediatamente após o envio</option>
            <option value="APOS_ENCERRAMENTO">Após o encerramento da avaliação</option>
            <option value="MANUAL">Quando o responsável publicar</option>
          </select>
        </Field>
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          <Toggle label="Embaralhar perguntas" checked={form.embaralhar_questoes} onChange={v => set("embaralhar_questoes", v)} />
          <Toggle label="Embaralhar alternativas" checked={form.embaralhar_alternativas} onChange={v => set("embaralhar_alternativas", v)} />
          <Toggle label="Permitir o leitor bíblico durante a avaliação" hint="Controla apenas os recursos do EBD Manager; não impede consultas externas no dispositivo." checked={form.permite_biblia} onChange={v => set("permite_biblia", v)} />
        </div>
      </Section>

      {formError && <ErrorBlock message={formError} />}

      <div className="sticky bottom-0 z-20 -mx-3 border-t border-slate-200 bg-white/95 px-3 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
        <div className="mx-auto flex max-w-3xl gap-3 sm:justify-end">
          <Link to={id ? "/avaliacoes/" + id : "/avaliacoes"} className="hidden h-12 items-center rounded-xl px-5 text-sm font-semibold text-slate-600 hover:bg-slate-100 sm:inline-flex">Cancelar</Link>
          <button type="submit" disabled={saving} className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60 sm:flex-none">
            {saving ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Save size={18} aria-hidden />}
            {id ? "Salvar alterações" : "Salvar rascunho"}
          </button>
        </div>
      </div>
    </form>
  );
}

function Section({ icon: Icon, title, children }: { icon: typeof BookOpen; title: string; children: ReactNode }) {
  return (
    <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
      <h2 className="flex items-center gap-2 text-base font-bold text-slate-900"><Icon size={18} className="text-blue-600" aria-hidden /> {title}</h2>
      {children}
    </section>
  );
}

function Field({ label, required, children }: { label: string; required?: boolean; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-slate-700">{label}{required && <span className="text-red-600"> *</span>}</span>
      {children}
    </label>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-[56px] cursor-pointer items-center justify-between gap-4 px-4 py-3">
      <span>
        <span className="block text-sm font-medium text-slate-800">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-slate-500">{hint}</span>}
      </span>
      <span className="relative inline-flex shrink-0">
        <input type="checkbox" role="switch" className="peer sr-only" checked={checked} onChange={e => onChange(e.target.checked)} />
        <span className="h-7 w-12 rounded-full bg-slate-300 transition peer-checked:bg-blue-600 peer-focus-visible:ring-4 peer-focus-visible:ring-blue-100" />
        <span className="absolute left-1 top-1 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
      </span>
    </label>
  );
}
