// Missão 03: extração de PDF/DOCX/texto com os documentos fictícios de tests/fixtures/importacao.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { zipSync, strToU8 } from "fflate";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { extractPdfText, pdfItemsToText } from "../src/modules/assessments/import/pdfText.ts";
import { extractDocxText, docxXmlToText, unzipDocx, DOCX_LIMITS } from "../src/modules/assessments/import/docxText.ts";
import { parseDocument, parseAnswerKey, mergeAnswerKey, questionWarnings, importStats } from "../src/modules/assessments/import/questionParser.ts";
import { extrairReferenciasBiblicas } from "../src/modules/lessons/utils/bibleReferenceParser.ts";

const fixture = name => new Uint8Array(readFileSync(new URL("./fixtures/importacao/" + name, import.meta.url)));
const text = name => readFileSync(new URL("./fixtures/importacao/" + name, import.meta.url), "utf8");
const correct = q => q.alternativas.filter(a => a.correta).map(a => a.texto);

test("PDF objetivo: extrai texto e reconhece questões com respostas e referências", async () => {
  const pdf = await extractPdfText(fixture("prova-objetiva.pdf"), pdfjs);
  assert.equal(pdf.escaneado, false);
  assert.match(pdf.texto, /Quem construiu a arca\?/);
  const r = parseDocument(pdf.texto, extrairReferenciasBiblicas);
  assert.equal(r.titulo, "Avaliação Fictícia: Os Patriarcas");
  assert.equal(r.questoes.length, 4);
  assert.deepEqual(r.questoes.map(correct), [["Noé"], ["Abraão"], ["José"], ["Verdadeiro"]]);
  assert.equal(r.questoes[1].pontuacao, 2);
  assert.equal(r.questoes[0].referencia_biblica, "Gênesis 6:14");
  assert.equal(r.questoes[3].tipo, "VERDADEIRO_FALSO");
  assert.equal(importStats(r.questoes).completas, 4);
});

test("PDF com gabarito em página separada", async () => {
  const pdf = await extractPdfText(fixture("prova-gabarito-separado.pdf"), pdfjs);
  assert.equal(pdf.paginas, 2);
  const r = parseDocument(pdf.texto);
  assert.equal(r.questoes.length, 5);
  assert.deepEqual(r.gabarito, { 1: "B", 2: "A", 3: "A, B e D", 4: "Verdadeiro", 5: "pastor" });
  assert.deepEqual(correct(r.questoes[0]), ["Saul"]);
  assert.equal(r.questoes[2].tipo, "MULTIPLA_VARIAS");
  assert.deepEqual(correct(r.questoes[2]), ["Elias", "Eliseu", "Natã"]);
  assert.equal(r.questoes[3].tipo, "VERDADEIRO_FALSO");
  assert.deepEqual(correct(r.questoes[3]), ["Verdadeiro"]);
  assert.equal(r.questoes[4].tipo, "LACUNAS");
  assert.deepEqual(r.questoes[4].lacunas.respostas, [["pastor"]]);
  for (const q of r.questoes) assert.deepEqual(questionWarnings(q), [], "questão " + q.numero);
});

test("PDF discursivo preserva resposta esperada, critérios, pontos e referências", async () => {
  const pdf = await extractPdfText(fixture("prova-discursiva.pdf"), pdfjs);
  const r = parseDocument(pdf.texto, extrairReferenciasBiblicas);
  assert.equal(r.questoes.length, 3);
  assert.ok(r.questoes.every(q => q.tipo === "DISCURSIVA"));
  assert.equal(r.questoes[0].pontuacao, 3);
  assert.match(r.questoes[0].resposta_esperada, /preservar/);
  assert.equal(r.questoes[0].criterios_correcao, "citar preservação e testemunho.");
  assert.equal(r.questoes[0].referencia_biblica, "Mateus 5:13");
  assert.equal(r.questoes[1].referencia_biblica, "Mateus 5:44");
  assert.equal(r.questoes[2].pontuacao, 2);
});

test("PDF escaneado é detectado sem OCR", async () => {
  const pdf = await extractPdfText(fixture("prova-escaneada.pdf"), pdfjs);
  assert.equal(pdf.escaneado, true);
  assert.equal(pdf.paginas_sem_texto, 2);
  assert.equal(pdf.texto, "");
});

test("arquivo que não é PDF é recusado", async () => {
  await assert.rejects(extractPdfText(fixture("arquivo-invalido.pdf"), pdfjs), e => e.code === "arquivo_invalido");
});

test("agrupamento de trechos do PDF por linha e coluna", () => {
  const t = pdfItemsToText([
    { str: "B) Noé", transform: [1, 0, 0, 11, 56, 700], width: 30, height: 11 },
    { str: "1. Quem", transform: [1, 0, 0, 11, 56, 720], width: 40, height: 11 },
    { str: "construiu?", transform: [1, 0, 0, 11, 100, 720.5], width: 50, height: 11 },
    { str: "A) Moisés", transform: [1, 0, 0, 11, 56, 710], width: 30, height: 11 },
  ]);
  assert.equal(t, "1. Quem construiu?\nA) Moisés\nB) Noé");
});

test("DOCX com numeração automática do Word, V/F, lacunas e gabarito", () => {
  const raw = extractDocxText(fixture("prova-revista.docx"));
  assert.match(raw, /^1\. Onde Moisés viu a sarça ardente\?$/m);
  assert.match(raw, /^A\) No monte Horebe$/m);
  assert.match(raw, /Texto visível & seguro/);
  assert.doesNotMatch(raw, /apagado|MACROBUTTON/);
  const r = parseDocument(raw, extrairReferenciasBiblicas);
  assert.equal(r.questoes.length, 5);
  assert.deepEqual(correct(r.questoes[0]), ["No monte Horebe"]);
  assert.equal(r.questoes[1].tipo, "VERDADEIRO_FALSO");
  assert.equal(r.questoes[1].enunciado, "Moisés tirou as sandálias diante da sarça.");
  assert.deepEqual(correct(r.questoes[1]), ["Verdadeiro"]);
  assert.deepEqual(correct(r.questoes[2]), ["Dez"]);
  assert.equal(r.questoes[3].tipo, "LACUNAS");
  assert.equal(r.questoes[4].tipo, "DISCURSIVA");
  assert.equal(r.questoes[4].referencia_biblica, "Êxodo 3:10");
});

test("DOCX com macro é recusado", () => {
  assert.throws(() => extractDocxText(fixture("prova-com-macro.docx")), e => e.code === "macro");
});

test("DOCX inválido ou com descompressão excessiva é recusado", () => {
  assert.throws(() => extractDocxText(fixture("arquivo-invalido.pdf")), e => e.code === "arquivo_invalido");
  const bomb = zipSync({ "word/document.xml": new Uint8Array(DOCX_LIMITS.maxXmlBytes + 10) }, { level: 9 });
  assert.throws(() => unzipDocx(bomb), e => e.code === "arquivo_complexo");
  const noDoc = zipSync({ "outro.xml": strToU8("<x/>") });
  assert.throws(() => unzipDocx(noDoc), e => e.code === "arquivo_invalido");
});

test("numeração com letras minúsculas e reinício por lista", () => {
  const numbering = `<w:abstractNum w:abstractNumId="3"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%1)"/></w:lvl></w:abstractNum><w:num w:numId="7"><w:abstractNumId w:val="3"/></w:num><w:num w:numId="8"><w:abstractNumId w:val="3"/></w:num>`;
  const p = (t, id) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${id}"/></w:numPr></w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;
  const xml = `<w:body>${p("um", 7)}${p("dois", 7)}<w:p/>${p("outro", 8)}</w:body>`;
  assert.equal(docxXmlToText(xml, numbering), "a) um\nb) dois\n\na) outro");
});

test("texto colado com gabarito colado à parte", () => {
  const r = parseDocument(text("prova-colada.txt"), extrairReferenciasBiblicas);
  assert.equal(r.questoes.length, 4);
  assert.equal(importStats(r.questoes).sem_gabarito, 3);
  assert.deepEqual(mergeAnswerKey(r.questoes, parseAnswerKey(text("gabarito-separado.txt"))), []);
  assert.deepEqual(r.questoes.map(correct), [["A Palavra de Deus"], ["99"], ["Verdadeiro"], []]);
  assert.equal(r.questoes[3].tipo, "DISCURSIVA");
  assert.equal(r.questoes[3].referencia_biblica, "Lucas 10:25-37");
  assert.equal(importStats(r.questoes).sem_gabarito, 0);
});
