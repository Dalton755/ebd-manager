import { extrairReferenciasBiblicas } from "@/modules/lessons/utils/bibleReferenceParser";
import type { Difficulty, Question, QuestionInput, QuestionType } from "./types";

export const TYPE_LABEL: Record<QuestionType, string> = {
  MULTIPLA_UMA: "Múltipla escolha",
  MULTIPLA_VARIAS: "Múltiplas respostas",
  VERDADEIRO_FALSO: "Verdadeiro ou falso",
  DISCURSIVA: "Discursiva",
  LACUNAS: "Preencher lacunas",
};

export const TYPE_HINT: Record<QuestionType, string> = {
  MULTIPLA_UMA: "Uma única alternativa correta.",
  MULTIPLA_VARIAS: "Duas ou mais alternativas corretas.",
  VERDADEIRO_FALSO: "O aluno julga a afirmação.",
  DISCURSIVA: "Resposta escrita, corrigida pelo professor.",
  LACUNAS: "Complete o texto com as palavras certas.",
};

export const DIFFICULTY_LABEL: Record<Difficulty, string> = { FACIL: "Fácil", MEDIO: "Médio", DIFICIL: "Difícil" };
export const DIFFICULTY_TONE: Record<Difficulty, string> = {
  FACIL: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  MEDIO: "bg-amber-50 text-amber-800 ring-amber-200",
  DIFICIL: "bg-rose-50 text-rose-700 ring-rose-200",
};

export const QUESTION_TYPES = Object.keys(TYPE_LABEL) as QuestionType[];
export const letter = (index: number) => String.fromCharCode(65 + index);
export const BLANK_TOKEN = "___";
export const countBlanks = (text: string) => (text.match(/_{3,}/g) ?? []).length;

export function emptyQuestion(tipo: QuestionType = "MULTIPLA_UMA"): QuestionInput {
  return {
    tipo,
    enunciado: "",
    pontuacao: 1,
    referencia_biblica: null,
    explicacao: null,
    categoria: null,
    dificuldade: null,
    obrigatoria: true,
    correcao_modo: "INTEGRAL",
    resposta_esperada: null,
    criterios_correcao: null,
    lacunas: tipo === "LACUNAS" ? { respostas: [], diferenciar_maiusculas: false, diferenciar_acentos: false } : null,
    alternativas: alternativesFor(tipo),
  };
}

export function alternativesFor(tipo: QuestionType) {
  if (tipo === "VERDADEIRO_FALSO") return [{ texto: "Verdadeiro", correta: false }, { texto: "Falso", correta: false }];
  if (tipo === "MULTIPLA_UMA" || tipo === "MULTIPLA_VARIAS") return [0, 1, 2, 3].map(() => ({ texto: "", correta: false }));
  return [];
}

export function toInput(q: Question): QuestionInput {
  return {
    tipo: q.tipo,
    enunciado: q.enunciado,
    pontuacao: q.pontuacao,
    referencia_biblica: q.referencia_biblica,
    explicacao: q.explicacao,
    categoria: q.categoria,
    dificuldade: q.dificuldade,
    obrigatoria: q.obrigatoria,
    correcao_modo: q.correcao_modo,
    resposta_esperada: q.resposta_esperada,
    criterios_correcao: q.criterios_correcao,
    lacunas: q.lacunas ? { ...q.lacunas, respostas: q.lacunas.respostas.map(r => [...r]) } : q.tipo === "LACUNAS" ? { respostas: [], diferenciar_maiusculas: false, diferenciar_acentos: false } : null,
    alternativas: q.alternativas.map(a => ({ texto: a.texto, correta: a.correta })),
    trimestre_id: q.trimestre_id,
  };
}

export const bibleReferences = (text: string | null | undefined) => (text ? extrairReferenciasBiblicas(text) : []);
