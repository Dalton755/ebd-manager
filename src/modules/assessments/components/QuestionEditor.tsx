import { useRef, useState } from "react";
import { BookOpen, Check, CheckCircle2, Info, ListChecks, Plus, Sparkles, Trash2, X } from "lucide-react";
import type { Alternative, Difficulty, QuestionInput, QuestionType, Trimester } from "../types";
import { BLANK_TOKEN, DIFFICULTY_LABEL, QUESTION_TYPES, TYPE_HINT, TYPE_LABEL, alternativesFor, bibleReferences, countBlanks, letter } from "../questionFormat";
import { inputClass, textareaClass } from "../ui";
import { Field, Section, Segmented, Toggle } from "./form";
import { BibleReferenceChips } from "./BibleReference";

type Props = {
  value: QuestionInput;
  onChange: (next: QuestionInput) => void;
  pointsLocked?: boolean;
  categories?: string[];
  trimesters?: Trimester[];
};

const MAX_ALTERNATIVES = 10;

// Formulário de uma questão. Usado no editor da avaliação e no banco de questões.
export function QuestionEditor({ value, onChange, pointsLocked, categories = [], trimesters }: Props) {
  const set = <K extends keyof QuestionInput>(key: K, v: QuestionInput[K]) => onChange({ ...value, [key]: v });
  const statement = useRef<HTMLTextAreaElement>(null);

  function changeType(tipo: QuestionType) {
    if (tipo === value.tipo) return;
    const keepAlternatives = (tipo === "MULTIPLA_UMA" || tipo === "MULTIPLA_VARIAS") && (value.tipo === "MULTIPLA_UMA" || value.tipo === "MULTIPLA_VARIAS");
    let alternativas = keepAlternatives ? value.alternativas : alternativesFor(tipo);
    if (tipo === "MULTIPLA_UMA" && keepAlternatives) {
      const first = alternativas.findIndex(a => a.correta);
      alternativas = alternativas.map((a, i) => ({ ...a, correta: i === first }));
    }
    onChange({
      ...value,
      tipo,
      alternativas,
      lacunas: tipo === "LACUNAS" ? value.lacunas ?? { respostas: [], diferenciar_maiusculas: false, diferenciar_acentos: false } : null,
      correcao_modo: tipo === "MULTIPLA_VARIAS" ? value.correcao_modo : "INTEGRAL",
    });
  }

  function insertBlank() {
    const el = statement.current;
    const start = el?.selectionStart ?? value.enunciado.length, end = el?.selectionEnd ?? start;
    const before = value.enunciado.slice(0, start), after = value.enunciado.slice(end);
    const lead = before && !/\s$/.test(before) ? " " : "";
    const trail = after && !/^\s/.test(after) ? " " : "";
    set("enunciado", before + lead + BLANK_TOKEN + trail + after);
    const pos = (before + lead + BLANK_TOKEN).length;
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(pos, pos); });
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      <Section icon={ListChecks} title="Tipo de questão">
        <div role="radiogroup" aria-label="Tipo de questão" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {QUESTION_TYPES.map(t => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={value.tipo === t}
              onClick={() => changeType(t)}
              className={"min-h-[72px] rounded-2xl border p-3 text-left transition " + (value.tipo === t ? "border-blue-500 bg-blue-50 ring-2 ring-blue-200" : "border-slate-200 bg-white hover:border-blue-200")}
            >
              <span className={"block text-sm font-bold " + (value.tipo === t ? "text-blue-800" : "text-slate-800")}>{TYPE_LABEL[t]}</span>
              <span className="mt-0.5 block text-xs leading-4 text-slate-500">{TYPE_HINT[t]}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section icon={Sparkles} title={value.tipo === "LACUNAS" ? "Texto com lacunas" : "Enunciado"}>
        <Field
          label={value.tipo === "LACUNAS" ? "Texto" : "Pergunta"}
          required
          hint={value.tipo === "LACUNAS" ? "Use três sublinhados (___) onde o aluno deve completar. " + countBlanks(value.enunciado) + " lacuna(s) no texto." : undefined}
        >
          <textarea ref={statement} rows={4} maxLength={10000} className={textareaClass} value={value.enunciado} onChange={e => set("enunciado", e.target.value)} placeholder={value.tipo === "LACUNAS" ? "Ex.: Jesus nasceu em ___, cidade de Davi." : "Digite a pergunta"} />
        </Field>
        {value.tipo === "LACUNAS" && (
          <button type="button" onClick={insertBlank} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-violet-50 px-3 text-sm font-semibold text-violet-700 ring-1 ring-violet-200 hover:bg-violet-100">
            <Plus size={16} aria-hidden /> Inserir lacuna
          </button>
        )}
      </Section>

      {(value.tipo === "MULTIPLA_UMA" || value.tipo === "MULTIPLA_VARIAS") && (
        <ChoiceEditor value={value} onChange={onChange} />
      )}
      {value.tipo === "VERDADEIRO_FALSO" && (
        <Section icon={CheckCircle2} title="Resposta correta">
          <div className="grid grid-cols-2 gap-3">
            {value.alternativas.map((a, i) => (
              <button
                key={a.texto}
                type="button"
                aria-pressed={a.correta}
                onClick={() => set("alternativas", value.alternativas.map((x, j) => ({ ...x, correta: i === j })))}
                className={"flex min-h-[64px] items-center justify-center gap-2 rounded-2xl border-2 text-base font-bold transition " + (a.correta ? "border-emerald-500 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300")}
              >
                {a.correta && <Check size={20} aria-hidden />} {a.texto}
              </button>
            ))}
          </div>
        </Section>
      )}
      {value.tipo === "DISCURSIVA" && (
        <Section icon={CheckCircle2} title="Correção">
          <Field label="Resposta esperada" hint="Visível somente para professores e gestores.">
            <textarea rows={3} maxLength={10000} className={textareaClass} value={value.resposta_esperada ?? ""} onChange={e => set("resposta_esperada", e.target.value || null)} />
          </Field>
          <Field label="Critérios de correção" hint="A correção manual pelo professor será liberada na etapa de correção.">
            <textarea rows={3} maxLength={5000} className={textareaClass} value={value.criterios_correcao ?? ""} onChange={e => set("criterios_correcao", e.target.value || null)} placeholder="Ex.: 2 pontos por citar o versículo; 3 pontos pela explicação." />
          </Field>
        </Section>
      )}
      {value.tipo === "LACUNAS" && <BlankEditor value={value} onChange={onChange} />}

      <Section icon={Info} title="Pontuação e informações complementares">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Pontuação" hint={pointsLocked ? "Calculada automaticamente pela distribuição de pontos da avaliação." : undefined}>
            <input type="number" inputMode="decimal" min={0} max={1000} step="0.01" disabled={pointsLocked} className={inputClass} value={Number.isFinite(value.pontuacao) ? value.pontuacao : ""} onChange={e => set("pontuacao", e.target.value === "" ? 0 : Number(e.target.value))} />
          </Field>
          <Field label="Categoria">
            <input list="categorias-questoes" maxLength={80} className={inputClass} value={value.categoria ?? ""} onChange={e => set("categoria", e.target.value || null)} placeholder="Ex.: Evangelhos" />
            <datalist id="categorias-questoes">{categories.map(c => <option key={c} value={c} />)}</datalist>
          </Field>
        </div>
        <Field label="Referências bíblicas" hint={<ReferenceHint text={value.referencia_biblica} />}>
          <input maxLength={200} className={inputClass} value={value.referencia_biblica ?? ""} onChange={e => set("referencia_biblica", e.target.value || null)} placeholder="Ex.: Lucas 2:4-7; Mq 5:2" />
        </Field>
        <Field label="Explicação da resposta correta" hint="Mostrada ao aluno junto com o resultado, conforme as regras da avaliação.">
          <textarea rows={3} maxLength={10000} className={textareaClass} value={value.explicacao ?? ""} onChange={e => set("explicacao", e.target.value || null)} />
        </Field>
        <div>
          <span className="mb-1.5 block text-sm font-semibold text-slate-700">Nível de dificuldade</span>
          <Segmented<Difficulty> label="Nível de dificuldade" value={value.dificuldade} onChange={v => set("dificuldade", value.dificuldade === v ? null : v)} options={(Object.keys(DIFFICULTY_LABEL) as Difficulty[]).map(d => ({ value: d, label: DIFFICULTY_LABEL[d] }))} />
        </div>
        {trimesters && (
          <Field label="Trimestre">
            <select className={inputClass} value={value.trimestre_id ?? ""} onChange={e => set("trimestre_id", e.target.value || null)}>
              <option value="">Sem trimestre</option>
              {trimesters.map(t => <option key={t.id} value={t.id}>{t.numero}º trimestre de {t.ano}{t.tema ? " · " + t.tema : ""}</option>)}
            </select>
          </Field>
        )}
        <div className="rounded-xl border border-slate-200">
          <Toggle label="Questão obrigatória" hint="O aluno precisa responder antes de enviar." checked={value.obrigatoria} onChange={v => set("obrigatoria", v)} />
        </div>
      </Section>
    </div>
  );
}

function ReferenceHint({ text }: { text: string | null }) {
  if (!text) return <>Separe várias referências com ponto e vírgula. Elas abrem o leitor bíblico do EBD Manager.</>;
  const refs = bibleReferences(text);
  return (
    <span className="mt-1 flex flex-col gap-1.5">
      {refs.length ? <BibleReferenceChips text={text} compact /> : <span className="flex items-center gap-1 text-amber-700"><BookOpen size={12} aria-hidden /> Referência não reconhecida pelo leitor bíblico. Use, por exemplo, “João 3:16”.</span>}
    </span>
  );
}

function ChoiceEditor({ value, onChange }: { value: QuestionInput; onChange: (next: QuestionInput) => void }) {
  const single = value.tipo === "MULTIPLA_UMA";
  const alts = value.alternativas;
  const setAlts = (next: Alternative[]) => onChange({ ...value, alternativas: next });
  const toggle = (i: number) => setAlts(alts.map((a, j) => single ? { ...a, correta: i === j ? !a.correta : false } : i === j ? { ...a, correta: !a.correta } : a));
  return (
    <Section icon={CheckCircle2} title="Alternativas" aside={<span className="text-xs font-medium text-slate-500">{single ? "Toque no círculo da correta" : "Marque todas as corretas"}</span>}>
      <ol className="space-y-2.5">
        {alts.map((a, i) => (
          <li key={i} className={"flex items-center gap-2 rounded-2xl border p-2 transition " + (a.correta ? "border-emerald-400 bg-emerald-50/70" : "border-slate-200 bg-white")}>
            <button
              type="button"
              role={single ? "radio" : "checkbox"}
              aria-checked={a.correta}
              aria-label={"Marcar alternativa " + letter(i) + " como correta"}
              onClick={() => toggle(i)}
              className={"flex h-10 w-10 shrink-0 items-center justify-center text-sm font-bold transition " + (single ? "rounded-full " : "rounded-xl ") + (a.correta ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200")}
            >
              {a.correta ? <Check size={18} aria-hidden /> : letter(i)}
            </button>
            <input aria-label={"Texto da alternativa " + letter(i)} maxLength={2000} className="h-11 min-w-0 flex-1 rounded-xl border border-transparent bg-transparent px-2 text-base text-slate-900 outline-none focus:border-blue-400 focus:bg-white sm:text-sm" value={a.texto} onChange={e => setAlts(alts.map((x, j) => (i === j ? { ...x, texto: e.target.value } : x)))} placeholder={"Alternativa " + letter(i)} />
            <button type="button" aria-label={"Remover alternativa " + letter(i)} onClick={() => setAlts(alts.filter((_, j) => j !== i))} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-600">
              <Trash2 size={18} aria-hidden />
            </button>
          </li>
        ))}
      </ol>
      {alts.length < MAX_ALTERNATIVES && (
        <button type="button" onClick={() => setAlts([...alts, { texto: "", correta: false }])} className="inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 text-sm font-semibold text-slate-600 hover:border-blue-300 hover:text-blue-700">
          <Plus size={16} aria-hidden /> Adicionar alternativa
        </button>
      )}
      {!single && (
        <div>
          <span className="mb-1.5 block text-sm font-semibold text-slate-700">Correção</span>
          <Segmented label="Forma de correção" value={value.correcao_modo} onChange={v => onChange({ ...value, correcao_modo: v })} options={[{ value: "INTEGRAL", label: "Integral" }, { value: "PROPORCIONAL", label: "Proporcional" }]} />
          <p className="mt-1.5 text-xs text-slate-500">{value.correcao_modo === "INTEGRAL" ? "O aluno só pontua se marcar exatamente todas as corretas." : "O aluno pontua proporcionalmente aos acertos; marcações erradas descontam."}</p>
        </div>
      )}
    </Section>
  );
}

function BlankEditor({ value, onChange }: { value: QuestionInput; onChange: (next: QuestionInput) => void }) {
  const config = value.lacunas ?? { respostas: [], diferenciar_maiusculas: false, diferenciar_acentos: false };
  const blanks = countBlanks(value.enunciado);
  const groups = Array.from({ length: Math.max(blanks, config.respostas.length) }, (_, i) => config.respostas[i] ?? []);
  const setConfig = (next: typeof config) => onChange({ ...value, lacunas: next });
  const setGroup = (i: number, list: string[]) => setConfig({ ...config, respostas: groups.map((g, j) => (i === j ? list : g)) });
  return (
    <Section icon={CheckCircle2} title="Respostas aceitas">
      {!blanks && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Insira pelo menos uma lacuna (___) no texto para cadastrar as respostas.</p>}
      <ol className="space-y-3">
        {groups.map((list, i) => (
          <li key={i} className={"rounded-2xl border p-3 " + (i >= blanks ? "border-amber-300 bg-amber-50/60" : "border-slate-200")}>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-bold text-slate-800">Lacuna {i + 1}</span>
              {i >= blanks && <button type="button" onClick={() => setConfig({ ...config, respostas: groups.filter((_, j) => j !== i) })} className="text-xs font-semibold text-amber-800 underline">Remover (sem lacuna no texto)</button>}
            </div>
            <AnswerChips list={list} onChange={l => setGroup(i, l)} />
          </li>
        ))}
      </ol>
      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        <Toggle label="Diferenciar maiúsculas e minúsculas" hint="Desligado: “Belém” e “belém” são aceitas igualmente." checked={config.diferenciar_maiusculas} onChange={v => setConfig({ ...config, diferenciar_maiusculas: v })} />
        <Toggle label="Diferenciar acentuação" hint="Desligado: “Belém” e “Belem” são aceitas igualmente." checked={config.diferenciar_acentos} onChange={v => setConfig({ ...config, diferenciar_acentos: v })} />
      </div>
    </Section>
  );
}

function AnswerChips({ list, onChange }: { list: string[]; onChange: (list: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const v = draft.trim();
    if (v && !list.includes(v) && list.length < 20) onChange([...list, v]);
    setDraft("");
  };
  return (
    <div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {list.map((v, i) => (
          <span key={v} className={"inline-flex items-center gap-1 rounded-full py-1 pl-3 pr-1 text-sm font-semibold ring-1 ring-inset " + (i === 0 ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-slate-50 text-slate-700 ring-slate-200")}>
            {v}
            <button type="button" aria-label={"Remover " + v} onClick={() => onChange(list.filter(x => x !== v))} className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-black/5"><X size={13} aria-hidden /></button>
          </span>
        ))}
        {!list.length && <span className="text-xs text-slate-500">Nenhuma resposta cadastrada.</span>}
      </div>
      <div className="flex gap-2">
        <input value={draft} maxLength={200} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); add(); } }} className={inputClass + " h-11"} placeholder={list.length ? "Adicionar variação válida" : "Resposta correta"} aria-label="Nova resposta aceita" />
        <button type="button" onClick={add} className="inline-flex h-11 shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800"><Plus size={16} aria-hidden /> Adicionar</button>
      </div>
    </div>
  );
}
