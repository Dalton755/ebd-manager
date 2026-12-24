// Missão 07: regras puras de inteligência pedagógica e geradores de PDF/XLSX.
import test from "node:test";
import assert from "node:assert/strict";
import {inflateRawSync} from "node:zlib";
import {median, distribution, rate, r2, rankPositions, studentRankingView, difficulty, attentionFor, recommendations, contentKey, MIN_SAMPLE} from "../worker/assessment-analytics-core.mjs";
import {buildPdf, buildXlsx, pdfText, crc32} from "../worker/report-files.mjs";

test("mediana, distribuição em faixas e taxas sem denominador (ausência de dados não vira zero)", () => {
 assert.equal(median([]), null);
 assert.equal(median([30, 50, 60, 70, 80, 90]), 65);
 assert.equal(median([10, null, 40, 20]), 20);
 const d = distribution([0, 9.99, 10, 59.5, 100, 99.9]);
 assert.deepEqual(d.map(b => b.alunos), [2, 1, 0, 0, 0, 1, 0, 0, 0, 2]);
 assert.equal(d[9].faixa, "90–100");
 assert.equal(rate(0, 0), null, "sem base não existe taxa");
 assert.equal(rate(0, 4), 0);
 assert.equal(rate(2, 3), 66.67);
 assert.equal(r2(undefined), null);
});

test("ranking: média, depois mais avaliações, depois (opcional) menor tempo; empate total divide a posição", () => {
 const rows = [
  {pessoa_id: "a", nome: "Ana", media: 80, avaliacoes: 2, tempo_medio: 600},
  {pessoa_id: "b", nome: "Bia", media: 80, avaliacoes: 1, tempo_medio: 100},
  {pessoa_id: "c", nome: "Caio", media: 80, avaliacoes: 2, tempo_medio: 300},
  {pessoa_id: "d", nome: "Davi", media: 100, avaliacoes: 1, tempo_medio: 900},
  {pessoa_id: "e", nome: "Eva", media: 80, avaliacoes: 2, tempo_medio: 300},
  {pessoa_id: "f", nome: "Fábio", media: 80, avaliacoes: 2, tempo_medio: null}
 ];
 // Missão 08 (padrão): sem desempate por tempo, Ana, Caio, Eva e Fábio dividem o 2º lugar.
 const pedagogico = rankPositions(rows);
 assert.deepEqual(pedagogico.map(x => [x.pessoa_id, x.posicao, x.empatado]), [["d", 1, false], ["a", 2, true], ["c", 2, true], ["e", 2, true], ["f", 2, true], ["b", 6, false]]);
 // Com o desempate opcional pelo menor tempo médio (critério da Missão 07).
 const r = rankPositions(rows, {tempo: true});
 assert.deepEqual(r.map(x => [x.pessoa_id, x.posicao, x.empatado]), [["d", 1, false], ["c", 2, true], ["e", 2, true], ["a", 4, false], ["f", 5, false], ["b", 6, false]]);
 // Visão do aluno: anonimizada, limitada às posições configuradas, com a própria posição sempre visível.
 const anon = studentRankingView(r, "b", {visibilidade: "TOP_ANONIMO", posicoes: 3});
 assert.deepEqual(anon.itens.map(i => i.posicao), [1, 2, 2]);
 assert.ok(anon.itens.every(i => /^Participante \d+$/.test(i.nome)));
 assert.doesNotMatch(JSON.stringify(anon), /Davi|Caio|Eva|"pessoa_id"/);
 assert.deepEqual(anon.minha_posicao, {posicao: 6, media: 80, avaliacoes: 1, empatado: false});
 const own = studentRankingView(r, "a", {visibilidade: "POSICAO_PROPRIA", posicoes: 10});
 assert.deepEqual(own.itens, []); assert.equal(own.minha_posicao.posicao, 4);
 const full = studentRankingView(r, "zz", {visibilidade: "COMPLETO", posicoes: 3});
 assert.deepEqual(full.itens.map(i => i.nome), ["Davi", "Caio", "Eva"]); assert.equal(full.minha_posicao, null);
});

test("índice de dificuldade com amostra mínima e sinalização de classes", () => {
 assert.equal(difficulty(0.2, MIN_SAMPLE).classificacao, "DIFICIL");
 assert.equal(difficulty(0.5, 10).classificacao, "MEDIA");
 assert.equal(difficulty(0.71, 10).classificacao, "FACIL");
 assert.deepEqual([difficulty(0.2, MIN_SAMPLE - 1).classificacao, difficulty(0.2, MIN_SAMPLE - 1).amostra_insuficiente], ["AMOSTRA_INSUFICIENTE", true]);
 assert.equal(difficulty(null, 0).classificacao, "SEM_DADOS");
 assert.equal(difficulty(0.25, 8).indice_dificuldade, 0.75);
 assert.deepEqual(attentionFor({resultados: 4, media: 20, aprovacao: 0, participacao: 90, alvo: 4}), {acompanhamento: false, motivos: [], amostra_insuficiente: true});
 const flagged = attentionFor({resultados: 8, media: 55, aprovacao: 50, participacao: 40, alvo: 10});
 assert.equal(flagged.acompanhamento, true); assert.equal(flagged.motivos.length, 3);
});

test("recomendações citam os dados de origem e não inventam com poucos resultados", () => {
 const few = recommendations({resultados: 1, media: 20, porTipo: [], naoRespondidas: 0, totalItens: 0, naoRealizadas: 0, evolucao: [], dificuldades: []});
 assert.equal(few.length, 1); assert.equal(few[0].tipo, "DADOS");
 const recs = recommendations({resultados: 4, media: 50, porTipo: [{tipo: "LACUNAS", questoes: 4, aproveitamento: 25}], naoRespondidas: 3, totalItens: 10, naoRealizadas: 1,
  evolucao: [{percentual: 90}, {percentual: 70}, {percentual: 40}], dificuldades: [{conteudo: "Gênesis 6", aproveitamento: 20}]});
 assert.deepEqual(recs.map(r => r.tipo), ["ACOMPANHAMENTO", "TIPO_QUESTAO", "EM_BRANCO", "PARTICIPACAO", "TENDENCIA", "CONTEUDO"]);
 assert.ok(recs.every(r => r.base && r.texto));
 assert.match(recs[4].texto, /90% → 70% → 40%/);
 assert.equal(contentKey("Gênesis 6:14; 7:1"), "Gênesis 6");
 assert.equal(contentKey("1 Coríntios 13:4-7"), "1 Coríntios 13");
 assert.equal(contentKey(null), null);
});

const REPORT = {titulo: "Desempenho por classe", igreja: "Igreja São João", gerado_em: "2026-12-24T12:00:00.000Z", gerado_em_texto: "24/12/2026 09:00",
 filtros: [["Classe", "Adultos & Jovens"]], indicadores: [["Média geral (%)", 63.33], ["Taxa de participação (%)", "Sem dados"]],
 tabelas: [{titulo: "Classes", colunas: ["Classe", "Média (%)"], linhas: [["Adultos <A>", 55], ["Jovens \"J\"", 80.5]]}], notas: ["Ação e coração"]};

test("PDF gerado no Worker: estrutura válida, acentos em WinAnsi e mesmos valores do relatório", () => {
 const bytes = buildPdf(REPORT);
 const text = Buffer.from(bytes).toString("latin1");
 assert.ok(text.startsWith("%PDF-1.4")); assert.ok(text.trimEnd().endsWith("%%EOF"));
 const xref = Number(text.match(/startxref\n(\d+)/)[1]);
 assert.equal(text.slice(xref, xref + 4), "xref", "tabela xref no deslocamento declarado");
 assert.doesNotMatch(text, /\/JavaScript|\/JS|\/OpenAction|\/Launch|\/EmbeddedFile/, "nenhum conteúdo ativo no PDF");
 const extracted = pdfText(bytes);
 for (const s of ["Desempenho por classe", "Igreja São João", "Adultos & Jovens", "63,33", "Sem dados", "Adultos <A>", "Jovens \"J\"", "80,5", "Ação e coração"]) assert.ok(extracted.includes(s), "texto ausente no PDF: " + s);
 // Muitas linhas geram várias páginas.
 const big = buildPdf({...REPORT, tabelas: [{titulo: "Alunos", colunas: ["Aluno", "Média"], linhas: Array.from({length: 400}, (_, i) => ["Aluno " + i, i % 100])}]});
 const pages = Buffer.from(big).toString("latin1").match(/\/Type \/Page\b/g).length;
 assert.ok(pages >= 5, "paginação do PDF: " + pages);
 assert.ok(pdfText(big).includes("Aluno 399"));
});

// Leitor mínimo de ZIP (entradas armazenadas ou deflate) para conferir o XLSX gerado.
function unzip(bytes) {
 const buf = Buffer.from(bytes), files = {};
 let p = 0;
 while (buf.readUInt32LE(p) === 0x04034b50) {
  const method = buf.readUInt16LE(p + 8), crc = buf.readUInt32LE(p + 14), size = buf.readUInt32LE(p + 18), nlen = buf.readUInt16LE(p + 26), xlen = buf.readUInt16LE(p + 28);
  const name = buf.subarray(p + 30, p + 30 + nlen).toString("utf8");
  const raw = buf.subarray(p + 30 + nlen + xlen, p + 30 + nlen + xlen + size);
  const data = method === 0 ? raw : inflateRawSync(raw);
  assert.equal(crc32(data), crc, "CRC32 da entrada " + name);
  files[name] = data.toString("utf8");
  p += 30 + nlen + xlen + size;
 }
 assert.equal(buf.readUInt32LE(buf.length - 22), 0x06054b50, "fim do diretório central");
 return files;
}

test("XLSX gerado no Worker: pacote OOXML válido, números como números e textos escapados", () => {
 const files = unzip(buildXlsx(REPORT));
 for (const f of ["[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/worksheets/sheet1.xml", "xl/worksheets/sheet2.xml"]) assert.ok(files[f], "parte ausente: " + f);
 assert.match(files["xl/workbook.xml"], /<sheet name="Resumo"[^>]*\/><sheet name="Classes"/);
 const s1 = files["xl/worksheets/sheet1.xml"], s2 = files["xl/worksheets/sheet2.xml"];
 assert.match(s1, /Igreja São João/); assert.match(s1, /Adultos &amp; Jovens/); assert.match(s1, /<v>63.33<\/v>/); assert.match(s1, /Sem dados/);
 assert.match(s2, /Adultos &lt;A&gt;/); assert.match(s2, /Jovens &quot;J&quot;/); assert.match(s2, /<c r="B3"><v>80.5<\/v><\/c>/);
 assert.doesNotMatch(Object.keys(files).join(","), /vbaProject|macro|\.bin/i, "sem macros");
});
