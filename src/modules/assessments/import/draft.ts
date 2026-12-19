// Estado do assistente de importação (Missão 03), salvo no aparelho e no servidor para retomar depois.
import type { QuestionInput } from "../types";
import { countBlanks } from "../questionFormat";
import { questionWarnings, type ParsedQuestion } from "./questionParser";

export type Step = 1 | 2 | 3 | 4 | 5;
export type Destination = {
  tipo: "NOVA" | "AVALIACAO" | "BANCO";
  avaliacao_id: string | null;
  titulo: string;
  classes: string[];
  pontuacao_maxima: number;
  manter_pontos: boolean;
  trimestre_id: string | null;
};
export type ReviewQuestion = ParsedQuestion & { revisada?: boolean };
export type ImportDraft = {
  versao: 1;
  importacao_id: string;
  etapa: Step;
  nome: string;
  origem: string;
  texto: string;
  gabarito_colado: string;
  titulo: string | null;
  instrucoes: string;
  avisos: string[];
  questoes: ReviewQuestion[];
  destino: Destination;
  escaneado?: boolean;
  atualizado_em: string;
};

const KEY = (id: string) => "ebd:importacao:" + id;

export function saveLocal(d: ImportDraft) {
  try { localStorage.setItem(KEY(d.importacao_id), JSON.stringify(d)); } catch { /* armazenamento cheio ou bloqueado */ }
}
export function loadLocal(id: string): ImportDraft | null {
  try {
    const raw = localStorage.getItem(KEY(id));
    const d = raw ? JSON.parse(raw) : null;
    return d && d.versao === 1 && d.importacao_id === id ? d : null;
  } catch { return null; }
}
export const clearLocal = (id: string) => { try { localStorage.removeItem(KEY(id)); } catch { /* ignore */ } };

// O que vai ao servidor como rascunho: sem o texto (já salvo à parte) para caber no limite.
export const serverDraft = (d: ImportDraft) => ({ ...d, texto: undefined });

export function emptyDraft(id: string, nome: string, origem: string, texto = ""): ImportDraft {
  return {
    versao: 1, importacao_id: id, etapa: 2, nome, origem, texto, gabarito_colado: "", titulo: null, instrucoes: "", avisos: [], questoes: [],
    destino: { tipo: "NOVA", avaliacao_id: null, titulo: "", classes: [], pontuacao_maxima: 10, manter_pontos: false, trimestre_id: null },
    atualizado_em: new Date().toISOString(),
  };
}

// Pendências da questão na revisão. Depois que a pessoa revisa, ficam só as que impedem uma questão completa.
export function reviewWarnings(q: ReviewQuestion): string[] {
  const all = questionWarnings(q);
  if (!q.revisada) return all;
  return all.filter(w => /^Sem gabarito|^Sem respostas|^Enunciado não/.test(w));
}
export const hasKey = (q: QuestionInput) =>
  q.tipo === "DISCURSIVA" || (q.tipo === "LACUNAS" ? !!q.lacunas?.respostas.length && q.lacunas.respostas.every(r => r.length) : q.alternativas.some(a => a.correta));

export function reviewStats(list: ReviewQuestion[]) {
  const warnings = list.map(reviewWarnings);
  return {
    identificadas: list.length,
    completas: warnings.filter(w => !w.length).length,
    revisao: warnings.filter(w => w.length).length,
    sem_gabarito: list.filter(q => !hasKey(q)).length,
    pontuacao_total: Math.round(list.reduce((s, q) => s + (Number.isFinite(q.pontuacao) ? q.pontuacao : 0), 0) * 100) / 100,
  };
}

// Converte para o formato aceito pela API (mesma normalização do editor de questões).
export function toQuestionInput(q: ReviewQuestion): QuestionInput {
  const out: QuestionInput = {
    tipo: q.tipo, enunciado: q.enunciado.trim(), pontuacao: q.pontuacao, referencia_biblica: q.referencia_biblica?.trim() || null,
    explicacao: q.explicacao?.trim() || null, categoria: q.categoria ?? null, dificuldade: q.dificuldade ?? null, obrigatoria: q.obrigatoria,
    correcao_modo: q.correcao_modo, resposta_esperada: q.resposta_esperada?.trim() || null, criterios_correcao: q.criterios_correcao?.trim() || null,
    lacunas: q.lacunas, alternativas: q.alternativas,
  };
  if (q.tipo === "LACUNAS") {
    const n = countBlanks(out.enunciado);
    out.lacunas = { diferenciar_maiusculas: false, diferenciar_acentos: false, ...(q.lacunas ?? {}), respostas: Array.from({ length: n }, (_, i) => q.lacunas?.respostas[i] ?? []) };
  }
  if (q.tipo === "MULTIPLA_UMA" || q.tipo === "MULTIPLA_VARIAS") out.alternativas = q.alternativas.map(a => ({ texto: a.texto.trim(), correta: a.correta })).filter(a => a.texto || a.correta);
  if (q.tipo === "VERDADEIRO_FALSO") out.alternativas = [{ texto: "Verdadeiro", correta: !!q.alternativas[0]?.correta }, { texto: "Falso", correta: !!q.alternativas[1]?.correta }];
  if (q.tipo !== "DISCURSIVA") { out.resposta_esperada = null; out.criterios_correcao = null; }
  return out;
}

// Problemas que a API recusaria: mostrados antes da confirmação.
export function blockingProblem(q: ReviewQuestion): string | null {
  const input = toQuestionInput(q);
  if (!input.enunciado) return "Enunciado vazio.";
  if (input.enunciado.length > 10000) return "Enunciado com mais de 10.000 caracteres.";
  if ((input.tipo === "MULTIPLA_UMA" || input.tipo === "MULTIPLA_VARIAS") && input.alternativas.some(a => !a.texto)) return "Há alternativa sem texto.";
  const texts = input.alternativas.map(a => a.texto.toLocaleLowerCase("pt-BR"));
  if (input.tipo !== "VERDADEIRO_FALSO" && new Set(texts).size !== texts.length) return "Há alternativas repetidas.";
  if (input.alternativas.length > 10) return "Use no máximo 10 alternativas.";
  if (input.tipo === "MULTIPLA_UMA" && input.alternativas.filter(a => a.correta).length > 1) return "Múltipla escolha com mais de uma alternativa correta.";
  if (input.tipo === "LACUNAS" && countBlanks(input.enunciado) === 0) return "Marque as lacunas no texto com ___.";
  if ((input.referencia_biblica?.length ?? 0) > 200) return "Referência bíblica com mais de 200 caracteres.";
  return null;
}
