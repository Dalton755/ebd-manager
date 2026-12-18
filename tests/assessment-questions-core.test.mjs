import test from "node:test";
import assert from "node:assert/strict";
import {validateQuestion, questionIssues, distributePoints, assessmentSummary, questionManagerView, questionStudentView, countBlanks} from "../worker/assessment-questions-core.mjs";

const alts = (...flags) => flags.map((correta, i) => ({texto: "Alternativa " + i, correta}));

test("valida os cinco tipos de questão", () => {
 const mc = validateQuestion({tipo: "MULTIPLA_UMA", enunciado: "Quem construiu a arca?", pontuacao: 2, alternativas: alts(true, false, false)});
 assert.equal(mc.data.alternativas.filter(a => a.correta).length, 1);
 const mr = validateQuestion({tipo: "MULTIPLA_VARIAS", enunciado: "Quais são evangelhos?", alternativas: alts(true, true, false), correcao_modo: "PROPORCIONAL"});
 assert.equal(mr.data.correcao_modo, "PROPORCIONAL");
 const vf = validateQuestion({tipo: "VERDADEIRO_FALSO", enunciado: "Davi foi rei.", alternativas: [{texto: "x", correta: true}, {correta: false}]});
 assert.deepEqual(vf.data.alternativas, [{texto: "Verdadeiro", correta: 1}, {texto: "Falso", correta: 0}], "textos fixos");
 const disc = validateQuestion({tipo: "DISCURSIVA", enunciado: "Explique a graça.", resposta_esperada: "Favor imerecido", criterios_correcao: "Cita Ef 2:8", alternativas: alts(true)});
 assert.equal(disc.data.alternativas.length, 0, "discursiva não guarda alternativas");
 assert.equal(disc.data.criterios_correcao, "Cita Ef 2:8");
 const lac = validateQuestion({tipo: "LACUNAS", enunciado: "Jesus nasceu em ___, na Judeia.", lacunas: {respostas: [["Belém", "belem", "Belém"]], diferenciar_acentos: false}});
 assert.deepEqual(lac.data.lacunas, {respostas: [["Belém", "belem"]], diferenciar_maiusculas: false, diferenciar_acentos: false});
 assert.equal(validateQuestion({tipo: "MULTIPLA_VARIAS", enunciado: "x", alternativas: alts(true, false)}).data.correcao_modo, "INTEGRAL");
 assert.equal(validateQuestion({tipo: "DISCURSIVA", enunciado: "x", correcao_modo: "PROPORCIONAL"}).data.correcao_modo, "INTEGRAL");
});

test("rejeita dados estruturalmente inválidos", () => {
 assert.ok(validateQuestion({tipo: "OUTRO", enunciado: "x"}).errors);
 assert.ok(validateQuestion({tipo: "DISCURSIVA", enunciado: "  "}).errors);
 assert.ok(validateQuestion({tipo: "DISCURSIVA", enunciado: "x", pontuacao: -1}).errors);
 assert.ok(validateQuestion({tipo: "DISCURSIVA", enunciado: "x", pontuacao: 1001}).errors);
 assert.ok(validateQuestion({tipo: "DISCURSIVA", enunciado: "x", pontuacao: "5"}).errors);
 assert.ok(validateQuestion({tipo: "MULTIPLA_UMA", enunciado: "x", alternativas: alts(true, true)}).errors, "duas corretas na escolha única");
 assert.ok(validateQuestion({tipo: "VERDADEIRO_FALSO", enunciado: "x", alternativas: [{correta: true}, {correta: true}]}).errors);
 assert.ok(validateQuestion({tipo: "MULTIPLA_UMA", enunciado: "x", alternativas: [{texto: "A", correta: true}, {texto: "a"}]}).errors, "alternativas repetidas");
 assert.ok(validateQuestion({tipo: "MULTIPLA_UMA", enunciado: "x", alternativas: [{texto: "", correta: true}]}).errors);
 assert.ok(validateQuestion({tipo: "MULTIPLA_UMA", enunciado: "x", alternativas: alts(...Array(11).fill(false))}).errors);
 assert.ok(validateQuestion({tipo: "LACUNAS", enunciado: "___"}).errors);
 assert.ok(validateQuestion({tipo: "DISCURSIVA", enunciado: "x", dificuldade: "EXTREMA"}).errors);
 assert.ok(validateQuestion({tipo: "DISCURSIVA", enunciado: "x", categoria: "c".repeat(81)}).errors);
 assert.equal(validateQuestion({tipo: "DISCURSIVA", enunciado: "x", pontuacao: 1.236}).data.pontuacao, 1.24, "arredonda para centésimos");
});

test("pendências permitem salvar rascunho incompleto mas sinalizam o problema", () => {
 const sem = validateQuestion({tipo: "MULTIPLA_UMA", enunciado: "x", alternativas: alts(false)}).data;
 assert.deepEqual(questionIssues(sem), ["Cadastre pelo menos duas alternativas.", "Marque a resposta correta."]);
 const vf = validateQuestion({tipo: "VERDADEIRO_FALSO", enunciado: "x"}).data;
 assert.deepEqual(questionIssues(vf), ["Indique se a afirmação é verdadeira ou falsa."]);
 const lac = validateQuestion({tipo: "LACUNAS", enunciado: "___ e ___", lacunas: {respostas: [["a"]]}}).data;
 assert.match(questionIssues(lac)[0], /2 lacuna/);
 assert.deepEqual(questionIssues({...validateQuestion({tipo: "DISCURSIVA", enunciado: "x"}).data, pontuacao: 0}), ["Pontuação zerada."]);
 assert.equal(countBlanks("a ___ b _____ c __"), 2);
});

test("distribuição automática trata arredondamentos e fecha a soma exata", () => {
 assert.deepEqual(distributePoints(100, 10), Array(10).fill(10));
 assert.deepEqual(distributePoints(10, 3), [3.34, 3.33, 3.33]);
 assert.deepEqual(distributePoints(1, 7).reduce((s, v) => s + Math.round(v * 100), 0), 100);
 assert.deepEqual(distributePoints(10, 0), []);
 const s = assessmentSummary(10, [{tipo: "DISCURSIVA", enunciado: "x", pontuacao: 4, alternativas: []}]);
 assert.equal(s.pontuacao_restante, 6);
 assert.equal(s.completa, false);
 assert.equal(assessmentSummary(10, [{tipo: "DISCURSIVA", enunciado: "x", pontuacao: 10, alternativas: []}]).completa, true);
 assert.match(assessmentSummary(10, [{tipo: "DISCURSIVA", enunciado: "x", pontuacao: 12, alternativas: []}]).pendencias[0], /ultrapassa/);
});

test("visão do aluno não contém gabarito", () => {
 const row = {id: "q1", tipo: "LACUNAS", enunciado: "Em ___", pontuacao: 1, obrigatoria: 1, lacunas_json: JSON.stringify({respostas: [["Belém"]]}), explicacao: "Mq 5:2", resposta_esperada: "x", criterios_correcao: "y", ordem: 0, versao: 1};
 const view = questionStudentView(questionManagerView(row, [{id: "a", texto: "A", correta: 1, ordem: 0}]));
 const json = JSON.stringify(view);
 for (const secret of ["Belém", "correta", "Mq 5:2", "resposta_esperada", "criterios", "explicacao"]) assert.ok(!json.includes(secret), "vazou: " + secret);
 assert.equal(view.lacunas, 1);
});
