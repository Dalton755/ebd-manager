// Reconhecimento de questões em texto extraído de PDF, DOCX, Google Docs ou colado (Missão 03).
// Regras: nunca inventar alternativas, respostas ou gabaritos; o que for incerto vira aviso de revisão.
// Módulo puro (sem DOM), usado no navegador e nos testes com node --test.
import type { QuestionInput, QuestionType } from "../types.ts";

export type ParsedQuestion = QuestionInput & {
  uid: string;
  numero: number | null;
  linhas: string[];
  avisos: string[];
  pontuacao_informada: boolean;
};

export type AnswerKey = Record<number, string>;

export type ParseResult = {
  titulo: string | null;
  instrucoes: string;
  questoes: ParsedQuestion[];
  gabarito: AnswerKey | null;
  avisos: string[];
};

export type ReferenceFinder = (text: string) => Array<{ original: string }>;

const LABEL_Q = /^(?:quest[ãa]o|pergunta|exerc[íi]cio)\s*(?:n[º°o.]\s*)?(\d{1,3})\s*(?:[-–—.:)]\s*)?(.*)$/i;
const NUM_Q = /^(\d{1,3})\s*([.)]|[-–—])(?!\d)\s*(.+)$/;
const ALT_LETTER = /^(?:\(\s*([A-Ja-j])\s*\)|([A-Ja-j])\s*([).]|[-–—]))\s+(.+)$/;
const ALT_NUM = /^(?:\(\s*(\d{1,2})\s*\)|(\d{1,2})\s*([).]|[-–—]))\s*(.+)$/;
const VF_LINE = /^\(\s*([xX✓✔]?)\s*\)\s*(?:v|verdadeiro|c|certo)\s*\(\s*([xX✓✔]?)\s*\)\s*(?:f|falso|e|errado)\s*$/i;
const ALT_BOX = /^\(\s*([xX✓✔]?)\s*\)\s*(.+)$/;
const META = [
  ["esperada", /^resposta\s+esperada\s*[:\-–—=]\s*(.+)$/i],
  ["criterios", /^crit[ée]rios?(?:\s+de\s+corre[çc][ãa]o)?\s*[:\-–—]\s*(.+)$/i],
  ["resposta", /^(?:resposta(?:\s+correta)?|gabarito|alternativa\s+correta|correta)\s*[:\-–—=]\s*(.+)$/i],
  ["referencia", /^(?:refer[êe]ncias?(?:\s+b[íi]blicas?)?|ref\.?|base\s+b[íi]blica|texto\s+b[íi]blico|leitura\s+b[íi]blica)\s*[:\-–—]\s*(.+)$/i],
  ["explicacao", /^(?:explica[çc][ãa]o|coment[áa]rio|justificativa)\s*[:\-–—]\s*(.+)$/i],
  ["pontos", /^(?:pontua[çc][ãa]o|valor|pontos?)\s*[:\-–—]\s*(\d+(?:[.,]\d+)?)\s*(?:pontos?|pts?)?\s*$/i],
] as const;
type MetaKey = (typeof META)[number][0];
const KEY_HEADER = /^(?:gabarito|respostas|folha\s+de\s+respostas|chave\s+de\s+respostas|respostas\s+corretas)(?:\s+oficial)?\s*:?\s*$/i;
const INLINE_POINTS = /\s*[([]\s*(\d+(?:[.,]\d+)?)\s*(?:pontos?|pts?\.?)\s*[)\]]\s*$/i;
const CORRECT_MARK = /\s*(?:\((?:correta|certa|x)\)|\*+|✓|✔)\s*$/i;
const BLANKS = /_{3,}|\.{4,}|…{2,}|\(\s{3,}\)/g;
const TRUE_WORDS = ["verdadeiro", "verdadeira", "v", "certo", "certa", "c"];
const FALSE_WORDS = ["falso", "falsa", "f", "errado", "errada", "e"];
const OPEN_WORDS = ["discursiva", "aberta", "pessoal", "livre", "resposta pessoal"];

let uidCounter = 0;
const uid = () => "q" + Date.now().toString(36) + (uidCounter++).toString(36);
const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const letterIndex = (l: string) => l.toUpperCase().charCodeAt(0) - 65;

export function normalizeText(raw: string): string[] {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/[\u00a0\t]/g, " ")
    .split("\n")
    .map(l => l.replace(/\s{2,}/g, " ").trim())
    .filter((l, i, all) => l || (i > 0 && all[i - 1]));
}

function metaOf(line: string): { key: MetaKey; value: string } | null {
  for (const [key, re] of META) {
    const m = line.match(re);
    if (m) return { key, value: m[1].trim() };
  }
  return null;
}

// Uma ou várias entradas de gabarito por linha: "1 — B", "2) Verdadeiro", "1-B, 2-C; 3-A", "4. A e C".
const KEY_ENTRY = /(\d{1,3})\s*[.):=\-–—]?\s*([A-Ja-j](?:\s*(?:,|\/|&|\be\b)\s*[A-Ja-j])*(?![\p{L}])|[^,;\d](?:[^,;]|[,;](?!\s*\d{1,3}\s*[.):=\-–—]?\s*[\p{L}]))*?)(?=\s*[,;]?\s*\d{1,3}\s*[.):=\-–—]?\s*[\p{L}]|\s*[,;]?\s*$)/giu;
export function parseAnswerKeyLines(lines: string[]): AnswerKey {
  const key: AnswerKey = {};
  for (const line of lines) {
    if (!line || KEY_HEADER.test(line)) continue;
    for (const m of line.matchAll(KEY_ENTRY)) {
      const n = Number(m[1]), value = m[2].trim().replace(/[.;,]+$/, "");
      if (n > 0 && value && key[n] === undefined) key[n] = value;
    }
  }
  return key;
}
export const parseAnswerKey = (text: string) => parseAnswerKeyLines(normalizeText(text));

type Block = { numero: number | null; lines: string[] };

function splitBlocks(lines: string[]): { preamble: string[]; blocks: Block[]; keyLines: string[]; warnings: string[] } {
  const labelStyle = lines.some(l => LABEL_Q.test(l));
  const preamble: string[] = [], blocks: Block[] = [], keyLines: string[] = [], warnings: string[] = [];
  let current: Block | null = null, inKey = false, qDelim: string | null = null;
  for (const line of lines) {
    if (inKey) { keyLines.push(line); continue; }
    if (KEY_HEADER.test(line)) { inKey = true; current = null; continue; }
    const meta = metaOf(line);
    if (meta?.key === "resposta" && Object.keys(parseAnswerKeyLines([meta.value])).length >= 2) { keyLines.push(meta.value); continue; }
    const label = line.match(LABEL_Q);
    const num = !labelStyle ? line.match(NUM_Q) : null;
    let startsQuestion = false, numero: number | null = null, rest = "";
    if (label && (label[2] || !current || current.lines.length)) { startsQuestion = true; numero = Number(label[1]); rest = label[2]; }
    else if (num) {
      const n = Number(num[1]), delim = num[2].replace(/[–—]/, "-");
      const last = blocks.at(-1)?.numero ?? 0;
      const looksAlternative = current && qDelim !== null && delim !== qDelim && !current.lines.some(l => ALT_LETTER.test(l));
      if (!looksAlternative && (!current || n === last + 1 || n > last)) {
        startsQuestion = true; numero = n; rest = num[3]; qDelim ??= delim;
      }
    }
    if (startsQuestion) {
      current = { numero, lines: rest ? [rest] : [] };
      blocks.push(current);
      continue;
    }
    if (current) current.lines.push(line);
    else if (line) preamble.push(line);
  }
  const numbers = blocks.map(b => b.numero).filter((n): n is number => n !== null);
  const dup = numbers.filter((n, i) => numbers.indexOf(n) !== i);
  if (dup.length) warnings.push("Numeração repetida: " + [...new Set(dup)].join(", ") + ". Confira se as questões foram separadas corretamente.");
  for (let i = 1; i < numbers.length; i++) if (numbers[i] !== numbers[i - 1] + 1 && !dup.includes(numbers[i])) { warnings.push("Numeração fora de sequência entre as questões " + numbers[i - 1] + " e " + numbers[i] + "."); break; }
  return { preamble, blocks, keyLines, warnings };
}

type Raw = { statement: string[]; alts: Array<{ texto: string; marcada: boolean }>; meta: Partial<Record<MetaKey, string[]>>; avisos: string[] };

function readBlock(block: Block): Raw {
  const raw: Raw = { statement: [], alts: [], meta: {}, avisos: [] };
  let last: "statement" | "alt" | MetaKey = "statement";
  for (const line of block.lines) {
    if (!line) continue;
    const meta = metaOf(line);
    if (meta) { (raw.meta[meta.key] ??= []).push(meta.value); last = meta.key; continue; }
    const vfLine = line.match(VF_LINE);
    if (vfLine && raw.statement.length && !raw.alts.length) {
      raw.alts.push({ texto: "Verdadeiro", marcada: !!vfLine[1] }, { texto: "Falso", marcada: !!vfLine[2] });
      last = "alt"; continue;
    }
    const letter = line.match(ALT_LETTER);
    const box = !letter ? line.match(ALT_BOX) : null;
    const numAlt = !letter && !box && raw.statement.length ? line.match(ALT_NUM) : null;
    const hasStatement = raw.statement.length > 0;
    if (letter && hasStatement) {
      const expected = raw.alts.length;
      if (letterIndex(letter[1] ?? letter[2]) !== expected) raw.avisos.push("Alternativas fora da ordem esperada (" + (letter[1] ?? letter[2]).toUpperCase() + ").");
      pushAlt(raw, letter[4]); last = "alt"; continue;
    }
    if (box && hasStatement) { pushAlt(raw, box[2], !!box[1]); last = "alt"; continue; }
    if (numAlt && hasStatement && (raw.alts.length || /[?:]$/.test(raw.statement.at(-1) ?? ""))) { pushAlt(raw, numAlt[4]); last = "alt"; continue; }
    if (last === "statement") raw.statement.push(line);
    else if (last === "alt") raw.alts[raw.alts.length - 1].texto += " " + line;
    else (raw.meta[last] ??= []).push(line);
  }
  return raw;
}

function pushAlt(raw: Raw, text: string, boxMarked = false) {
  let texto = text.trim(), marcada = boxMarked;
  if (/^\(\s*[xX]\s*\)\s*/.test(texto)) { marcada = true; texto = texto.replace(/^\(\s*[xX]\s*\)\s*/, ""); }
  if (CORRECT_MARK.test(texto)) { marcada = true; texto = texto.replace(CORRECT_MARK, "").trim(); }
  raw.alts.push({ texto, marcada });
}

const isTrue = (v: string) => TRUE_WORDS.includes(fold(v));
const isFalse = (v: string) => FALSE_WORDS.includes(fold(v));
const lettersOf = (v: string) => {
  const m = v.trim().match(/^\(?([A-Ja-j])\)?(?:\s*(?:,|\/|&|\be\b)\s*\(?([A-Ja-j])\)?)*\.?$/);
  if (!m) return null;
  if (/^\(?[A-Ja-j]\)?\.?$/.test(v.trim())) return [m[1].toUpperCase()];
  return v.trim().replace(/\.$/, "").split(/\s*(?:,|\/|&|\be\b)\s*/).map(x => x.replace(/[()\s]/g, "").toUpperCase()).filter(Boolean);
};

function emptyInput(tipo: QuestionType): QuestionInput {
  return {
    tipo, enunciado: "", pontuacao: 1, referencia_biblica: null, explicacao: null, categoria: null, dificuldade: null,
    obrigatoria: true, correcao_modo: "INTEGRAL", resposta_esperada: null, criterios_correcao: null, lacunas: null, alternativas: [],
  };
}

// Aplica uma resposta (do próprio bloco ou do gabarito) sem inventar nada: o que não casa vira aviso.
export function applyAnswer(q: ParsedQuestion, value: string, origem: "questão" | "gabarito"): void {
  const v = value.trim();
  const tag = origem === "gabarito" ? "O gabarito" : "A resposta informada";
  if (OPEN_WORDS.includes(fold(v))) {
    if (q.tipo !== "DISCURSIVA" && q.alternativas.length === 0) { q.tipo = "DISCURSIVA"; }
    else if (q.tipo !== "DISCURSIVA") q.avisos.push(tag + " indica questão discursiva, mas há alternativas. Confira o tipo.");
    return;
  }
  if (/^anulad/i.test(v)) { q.avisos.push(tag + " indica questão anulada. Decida se ela deve ser importada."); return; }
  if (q.tipo === "VERDADEIRO_FALSO") {
    if (isTrue(v) || isFalse(v)) q.alternativas = q.alternativas.map((a, i) => ({ ...a, correta: isTrue(v) ? i === 0 : i === 1 }));
    else q.avisos.push(tag + " (“" + v + "”) não corresponde a Verdadeiro ou Falso.");
    return;
  }
  if (q.tipo === "MULTIPLA_UMA" || q.tipo === "MULTIPLA_VARIAS") {
    const letters = lettersOf(v);
    if (!letters) { q.avisos.push(tag + " (“" + v + "”) não indica uma alternativa por letra."); return; }
    const out = letters.filter(l => letterIndex(l) >= q.alternativas.length);
    if (out.length) { q.avisos.push(tag + " indica a alternativa " + out.join(", ") + ", que não existe nesta questão."); return; }
    if (letters.length > 1) q.tipo = "MULTIPLA_VARIAS";
    q.alternativas = q.alternativas.map((a, i) => ({ ...a, correta: letters.some(l => letterIndex(l) === i) }));
    return;
  }
  if (q.tipo === "LACUNAS") {
    const groups = v.split(/\s*;\s*/).map(g => g.split(/\s*(?:\/|\bou\b)\s*/i).map(x => x.trim()).filter(Boolean));
    q.lacunas = { diferenciar_maiusculas: false, diferenciar_acentos: false, ...(q.lacunas ?? {}), respostas: groups };
    const blanks = (q.enunciado.match(/_{3,}/g) ?? []).length;
    if (groups.length !== blanks) q.avisos.push("O texto tem " + blanks + " lacuna(s) e " + groups.length + " resposta(s). Confira.");
    return;
  }
  if (q.tipo === "DISCURSIVA") {
    if (lettersOf(v) && v.length <= 3) q.avisos.push(tag + " indica a letra " + v + ", mas a questão não tem alternativas.");
    else q.resposta_esperada = q.resposta_esperada ? q.resposta_esperada + "\n" + v : v;
  }
}

function hasAnswer(q: QuestionInput) {
  if (q.tipo === "DISCURSIVA") return true;
  if (q.tipo === "LACUNAS") return !!q.lacunas?.respostas.length && q.lacunas.respostas.every(r => r.length);
  return q.alternativas.some(a => a.correta);
}

export function buildQuestion(block: Block, findRefs?: ReferenceFinder): ParsedQuestion {
  const raw = readBlock(block);
  const q: ParsedQuestion = { ...emptyInput("DISCURSIVA"), uid: uid(), numero: block.numero, linhas: block.lines.slice(), avisos: [...raw.avisos], pontuacao_informada: false };
  let statement = raw.statement.join(" ").trim();
  const points = statement.match(INLINE_POINTS);
  if (points) { q.pontuacao = Number(points[1].replace(",", ".")); q.pontuacao_informada = true; statement = statement.replace(INLINE_POINTS, "").trim(); }
  if (raw.meta.pontos) { q.pontuacao = Number(raw.meta.pontos[0].replace(",", ".")); q.pontuacao_informada = true; }
  const vfPrefix = /^(?:\(\s*\)\s*|(?:verdadeiro\s+ou\s+falso|v\s+ou\s+f|certo\s+ou\s+errado)\s*[:\-–—]?\s*)/i;
  const vfSuffix = /\s*(?:\(\s*(?:v\s*ou\s*f|v\s*\/\s*f|verdadeiro\s+ou\s+falso|c\s*ou\s*e|certo\s+ou\s+errado)\s*\)|\(\s*\)\s*(?:v|verdadeiro|c|certo)\s*\(\s*\)\s*(?:f|falso|e|errado))\s*$/i;
  if (vfSuffix.test(statement) && !raw.alts.length) statement = "( ) " + statement.replace(vfSuffix, "").trim();
  const blanks = statement.match(BLANKS);
  const altWords = raw.alts.map(a => fold(a.texto));
  const vfAlts = raw.alts.length === 2 && altWords.every(w => TRUE_WORDS.includes(w) || FALSE_WORDS.includes(w)) && TRUE_WORDS.includes(altWords[0]) !== TRUE_WORDS.includes(altWords[1]);

  if (vfAlts || (!raw.alts.length && vfPrefix.test(statement))) {
    q.tipo = "VERDADEIRO_FALSO";
    statement = statement.replace(vfPrefix, "").trim();
    const marked = vfAlts ? raw.alts.map(a => a.marcada) : [false, false];
    const trueFirst = !vfAlts || TRUE_WORDS.includes(altWords[0]);
    q.alternativas = [{ texto: "Verdadeiro", correta: trueFirst ? marked[0] : marked[1] }, { texto: "Falso", correta: trueFirst ? marked[1] : marked[0] }];
  } else if (raw.alts.length) {
    const many = /assinale\s+(?:todas|as\s+(?:alternativas\s+)?corretas)|marque\s+(?:todas|as\s+corretas)|mais\s+de\s+uma/i.test(statement) || raw.alts.filter(a => a.marcada).length > 1;
    q.tipo = many ? "MULTIPLA_VARIAS" : "MULTIPLA_UMA";
    q.alternativas = raw.alts.map(a => ({ texto: a.texto, correta: a.marcada }));
    if (raw.alts.length < 2) q.avisos.push("Só uma alternativa foi encontrada. Confira se o restante não ficou no enunciado.");
    if (raw.alts.some(a => a.marcada)) q.avisos.push("Resposta marcada diretamente no documento. Confirme.");
  } else if (blanks) {
    q.tipo = "LACUNAS";
    statement = statement.replace(BLANKS, "___");
    q.lacunas = { respostas: [], diferenciar_maiusculas: false, diferenciar_acentos: false };
  }
  q.enunciado = statement;
  if (!statement) q.avisos.push("Enunciado não identificado.");
  if (statement.length > 10000) { q.enunciado = statement.slice(0, 10000); q.avisos.push("Enunciado muito longo foi cortado em 10.000 caracteres."); }
  const answers = raw.meta.resposta ?? [];
  const markedBefore = q.alternativas.map(a => a.correta);
  if (answers.length) {
    applyAnswer(q, answers.join(" "), "questão");
    if (markedBefore.some(Boolean) && q.alternativas.some((a, i) => a.correta !== markedBefore[i])) q.avisos.push("A resposta escrita diverge da alternativa marcada no documento. Confira.");
  }
  if (raw.meta.esperada) q.resposta_esperada = raw.meta.esperada.join(" ");
  if (raw.meta.criterios) q.criterios_correcao = raw.meta.criterios.join(" ");
  if (raw.meta.explicacao) q.explicacao = raw.meta.explicacao.join(" ");
  if (q.tipo === "MULTIPLA_VARIAS") q.correcao_modo = "INTEGRAL";
  const refs = raw.meta.referencia?.join("; ") ?? null;
  const inline = !refs && findRefs ? findRefs([statement, q.explicacao ?? ""].join(" ")).map(r => r.original) : [];
  q.referencia_biblica = (refs || [...new Set(inline)].join("; ") || null)?.slice(0, 200) ?? null;
  return q;
}

export function questionWarnings(q: ParsedQuestion): string[] {
  const list = [...q.avisos];
  if (!hasAnswer(q)) list.push(q.tipo === "LACUNAS" ? "Sem respostas para as lacunas." : "Sem gabarito: marque a resposta correta.");
  return [...new Set(list)];
}

export function parseDocument(text: string, findRefs?: ReferenceFinder): ParseResult {
  const lines = normalizeText(text);
  const { preamble, blocks, keyLines, warnings } = splitBlocks(lines);
  const questoes = blocks.map(b => buildQuestion(b, findRefs));
  const gabarito = keyLines.length ? parseAnswerKeyLines(keyLines) : null;
  const avisos = [...warnings];
  if (gabarito) avisos.push(...mergeAnswerKey(questoes, gabarito));
  // Título: a primeira linha que parece nome de avaliação ("Avaliação…", "Prova…"); senão, a primeira linha curta.
  const candidates = preamble.slice(0, 4).filter(l => l.length <= 120 && !/^instru/i.test(l));
  const titulo = candidates.find(l => /^(?:avalia[çc][ãa]o|prova|teste|exerc[íi]cios?|question[áa]rio|atividade)\b/i.test(l)) ?? candidates[0] ?? null;
  const instrucoes = preamble.filter(l => l !== titulo).map(l => l.replace(/^instru[çc][õo]es\s*:?\s*/i, "")).filter(Boolean).join("\n");
  if (!questoes.length) avisos.push("Nenhuma questão numerada foi reconhecida. Confira o texto ou adicione as questões manualmente.");
  return { titulo, instrucoes, questoes, gabarito, avisos };
}

// Associa um gabarito (do fim do documento ou colado à parte). Divergências não são resolvidas automaticamente.
export function mergeAnswerKey(questoes: ParsedQuestion[], key: AnswerKey): string[] {
  const warnings: string[] = [];
  const used = new Set<number>();
  for (const q of questoes) {
    if (q.numero === null || key[q.numero] === undefined) continue;
    used.add(q.numero);
    const before = JSON.stringify([q.tipo, q.alternativas, q.lacunas, q.resposta_esperada]);
    const already = hasAnswer(q) && q.tipo !== "DISCURSIVA";
    const snapshot = { ...q, alternativas: q.alternativas.map(a => ({ ...a })), avisos: [...q.avisos] };
    applyAnswer(q, key[q.numero], "gabarito");
    if (already && JSON.stringify([q.tipo, q.alternativas, q.lacunas, q.resposta_esperada]) !== before) {
      // Questão e gabarito discordam: não escolhemos um lado.
      Object.assign(q, snapshot, { alternativas: snapshot.alternativas.map(a => ({ ...a, correta: false })) });
      q.avisos.push("Divergência: o gabarito indica “" + key[q.numero] + "”, diferente da resposta na questão. Marque a correta.");
    }
  }
  const orphan = Object.keys(key).map(Number).filter(n => !used.has(n));
  if (orphan.length) warnings.push("O gabarito tem respostas para questões não encontradas: " + orphan.join(", ") + ".");
  return warnings;
}

// Reprocessa um trecho como uma única questão (usado para dividir e unir questões na revisão).
export function parseSingle(lines: string[], numero: number | null, findRefs?: ReferenceFinder): ParsedQuestion {
  const first = lines[0] ?? "";
  const label = first.match(LABEL_Q) ?? first.match(NUM_Q);
  const rest = label ? [label[label.length - 1], ...lines.slice(1)] : lines;
  return buildQuestion({ numero: label ? Number(label[1]) : numero, lines: rest }, findRefs);
}

export type ImportStats = { identificadas: number; completas: number; revisao: number; sem_gabarito: number; pontuacao_total: number };
export function importStats(questoes: ParsedQuestion[]): ImportStats {
  const warnings = questoes.map(questionWarnings);
  return {
    identificadas: questoes.length,
    completas: warnings.filter(w => !w.length).length,
    revisao: warnings.filter(w => w.length).length,
    sem_gabarito: questoes.filter(q => !hasAnswer(q)).length,
    pontuacao_total: Math.round(questoes.reduce((s, q) => s + (Number.isFinite(q.pontuacao) ? q.pontuacao : 0), 0) * 100) / 100,
  };
}
