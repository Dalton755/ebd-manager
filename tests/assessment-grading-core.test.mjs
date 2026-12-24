// Missão 06: regras puras de correção, notas, política de tentativas, divulgação e anulação.
import test from "node:test";
import assert from "node:assert/strict";
import {
 gradeQuestion, normalizeText, manualScore, summarize, applyPolicy, annulItem, releaseMode, releaseReached,
 studentVisibility, validateReleaseSettings, simulateAnnulment
} from "../worker/assessment-grading-core.mjs";

const alt = (id, correta = 0) => ({id, texto: id.toUpperCase(), correta});
const UNICA = {id: "q1", tipo: "MULTIPLA_UMA", pontuacao: 2, alternativas: [alt("a", 1), alt("b"), alt("c")]};
const VF = {id: "q2", tipo: "VERDADEIRO_FALSO", pontuacao: 1.5, alternativas: [alt("v"), alt("f", 1)]};
const VARIAS = {id: "q3", tipo: "MULTIPLA_VARIAS", pontuacao: 3, correcao_modo: "INTEGRAL", alternativas: [alt("a", 1), alt("b", 1), alt("c", 1), alt("d")]};
const PROP = {...VARIAS, id: "q4", correcao_modo: "PROPORCIONAL"};
const LAC = {id: "q5", tipo: "LACUNAS", pontuacao: 2, correcao_modo: "INTEGRAL", lacunas: {respostas: [["Jerusalém", "Sião"], ["Davi"]], diferenciar_maiusculas: false, diferenciar_acentos: false}};
const DISC = {id: "q6", tipo: "DISCURSIVA", pontuacao: 1.5};

test("correção dos cinco tipos de questão pelo gabarito do snapshot", () => {
 assert.deepEqual(gradeQuestion(UNICA, "a"), {maximo_cent: 200, pontuacao_cent: 200, situacao: "CORRETA", fracao: 1});
 assert.equal(gradeQuestion(UNICA, "b").situacao, "INCORRETA");
 assert.equal(gradeQuestion(UNICA, "b").pontuacao_cent, 0);
 assert.equal(gradeQuestion(VF, "f").pontuacao_cent, 150);
 assert.equal(gradeQuestion(VF, "v").pontuacao_cent, 0);
 assert.equal(gradeQuestion(VARIAS, ["a", "b", "c"]).situacao, "CORRETA");
 assert.equal(gradeQuestion(VARIAS, ["a", "b"]).pontuacao_cent, 0, "integral exige o conjunto exato");
 assert.equal(gradeQuestion(VARIAS, ["a", "b", "c", "d"]).pontuacao_cent, 0);
 assert.equal(gradeQuestion(LAC, ["  jerusalem ", "DAVI"]).situacao, "CORRETA", "espaços, maiúsculas e acentos normalizados");
 assert.equal(gradeQuestion(LAC, ["Sião", "Davi"]).situacao, "CORRETA", "resposta alternativa cadastrada");
 assert.equal(gradeQuestion(LAC, ["Belém", "Davi"]).pontuacao_cent, 0, "lacunas integrais: todas precisam estar corretas");
 const strict = {...LAC, lacunas: {...LAC.lacunas, diferenciar_maiusculas: true, diferenciar_acentos: true}};
 assert.equal(gradeQuestion(strict, ["jerusalém", "Davi"]).pontuacao_cent, 0, "diferencia maiúsculas quando configurado");
 assert.equal(gradeQuestion(strict, ["Jerusalem", "Davi"]).pontuacao_cent, 0, "diferencia acentos quando configurado");
 assert.equal(gradeQuestion(strict, ["Jerusalém  ", "Davi"]).pontuacao_cent, 200, "espaços são sempre normalizados");
 assert.deepEqual(gradeQuestion(DISC, "Resposta do aluno"), {maximo_cent: 150, pontuacao_cent: null, situacao: "PENDENTE", fracao: null}, "discursiva nunca é corrigida automaticamente");
 assert.equal(normalizeText("  Ação   Graça ", {}), "acao graca");
});

test("pontuação parcial em múltipla escolha e lacunas proporcionais", () => {
 assert.equal(gradeQuestion(PROP, ["a", "b"]).pontuacao_cent, 200, "2 de 3 corretas");
 assert.equal(gradeQuestion(PROP, ["a", "b"]).situacao, "PARCIAL");
 assert.equal(gradeQuestion(PROP, ["a", "d"]).pontuacao_cent, 0, "acerto anulado por erro");
 assert.equal(gradeQuestion(PROP, ["a", "b", "d"]).pontuacao_cent, 100);
 assert.equal(gradeQuestion(PROP, ["d"]).pontuacao_cent, 0, "nunca negativa");
 assert.equal(gradeQuestion(PROP, ["a", "b", "c"]).pontuacao_cent, 300, "nunca acima do máximo");
 const third = {...PROP, pontuacao: 1};
 assert.equal(gradeQuestion(third, ["a"]).pontuacao_cent, 33, "arredondamento em centésimos");
 const lacProp = {...LAC, correcao_modo: "PROPORCIONAL"};
 assert.equal(gradeQuestion(lacProp, ["Belém", "Davi"]).pontuacao_cent, 100);
});

test("respostas em branco recebem zero, inclusive discursivas", () => {
 for (const [q, blank] of [[UNICA, null], [VARIAS, []], [LAC, ["", "  "]], [DISC, "   "], [VF, undefined]]) {
  const g = gradeQuestion(q, blank);
  assert.equal(g.pontuacao_cent, 0); assert.equal(g.situacao, "EM_BRANCO");
 }
});

test("correção discursiva manual: limites, casas decimais e situação", () => {
 assert.deepEqual(manualScore(1.25, 150), {cents: 125, situacao: "PARCIAL"});
 assert.equal(manualScore(1.5, 150).situacao, "CORRETA");
 assert.equal(manualScore(0, 150).situacao, "INCORRETA");
 assert.match(manualScore(1.6, 150).error, /superar/);
 assert.match(manualScore(-0.5, 150).error, /negativa/);
 assert.match(manualScore(1.255, 150).error, /duas casas/);
 assert.match(manualScore("1", 150).error, /Informe/);
});

const item = (questao_id, maximo_cent, pontuacao_cent, situacao) => ({questao_id, maximo_cent, pontuacao_cent, situacao, considerada: 1});

test("cálculo de nota, aproveitamento e arredondamento; aprovação e desempenho abaixo da mínima", () => {
 const items = [item("a", 300, 300, "CORRETA"), item("b", 300, 100, "PARCIAL"), item("c", 300, 0, "INCORRETA"), item("d", 100, 0, "EM_BRANCO")];
 const s = summarize(items, {escala: 10, nota_minima: 6});
 assert.equal(s.pontuacao_maxima_cent, 1000); assert.equal(s.pontuacao_cent, 400); assert.equal(s.nota_cent, 400); assert.equal(s.percentual_cent, 4000);
 assert.deepEqual([s.acertos, s.erros, s.parciais, s.nao_respondidas, s.pendentes], [1, 1, 1, 1, 0]);
 assert.equal(s.aprovado, 0, "abaixo da nota mínima");
 const third = summarize([item("a", 300, 100, "PARCIAL")], {escala: 10, nota_minima: 3.33});
 assert.equal(third.nota_cent, 333, "10 × 1/3 = 3,33"); assert.equal(third.percentual_cent, 3333); assert.equal(third.aprovado, 1, "nota igual à mínima aprova");
 const half = summarize([item("a", 200, 1, "PARCIAL")], {escala: 10, nota_minima: 0});
 assert.equal(half.nota_cent, 5, "0,005 × 10 arredonda para 0,05");
 const pending = summarize([...items, item("e", 200, null, "PENDENTE")], {escala: 12, nota_minima: 6});
 assert.equal(pending.completa, false); assert.equal(pending.aprovado, null, "nota provisória não define aprovação");
});

test("múltiplas tentativas: maior nota, última tentativa e média", () => {
 const at = (id, numero, nota, completa = true) => ({id, numero, nota_cent: nota, percentual_cent: nota * 10, pontuacao_cent: nota, pontuacao_maxima_cent: 1000, completa});
 const list = [at("t1", 1, 700), at("t2", 2, 500), at("t3", 3, 650)];
 assert.equal(applyPolicy(list, "MAIOR", 6).tentativa_id, "t1");
 assert.equal(applyPolicy(list, "MAIOR", 6).aprovado, 1);
 assert.equal(applyPolicy(list, "ULTIMA", 6).nota_cent, 650);
 const media = applyPolicy(list, "MEDIA", 6.2);
 assert.equal(media.nota_cent, 617); assert.equal(media.aprovado, 0); assert.equal(media.tentativas, 3);
 assert.equal(applyPolicy([at("t1", 1, 700), at("t2", 2, 300, false)], "MAIOR", 6).status, "PARCIAL", "tentativa pendente impede resultado final");
 assert.equal(applyPolicy([at("t1", 1, 700, false), at("t2", 2, 300)], "ULTIMA", 6).status, "FINAL", "na última tentativa, só ela importa");
 assert.equal(applyPolicy([], "MAIOR", 6), null);
});

test("anulação: pontuação integral ou questão desconsiderada com recálculo proporcional e simulação", () => {
 const items = [item("a", 500, 500, "CORRETA"), item("b", 500, 0, "INCORRETA")];
 const settings = {escala: 10, nota_minima: 6};
 assert.equal(summarize(items, settings).nota_cent, 500);
 assert.equal(summarize(items.map(i => i.questao_id === "b" ? annulItem(i, "PONTUACAO_INTEGRAL") : i), settings).nota_cent, 1000);
 const dis = summarize(items.map(i => i.questao_id === "b" ? annulItem(i, "DESCONSIDERAR") : i), settings);
 assert.equal(dis.nota_cent, 1000, "somente a questão válida conta: 5/5 → 10"); assert.equal(dis.pontuacao_maxima_cent, 500); assert.equal(dis.anuladas, 1);
 const sim = simulateAnnulment([{tentativa: "t", items}], "b", "DESCONSIDERAR", settings);
 assert.equal(sim[0].antes.aprovado, 0); assert.equal(sim[0].depois.aprovado, 1);
 assert.equal(items[1].situacao, "INCORRETA", "a simulação não altera os itens originais");
});

test("divulgação automática, manual e agendada; visibilidade e proteção do gabarito", () => {
 const now = "2026-12-24T12:00:00.000Z";
 const base = {status: "LIBERADA", encerra_em: "2026-12-30T00:00:00.000Z", exibir_nota: 1, exibir_respostas: 1, exibir_comentarios: 1, exibir_respostas_aluno: 1, exibir_explicacoes: 1, exibir_referencias: 1, exibir_situacao: 1};
 assert.equal(releaseMode({exibicao_resultado: "IMEDIATA"}), "AUTOMATICA");
 assert.equal(releaseMode({exibicao_resultado: "APOS_ENCERRAMENTO"}), "AGENDADA");
 assert.equal(releaseMode({exibicao_resultado: "MANUAL", divulgacao_modo: "AUTOMATICA"}), "AUTOMATICA");
 const final = {status: "FINAL"};
 const auto = {...base, divulgacao_modo: "AUTOMATICA"};
 assert.equal(studentVisibility(auto, final, now).divulgado, true);
 assert.equal(studentVisibility(auto, {status: "PARCIAL"}, now).divulgado, false, "correção incompleta não é divulgada");
 assert.equal(studentVisibility(auto, final, now).gabarito, false, "gabarito só após o encerramento");
 assert.equal(studentVisibility(auto, final, now).explicacoes, false);
 assert.equal(studentVisibility({...auto, status: "ENCERRADA"}, final, now).gabarito, true);
 const manual = {...base, divulgacao_modo: "MANUAL"};
 assert.equal(releaseReached(manual, now), false);
 assert.equal(releaseReached({...manual, resultado_publicado_em: now}, now), true);
 const scheduled = {...base, divulgacao_modo: "AGENDADA", divulgacao_em: "2026-12-25T00:00:00.000Z"};
 assert.equal(releaseReached(scheduled, now), false);
 assert.equal(releaseReached(scheduled, "2026-12-25T00:00:00.000Z"), true, "horário do servidor decide");
 assert.equal(releaseReached({...auto, cancelada_em: now}, now), false, "cancelada nunca divulga");
 const hidden = studentVisibility({...auto, status: "ENCERRADA", exibir_nota: 0, exibir_respostas: 0, exibir_situacao: 0, exibir_comentarios: 0}, final, now);
 assert.deepEqual([hidden.nota, hidden.gabarito, hidden.situacao, hidden.feedback, hidden.respostas_aluno], [false, false, false, false, true]);
 assert.ok(validateReleaseSettings({divulgacao_modo: "AGENDADA", divulgacao_em: null}, {encerra_em: null}).errors);
 assert.equal(validateReleaseSettings({divulgacao_modo: "AGENDADA", divulgacao_em: "2026-12-25T10:00:00-03:00"}, {}).data.divulgacao_em, "2026-12-25T13:00:00.000Z");
 assert.ok(validateReleaseSettings({divulgacao_modo: "OUTRO"}, {}).errors);
 assert.ok(validateReleaseSettings({exibir_nota: "sim"}, {divulgacao_modo: "MANUAL"}).errors);
});
