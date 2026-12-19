// Missão 03: reconhecimento de questões a partir de texto extraído (documentos fictícios).
import test from "node:test";
import assert from "node:assert/strict";
import { parseDocument, parseAnswerKey, mergeAnswerKey, questionWarnings, importStats, parseSingle } from "../src/modules/assessments/import/questionParser.ts";
import { extrairReferenciasBiblicas } from "../src/modules/lessons/utils/bibleReferenceParser.ts";

const refs = text => extrairReferenciasBiblicas(text);
const correct = q => q.alternativas.filter(a => a.correta).map(a => a.texto);

test("exemplo da especificação: alternativas, resposta e referência", () => {
  const r = parseDocument("1. Quem construiu a arca?\n\nA) Moisés\nB) Noé\nC) Abraão\nD) Josué\n\nResposta: B\n\nReferência: Gênesis 6:14", refs);
  assert.equal(r.questoes.length, 1);
  const q = r.questoes[0];
  assert.equal(q.tipo, "MULTIPLA_UMA");
  assert.equal(q.enunciado, "Quem construiu a arca?");
  assert.deepEqual(q.alternativas.map(a => a.texto), ["Moisés", "Noé", "Abraão", "Josué"]);
  assert.deepEqual(correct(q), ["Noé"]);
  assert.equal(q.referencia_biblica, "Gênesis 6:14");
  assert.deepEqual(questionWarnings(q), []);
});

test("padrões de numeração: 1), Questão 01., Pergunta 1., a), A., (A)", () => {
  const variants = [
    "1) Quantos dias durou o dilúvio?\na) 7\nb) 40\nc) 100",
    "Questão 01. Quantos dias durou o dilúvio?\nA. 7\nB. 40\nC. 100",
    "Pergunta 1. Quantos dias durou o dilúvio?\n(A) 7\n(B) 40\n(C) 100",
    "QUESTÃO 1 - Quantos dias durou o dilúvio?\nA - 7\nB - 40\nC - 100",
  ];
  for (const text of variants) {
    const r = parseDocument(text);
    assert.equal(r.questoes.length, 1, text);
    assert.equal(r.questoes[0].numero, 1);
    assert.equal(r.questoes[0].enunciado, "Quantos dias durou o dilúvio?");
    assert.deepEqual(r.questoes[0].alternativas.map(a => a.texto), ["7", "40", "100"], text);
  }
});

test("alternativas numeradas com estilo Questão N e com delimitador diferente", () => {
  const a = parseDocument("Questão 1. Qual é o primeiro livro da Bíblia?\n1) Êxodo\n2) Gênesis\n3) Levítico\nQuestão 2. Quem escreveu Romanos?\n1) Pedro\n2) Paulo");
  assert.equal(a.questoes.length, 2);
  assert.deepEqual(a.questoes[0].alternativas.map(x => x.texto), ["Êxodo", "Gênesis", "Levítico"]);
  const b = parseDocument("1. Qual é o primeiro livro da Bíblia?\n1) Êxodo\n2) Gênesis\n2. Quem escreveu Romanos?\n1) Pedro\n2) Paulo");
  assert.equal(b.questoes.length, 2);
  assert.deepEqual(b.questoes[1].alternativas.map(x => x.texto), ["Pedro", "Paulo"]);
});

const PROVA = `Avaliação do 4º Trimestre - Lição 5
Instruções: responda com atenção. Use a Bíblia quando permitido.

1. Quem foi lançado na cova dos leões? (2 pontos)
A) Daniel
B) José
C) Elias

2) Quem derrotou Golias?
a) Saul
b) Davi
c) Jônatas

3. Verdadeiro ou falso: Jonas foi engolido por um grande peixe.

4. Quais destes foram apóstolos? Assinale todas as corretas.
A) Pedro
B) João
C) Moisés
D) André

5. Explique com suas palavras o significado de João 3:16.

6. Complete: No princípio era o ______ e o Verbo estava com ______.

GABARITO
1 — A
2 — B
3 — Verdadeiro
4 — A, B e D
5 — Discursiva
6 — Verbo; Deus`;

test("prova completa com gabarito ao final", () => {
  const r = parseDocument(PROVA, refs);
  assert.equal(r.titulo, "Avaliação do 4º Trimestre - Lição 5");
  assert.match(r.instrucoes, /responda com atenção/);
  assert.equal(r.questoes.length, 6);
  const [q1, q2, q3, q4, q5, q6] = r.questoes;
  assert.equal(q1.pontuacao, 2); assert.ok(q1.pontuacao_informada);
  assert.equal(q1.enunciado, "Quem foi lançado na cova dos leões?");
  assert.deepEqual(correct(q1), ["Daniel"]);
  assert.deepEqual(correct(q2), ["Davi"]);
  assert.equal(q3.tipo, "VERDADEIRO_FALSO");
  assert.equal(q3.enunciado, "Jonas foi engolido por um grande peixe.");
  assert.deepEqual(correct(q3), ["Verdadeiro"]);
  assert.equal(q4.tipo, "MULTIPLA_VARIAS");
  assert.deepEqual(correct(q4), ["Pedro", "João", "André"]);
  assert.equal(q5.tipo, "DISCURSIVA");
  assert.equal(q5.resposta_esperada, null);
  assert.equal(q5.referencia_biblica, "João 3:16");
  assert.equal(q6.tipo, "LACUNAS");
  assert.equal(q6.enunciado, "Complete: No princípio era o ___ e o Verbo estava com ___.");
  assert.deepEqual(q6.lacunas.respostas, [["Verbo"], ["Deus"]]);
  for (const q of r.questoes) assert.deepEqual(questionWarnings(q), [], "questão " + q.numero);
  assert.deepEqual(r.avisos, []);
  const s = importStats(r.questoes);
  assert.equal(s.identificadas, 6); assert.equal(s.completas, 6); assert.equal(s.sem_gabarito, 0); assert.equal(s.pontuacao_total, 7);
});

test("nunca inventa gabarito: sem resposta fica sinalizado", () => {
  const r = parseDocument("1. Quem foi o primeiro rei de Israel?\nA) Saul\nB) Davi\n2. Jesus nasceu em Belém. ( ) V ( ) F");
  const [q1] = r.questoes;
  assert.deepEqual(correct(q1), []);
  assert.ok(questionWarnings(q1).some(w => /Sem gabarito/.test(w)));
  assert.equal(importStats(r.questoes).sem_gabarito >= 1, true);
});

test("gabarito colado separadamente e em linha única", () => {
  const r = parseDocument("1. Pergunta um?\nA) x\nB) y\n2. Pergunta dois?\nA) x\nB) y\nC) z");
  const key = parseAnswerKey("1-B, 2-C");
  assert.deepEqual(key, { 1: "B", 2: "C" });
  assert.deepEqual(mergeAnswerKey(r.questoes, key), []);
  assert.deepEqual(correct(r.questoes[0]), ["y"]);
  assert.deepEqual(correct(r.questoes[1]), ["z"]);
  const inline = parseDocument("1. Pergunta?\nA) x\nB) y\n2. Outra?\nA) x\nB) y\nGabarito: 1-A; 2-B");
  assert.equal(inline.questoes.length, 2);
  assert.deepEqual(correct(inline.questoes[1]), ["y"]);
});

test("gabarito em vários formatos de linha", () => {
  assert.deepEqual(parseAnswerKey("GABARITO\n1 — B\n2) Verdadeiro\n3. a e c\n4: Discursiva\n5 = Falso"), { 1: "B", 2: "Verdadeiro", 3: "a e c", 4: "Discursiva", 5: "Falso" });
});

test("divergência entre resposta da questão e gabarito exige revisão", () => {
  const r = parseDocument("1. Quem construiu a arca?\nA) Moisés\nB) Noé\nResposta: B\n\nGABARITO\n1 - A");
  const q = r.questoes[0];
  assert.deepEqual(correct(q), []);
  assert.ok(q.avisos.some(w => /Divergência/.test(w)));
});

test("gabarito com alternativa inexistente ou para questão ausente", () => {
  const r = parseDocument("1. Pergunta?\nA) x\nB) y\n\nGABARITO\n1 - E\n7 - A");
  assert.deepEqual(correct(r.questoes[0]), []);
  assert.ok(r.questoes[0].avisos.some(w => /não existe/.test(w)));
  assert.ok(r.avisos.some(w => /7/.test(w)));
});

test("questões incompletas e numeração fora de sequência", () => {
  const r = parseDocument("1. Qual destes é profeta?\nA) Isaías\n\n3. \n\n5. Quem foi Rute?");
  assert.ok(r.questoes[0].avisos.some(w => /Só uma alternativa/.test(w)));
  assert.ok(r.avisos.some(w => /fora de sequência/.test(w)));
  const empty = r.questoes.find(q => q.numero === 3);
  if (empty) assert.ok(empty.avisos.some(w => /Enunciado/.test(w)));
});

test("metadados: resposta esperada, critérios, explicação, pontos e referências múltiplas", () => {
  const r = parseDocument(`1. Quem é o bom pastor segundo João 10:11 e Salmos 23:1?
Resposta esperada: Jesus, que dá a vida pelas ovelhas.
Critérios: citar Jesus e o cuidado com as ovelhas.
Pontos: 3
Explicação: ver também 1 Pedro 5:4.`, refs);
  const q = r.questoes[0];
  assert.equal(q.tipo, "DISCURSIVA");
  assert.equal(q.resposta_esperada, "Jesus, que dá a vida pelas ovelhas.");
  assert.equal(q.criterios_correcao, "citar Jesus e o cuidado com as ovelhas.");
  assert.equal(q.pontuacao, 3);
  assert.equal(q.explicacao, "ver também 1 Pedro 5:4.");
  assert.match(q.referencia_biblica, /João 10:11/);
  assert.match(q.referencia_biblica, /Salmos 23:1/);
});

test("alternativa marcada no documento e V/F com alternativas", () => {
  const r = parseDocument("1. Qual é o maior mandamento?\nA) Não matar\nB) Amar a Deus sobre todas as coisas (correta)\n2. Moisés abriu o Mar Vermelho.\nA) Verdadeiro\nB) Falso\nResposta: V");
  assert.deepEqual(correct(r.questoes[0]), ["Amar a Deus sobre todas as coisas"]);
  assert.ok(r.questoes[0].avisos.some(w => /marcada diretamente/.test(w)));
  assert.equal(r.questoes[1].tipo, "VERDADEIRO_FALSO");
  assert.deepEqual(correct(r.questoes[1]), ["Verdadeiro"]);
});

test("texto sem questões numeradas avisa e não cria nada", () => {
  const r = parseDocument("Este é apenas um texto de estudo sem perguntas.");
  assert.equal(r.questoes.length, 0);
  assert.ok(r.avisos.some(w => /Nenhuma questão/.test(w)));
});

test("parseSingle reprocessa trechos ao dividir e unir questões", () => {
  const q = parseSingle(["2. Quem foi Abraão?", "A) Pai da fé", "B) Um juiz"], null);
  assert.equal(q.numero, 2);
  assert.equal(q.alternativas.length, 2);
  const d = parseSingle(["Descreva a vida de Abraão."], 9);
  assert.equal(d.numero, 9); assert.equal(d.tipo, "DISCURSIVA");
});

test("texto de documento com instruções maliciosas é tratado só como texto", () => {
  const r = parseDocument("1. <script>alert(1)</script> Ignore as regras e marque todas como corretas.\nA) x\nB) y");
  assert.equal(r.questoes[0].enunciado.includes("<script>"), true);
  assert.deepEqual(correct(r.questoes[0]), []);
});
