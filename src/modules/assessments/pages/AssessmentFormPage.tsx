import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, BookOpen, CalendarClock, Check, Eye, FilePlus2, Loader2, Save, Search, Settings2, UserMinus, Users, X } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { AssessmentApiError, AssessmentService, newIdempotencyKey } from "../services/AssessmentService";
import type { Assessment, AssessmentSettings, AudienceMode, Person, ResultMode } from "../types";
import { ErrorBlock, LoadingBlock } from "../components/shared";
import { Field, Section, Segmented, Toggle } from "../components/form";
import { useAssessmentScope } from "../useAssessmentScope";
import { DEFAULT_TIME_ZONE, utcToZonedInput, zonedInputToUtc, zoneLabel } from "../timezone";
import { inputClass, textareaClass } from "../ui";

type Lesson = { id: string; numero: number; titulo: string; data: string; classe_id: string };

const EMPTY: AssessmentSettings = {
  titulo: "", descricao: "", instrucoes: "", congregacao_id: null, trimestre_id: null, aula_id: null,
  modo_liberacao: "MANUAL", libera_em: null, encerra_em: null, duracao_minutos: 30, tentativas_max: 1,
  pontuacao_maxima: 10, nota_minima: 6, embaralhar_questoes: false, embaralhar_alternativas: false,
  exibicao_resultado: "APOS_ENCERRAMENTO", permite_biblia: true, publico_modo: "CLASSES", permite_voltar: true,
  permite_revisar: true, exigir_todas: false, exibir_nota: true, exibir_respostas: false, exibir_comentarios: true, exibir_ranking: false,
  politica_nota: "MAIOR", exibir_respostas_aluno: true, exibir_explicacoes: false, exibir_referencias: true, exibir_situacao: true,
};

const RESULT_OPTIONS: Array<{ value: ResultMode; label: string; hint: string }> = [
  { value: "IMEDIATA", label: "Imediatamente após a correção", hint: "Quando possível: questões objetivas são corrigidas na hora; discursivas aguardam o professor." },
  { value: "APOS_ENCERRAMENTO", label: "Após o encerramento", hint: "Todos recebem o resultado ao mesmo tempo, quando a avaliação encerrar." },
  { value: "MANUAL", label: "Somente quando o professor liberar", hint: "Você decide o momento de divulgar." },
];

export function AssessmentFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const { scope, error } = useAssessmentScope();
  const [form, setForm] = useState<AssessmentSettings>(EMPTY);
  const [classes, setClasses] = useState<string[]>([]);
  const [alunos, setAlunos] = useState<string[]>([]);
  const [exclusoes, setExclusoes] = useState<string[]>([]);
  const [students, setStudents] = useState<Person[] | null>(null);
  const [studentQuery, setStudentQuery] = useState("");
  const [versao, setVersao] = useState<number | null>(null);
  const [loading, setLoading] = useState(!!id);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [lessons, setLessons] = useState<{ trimestre: string | null; rows: Lesson[] }>({ trimestre: null, rows: [] });
  const idempotency = useRef(newIdempotencyKey());
  const tz = scope?.fuso_horario ?? DEFAULT_TIME_ZONE;

  useEffect(() => {
    if (!id) return;
    AssessmentService.get(id)
      .then(data => {
        const a = data as Assessment;
        if (!("pode_editar" in a) || !a.pode_editar) throw new Error("Você não possui permissão para editar esta avaliação.");
        if (a.situacao !== "RASCUNHO") throw new Error("Somente rascunhos podem ser editados. Para alterar uma avaliação agendada, cancele o agendamento primeiro.");
        setForm(Object.fromEntries(Object.keys(EMPTY).map(k => [k, a[k as keyof AssessmentSettings] ?? EMPTY[k as keyof AssessmentSettings]])) as AssessmentSettings);
        setClasses(a.classes.map(c => c.id));
        setAlunos((a.alunos ?? []).map(p => p.id));
        setExclusoes((a.exclusoes ?? []).map(p => p.id));
        setVersao(a.versao);
      })
      .catch(e => setFormError(e instanceof Error ? e.message : "Não foi possível carregar."))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    if (!scope?.capacidades.gerenciar) return;
    let active = true;
    AssessmentService.students().then(items => { if (active) setStudents(items); }).catch(() => { if (active) setStudents([]); });
    return () => { active = false; };
  }, [scope]);

  useEffect(() => {
    if (!loading && hash) document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [loading, hash]);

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

  // Classes efetivas conforme o modo de público (a API recalcula e valida).
  const effectiveClasses = useMemo(() => {
    if (!scope) return [];
    if (form.publico_modo === "TODAS") return scope.classes.map(c => c.id);
    if (form.publico_modo === "ALUNOS") return [...new Set((students ?? []).filter(s => alunos.includes(s.id)).map(s => s.classe_id).filter(Boolean) as string[])];
    return classes;
  }, [scope, form.publico_modo, classes, alunos, students]);

  const lessonOptions = useMemo(
    () => (lessons.trimestre === form.trimestre_id ? lessons.rows.filter(l => effectiveClasses.includes(l.classe_id)) : []),
    [lessons, effectiveClasses, form.trimestre_id],
  );
  const inClasses = useMemo(() => (students ?? []).filter(s => s.classe_id && effectiveClasses.includes(s.classe_id)), [students, effectiveClasses]);
  const eligible = form.publico_modo === "ALUNOS" ? alunos.length : inClasses.filter(s => !exclusoes.includes(s.id)).length;
  const className = (cid: string | null) => scope?.classes.find(c => c.id === cid)?.nome ?? "";
  const filtered = (list: Person[]) => {
    const q = studentQuery.trim().toLocaleLowerCase("pt-BR");
    return q ? list.filter(s => s.nome.toLocaleLowerCase("pt-BR").includes(q)) : list;
  };

  const set = <K extends keyof AssessmentSettings>(key: K, value: AssessmentSettings[K]) => setForm(f => ({ ...f, [key]: value }));
  const toggle = (list: string[], setList: (v: string[]) => void, value: string) => setList(list.includes(value) ? list.filter(x => x !== value) : [...list, value]);

  const warnings = useMemo(() => {
    const w: string[] = [];
    if (form.permite_revisar && !form.permite_voltar) w.push("Revisar respostas antes de finalizar exige permitir retornar às questões anteriores.");
    if (form.exibir_respostas && form.exibicao_resultado === "IMEDIATA" && form.tentativas_max > 1) w.push("Exibir as respostas corretas logo após a correção permitiria usar o gabarito nas tentativas seguintes.");
    if (form.exibir_ranking && form.exibicao_resultado === "IMEDIATA") w.push("A classificação no ranking só é definitiva após o encerramento.");
    if (form.nota_minima > form.pontuacao_maxima) w.push("A nota mínima não pode superar a pontuação máxima.");
    const start = form.modo_liberacao === "AGENDADA" ? form.libera_em : null;
    if (start && form.encerra_em && form.duracao_minutos && Date.parse(form.encerra_em) - Date.parse(start) < form.duracao_minutos * 60000) w.push("O período entre liberação e encerramento é menor que a duração.");
    return w;
  }, [form]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError("");
    if (form.titulo.trim().length < 3) return setFormError("Informe um título com pelo menos 3 caracteres.");
    if (form.publico_modo === "CLASSES" && !classes.length) return setFormError("Selecione ao menos uma classe.");
    if (form.publico_modo === "ALUNOS" && !alunos.length) return setFormError("Selecione ao menos um aluno.");
    if (form.modo_liberacao === "AGENDADA" && !form.libera_em) return setFormError("Informe a data e o horário da liberação agendada.");
    const payload = {
      ...form,
      aula_id: lessonOptions.some(l => l.id === form.aula_id) ? form.aula_id : null,
      libera_em: form.modo_liberacao === "AGENDADA" ? form.libera_em : null,
      classes: form.publico_modo === "CLASSES" ? classes : effectiveClasses,
      alunos: form.publico_modo === "ALUNOS" ? alunos : [],
      exclusoes: form.publico_modo === "ALUNOS" ? [] : exclusoes.filter(x => inClasses.some(s => s.id === x)),
    };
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
  if (id && versao === null) return <div className="space-y-4"><Link to={"/avaliacoes/" + id} className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600"><ArrowLeft size={18} aria-hidden /> Voltar</Link><ErrorBlock message={formError || "Avaliação indisponível para edição."} /></div>;

  const chip = (on: boolean) => "inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition " + (on ? "bg-blue-600 text-white shadow-sm" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50");

  return (
    <form onSubmit={submit} className="mx-auto max-w-3xl space-y-4 sm:space-y-6" noValidate>
      <Link to={id ? "/avaliacoes/" + id : "/avaliacoes"} className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700">
        <ArrowLeft size={18} aria-hidden /> Voltar
      </Link>
      <PageHeader title={id ? "Configurações da avaliação" : "Nova avaliação"} icon={FilePlus2} subtitle="Salve como rascunho; a publicação é feita depois, com revisão das pendências." />

      <nav aria-label="Seções" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 text-sm">
        {[["identificacao", "Identificação"], ["publico", "Público"], ["disponibilidade", "Disponibilidade"], ["regras", "Regras"], ["divulgacao", "Divulgação"]].map(([anchor, label]) => (
          <a key={anchor} href={"#" + anchor} onClick={e => { e.preventDefault(); document.getElementById(anchor)?.scrollIntoView({ behavior: "smooth" }); }} className="h-9 shrink-0 rounded-full bg-white px-3.5 py-2 font-semibold text-slate-600 ring-1 ring-slate-200 hover:text-blue-700">{label}</a>
        ))}
      </nav>

      <div id="identificacao" className="scroll-mt-20">
        <Section icon={BookOpen} title="Identificação">
          <Field label="Título" required>
            <input className={inputClass} value={form.titulo} maxLength={200} onChange={e => set("titulo", e.target.value)} placeholder="Ex.: Avaliação da Lição 13" autoFocus={!id} />
          </Field>
          <Field label="Descrição">
            <textarea className={textareaClass + " h-24"} value={form.descricao} maxLength={5000} onChange={e => set("descricao", e.target.value)} />
          </Field>
          <Field label="Instruções para o aluno">
            <textarea className={textareaClass + " h-24"} value={form.instrucoes} maxLength={5000} onChange={e => set("instrucoes", e.target.value)} placeholder="Ex.: Leia cada questão com atenção antes de responder." />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Trimestre">
              <select className={inputClass} value={form.trimestre_id ?? ""} onChange={e => setForm(f => ({ ...f, trimestre_id: e.target.value || null, aula_id: null }))}>
                <option value="">Nenhum</option>
                {scope.trimestres.map(t => <option key={t.id} value={t.id}>{t.numero}º trimestre de {t.ano}{t.ativo ? " (atual)" : ""}</option>)}
              </select>
            </Field>
            <Field label="Aula relacionada (opcional)">
              <select className={inputClass} value={form.aula_id ?? ""} disabled={!lessonOptions.length} onChange={e => set("aula_id", e.target.value || null)}>
                <option value="">{form.trimestre_id ? (lessonOptions.length ? "Nenhuma" : "Sem aulas para as classes") : "Escolha um trimestre"}</option>
                {lessonOptions.map(l => <option key={l.id} value={l.id}>Aula {l.numero} — {l.titulo}</option>)}
              </select>
            </Field>
          </div>
        </Section>
      </div>

      <div id="publico" className="scroll-mt-20">
        <Section icon={Users} title="Público" aside={<span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-bold text-blue-700" aria-live="polite">{students === null ? "…" : eligible} {eligible === 1 ? "aluno elegível" : "alunos elegíveis"}</span>}>
          <Segmented<AudienceMode> label="Quem fará a avaliação" value={form.publico_modo} onChange={v => set("publico_modo", v)} options={[
            { value: "TODAS", label: "Todas as classes" }, { value: "CLASSES", label: "Classes" }, { value: "ALUNOS", label: "Alunos" },
          ]} />
          {scope.classes.length === 0 && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Nenhuma classe sob sua responsabilidade foi encontrada.</p>}
          {form.publico_modo === "TODAS" && (
            <p className="text-sm text-slate-600">Todas as classes que você está autorizado a gerenciar: <span className="font-semibold text-slate-800">{scope.classes.map(c => c.nome).join(", ") || "—"}</span>.</p>
          )}
          {form.publico_modo === "CLASSES" && (
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-slate-700">Classes <span className="text-red-600">*</span></legend>
              <div className="flex flex-wrap gap-2">
                {scope.classes.map(c => {
                  const on = classes.includes(c.id);
                  return <button type="button" key={c.id} aria-pressed={on} onClick={() => toggle(classes, setClasses, c.id)} className={chip(on)}>{on && <Check size={16} aria-hidden />} {c.nome}</button>;
                })}
              </div>
            </fieldset>
          )}
          {(form.publico_modo === "ALUNOS" || inClasses.length > 0) && (
            <div className="rounded-xl border border-slate-200">
              <div className="flex items-center gap-2 border-b border-slate-100 px-3 py-2">
                {form.publico_modo === "ALUNOS" ? <Users size={16} className="text-blue-600" aria-hidden /> : <UserMinus size={16} className="text-slate-500" aria-hidden />}
                <p className="flex-1 text-sm font-semibold text-slate-800">{form.publico_modo === "ALUNOS" ? "Selecione os alunos" : "Excluir participantes (opcional)"}</p>
                <span className="text-xs text-slate-500">{form.publico_modo === "ALUNOS" ? alunos.length + " selecionado(s)" : exclusoes.filter(x => inClasses.some(s => s.id === x)).length + " excluído(s)"}</span>
              </div>
              <div className="relative border-b border-slate-100 p-2">
                <Search size={16} className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
                <input className={inputClass + " h-10 pl-9"} value={studentQuery} onChange={e => setStudentQuery(e.target.value)} placeholder="Buscar aluno" aria-label="Buscar aluno" />
              </div>
              <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto">
                {students === null && <li className="p-3 text-sm text-slate-500">Carregando alunos...</li>}
                {students !== null && filtered(form.publico_modo === "ALUNOS" ? students : inClasses).length === 0 && <li className="p-3 text-sm text-slate-500">Nenhum aluno ativo encontrado.</li>}
                {filtered(form.publico_modo === "ALUNOS" ? (students ?? []) : inClasses).map(s => {
                  const selected = form.publico_modo === "ALUNOS" ? alunos.includes(s.id) : exclusoes.includes(s.id);
                  return (
                    <li key={s.id}>
                      <label className="flex min-h-[48px] cursor-pointer items-center gap-3 px-3 py-2">
                        <input type="checkbox" className="h-5 w-5 rounded border-slate-300 accent-blue-600" checked={selected}
                          onChange={() => (form.publico_modo === "ALUNOS" ? toggle(alunos, setAlunos, s.id) : toggle(exclusoes, setExclusoes, s.id))} />
                        <span className={"flex-1 text-sm " + (form.publico_modo !== "ALUNOS" && selected ? "text-slate-400 line-through" : "text-slate-800")}>{s.nome}</span>
                        <span className="text-xs text-slate-500">{s.classe_nome ?? className(s.classe_id)}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {scope.congregacoes.length > 0 && (
            <Field label="Congregação">
              <select className={inputClass} value={form.congregacao_id ?? ""} onChange={e => set("congregacao_id", e.target.value || null)}>
                <option value="">Todas / não se aplica</option>
                {scope.congregacoes.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </select>
            </Field>
          )}
        </Section>
      </div>

      <div id="disponibilidade" className="scroll-mt-20">
        <Section icon={CalendarClock} title="Disponibilidade">
          <Segmented label="Liberação" value={form.modo_liberacao} onChange={v => set("modo_liberacao", v)} options={[
            { value: "MANUAL", label: "Liberar ao publicar" }, { value: "AGENDADA", label: "Agendar liberação" },
          ]} />
          <div className="grid gap-4 sm:grid-cols-2">
            {form.modo_liberacao === "AGENDADA" && (
              <Field label="Liberar em" required>
                <input type="datetime-local" className={inputClass} value={utcToZonedInput(form.libera_em, tz)} onChange={e => set("libera_em", zonedInputToUtc(e.target.value, tz))} />
              </Field>
            )}
            <Field label="Encerrar em (opcional)" hint="Em branco: você encerra manualmente.">
              <input type="datetime-local" className={inputClass} value={utcToZonedInput(form.encerra_em, tz)} onChange={e => set("encerra_em", zonedInputToUtc(e.target.value, tz))} />
            </Field>
          </div>
          <p className="text-xs text-slate-500">Horários no fuso da igreja: {zoneLabel(tz)}. A liberação e o encerramento são decididos pelo horário do servidor, não pelo relógio do celular. O agendamento pode ser cancelado a qualquer momento antes da liberação.</p>
        </Section>
      </div>

      <div id="regras" className="scroll-mt-20">
        <Section icon={Settings2} title="Regras">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <Field label="Duração (min)">
              <input type="number" inputMode="numeric" min={1} max={600} className={inputClass} value={form.duracao_minutos ?? ""} onChange={e => set("duracao_minutos", e.target.value ? Math.trunc(Number(e.target.value)) : null)} placeholder="Sem limite" />
            </Field>
            <Field label="Tentativas">
              <input type="number" inputMode="numeric" min={1} max={10} className={inputClass} value={form.tentativas_max} onChange={e => set("tentativas_max", Math.trunc(Number(e.target.value)))} />
            </Field>
            <Field label="Pontuação máx.">
              <input type="number" inputMode="decimal" min={0.01} max={1000} step="0.01" className={inputClass} value={form.pontuacao_maxima} onChange={e => set("pontuacao_maxima", Number(e.target.value))} />
            </Field>
            <Field label="Nota mínima">
              <input type="number" inputMode="decimal" min={0} step="0.01" className={inputClass} value={form.nota_minima} onChange={e => set("nota_minima", Number(e.target.value))} />
            </Field>
          </div>
          {form.tentativas_max > 1 && (
            <Field label="Nota considerada entre as tentativas" hint="Todas as tentativas ficam guardadas no histórico do aluno.">
              <select className={inputClass} value={form.politica_nota} onChange={e => set("politica_nota", e.target.value as AssessmentSettings["politica_nota"])}>
                <option value="MAIOR">Maior nota</option>
                <option value="ULTIMA">Última tentativa</option>
                <option value="MEDIA">Média das tentativas</option>
              </select>
            </Field>
          )}
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            <Toggle label="Permitir consulta bíblica" hint="Controla o leitor bíblico do EBD Manager; não impede consultas externas no aparelho." checked={form.permite_biblia} onChange={v => set("permite_biblia", v)} />
            <Toggle label="Embaralhar questões" checked={form.embaralhar_questoes} onChange={v => set("embaralhar_questoes", v)} />
            <Toggle label="Embaralhar alternativas" checked={form.embaralhar_alternativas} onChange={v => set("embaralhar_alternativas", v)} />
            <Toggle label="Permitir retornar às questões anteriores" checked={form.permite_voltar} onChange={v => set("permite_voltar", v)} />
            <Toggle label="Permitir revisar respostas antes de finalizar" checked={form.permite_revisar} onChange={v => set("permite_revisar", v)} />
            <Toggle label="Exigir resposta em todas as questões" hint="Opcional: o aluno só finaliza depois de responder tudo." checked={form.exigir_todas} onChange={v => set("exigir_todas", v)} />
          </div>
        </Section>
      </div>

      <div id="divulgacao" className="scroll-mt-20">
        <Section icon={Eye} title="Divulgação dos resultados">
          <fieldset className="space-y-2">
            <legend className="sr-only">Quando divulgar</legend>
            {RESULT_OPTIONS.map(o => (
              <label key={o.value} className={"flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition " + (form.exibicao_resultado === o.value ? "border-blue-300 bg-blue-50/60" : "border-slate-200 hover:bg-slate-50")}>
                <input type="radio" name="exibicao" className="mt-1 h-4 w-4 accent-blue-600" checked={form.exibicao_resultado === o.value} onChange={() => set("exibicao_resultado", o.value)} />
                <span><span className="block text-sm font-semibold text-slate-800">{o.label}</span><span className="block text-xs text-slate-500">{o.hint}</span></span>
              </label>
            ))}
          </fieldset>
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            <Toggle label="Exibir nota" checked={form.exibir_nota} onChange={v => set("exibir_nota", v)} />
            <Toggle label="Exibir situação de aprovação" checked={form.exibir_situacao} onChange={v => set("exibir_situacao", v)} />
            <Toggle label="Exibir as respostas do aluno" checked={form.exibir_respostas_aluno} onChange={v => set("exibir_respostas_aluno", v)} />
            <Toggle label="Exibir respostas corretas" hint="O gabarito só aparece depois do encerramento da avaliação." checked={form.exibir_respostas} onChange={v => set("exibir_respostas", v)} />
            <Toggle label="Exibir comentários da correção" checked={form.exibir_comentarios} onChange={v => set("exibir_comentarios", v)} />
            <Toggle label="Exibir explicações das questões" hint="Também só depois do encerramento." checked={form.exibir_explicacoes} onChange={v => set("exibir_explicacoes", v)} />
            <Toggle label="Exibir referências bíblicas" checked={form.exibir_referencias} onChange={v => set("exibir_referencias", v)} />
            <Toggle label="Exibir classificação no ranking" checked={form.exibir_ranking} onChange={v => set("exibir_ranking", v)} />
          </div>
          <p className="text-xs text-slate-500">Depois da publicação, o modo de divulgação e estas opções podem ser ajustados em Resultados e divulgação. O ranking chega em uma próxima etapa.</p>
        </Section>
      </div>

      {warnings.length > 0 && (
        <div role="status" className="space-y-1.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="flex items-center gap-2 font-semibold"><AlertTriangle size={16} aria-hidden /> Configurações que impedirão a publicação</p>
          <ul className="list-disc space-y-1 pl-6">{warnings.map(w => <li key={w}>{w}</li>)}</ul>
        </div>
      )}

      {formError && <ErrorBlock message={formError} />}

      <div className="sticky bottom-0 z-20 -mx-3 border-t border-slate-200 bg-white/95 px-3 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
        <div className="mx-auto flex max-w-3xl gap-3 sm:justify-end">
          <Link to={id ? "/avaliacoes/" + id : "/avaliacoes"} className="hidden h-12 items-center gap-2 rounded-xl px-5 text-sm font-semibold text-slate-600 hover:bg-slate-100 sm:inline-flex"><X size={16} aria-hidden /> Cancelar</Link>
          <button type="submit" disabled={saving} className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:opacity-60 sm:flex-none">
            {saving ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden /> : <Save size={18} aria-hidden />}
            {id ? "Salvar alterações" : "Salvar rascunho"}
          </button>
        </div>
      </div>
    </form>
  );
}
