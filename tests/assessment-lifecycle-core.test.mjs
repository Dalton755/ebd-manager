// Missão 04: regras puras do ciclo de vida e conversão de fuso horário.
import test from "node:test";
import assert from "node:assert/strict";
import {situacao, acoes, scheduleIssues, publicationIssues, isValidTimeZone, buildSnapshot} from "../worker/assessment-lifecycle-core.mjs";
import {zonedInputToUtc, utcToZonedInput, dayKey, zoneLabel} from "../src/modules/assessments/timezone.ts";

const NOW = "2026-12-19T12:00:00.000Z";
const at = min => new Date(Date.parse(NOW) + min * 60000).toISOString();

test("situação efetiva calculada com o horário do servidor", () => {
 assert.equal(situacao({status: "RASCUNHO"}, NOW), "RASCUNHO");
 assert.equal(situacao({status: "AGENDADA", libera_em: at(10)}, NOW), "AGENDADA");
 assert.equal(situacao({status: "AGENDADA", libera_em: at(-10)}, NOW), "DISPONIVEL", "liberação vencida vale mesmo antes da gravação");
 assert.equal(situacao({status: "AGENDADA", libera_em: at(-10), encerra_em: at(-1)}, NOW), "ENCERRADA");
 assert.equal(situacao({status: "LIBERADA", encerra_em: at(5)}, NOW), "DISPONIVEL");
 assert.equal(situacao({status: "LIBERADA", encerra_em: at(-5)}, NOW), "ENCERRADA");
 assert.equal(situacao({status: "LIBERADA", encerra_em: null}, NOW), "DISPONIVEL", "encerramento manual");
 assert.equal(situacao({status: "ENCERRADA", cancelada_em: NOW}, NOW), "CANCELADA");
 assert.equal(situacao({status: "ARQUIVADA", cancelada_em: NOW}, NOW), "ARQUIVADA");
 assert.deepEqual(acoes("DISPONIVEL", true), ["reagendar", "encerrar", "cancelar", "duplicar", "historico"]);
 assert.deepEqual(acoes("RASCUNHO", false), ["historico"]);
});

test("validação de datas de publicação e reagendamento", () => {
 assert.deepEqual(scheduleIssues({modo: "IMEDIATA", libera_em: NOW, encerra_em: null, duracao_minutos: 30}, NOW), []);
 assert.deepEqual(scheduleIssues({modo: "AGENDADA", libera_em: at(60), encerra_em: at(120), duracao_minutos: 30}, NOW), []);
 assert.match(scheduleIssues({modo: "AGENDADA", libera_em: at(-1), encerra_em: null}, NOW)[0], /futuro/);
 assert.match(scheduleIssues({modo: "AGENDADA", libera_em: at(60), encerra_em: at(30)}, NOW)[0], /posterior/);
 assert.match(scheduleIssues({modo: "IMEDIATA", libera_em: NOW, encerra_em: at(20), duracao_minutos: 30}, NOW)[0], /menor que a duração/);
 assert.match(scheduleIssues({modo: "AGENDADA", libera_em: at(60 * 24 * 400)}, NOW)[0], /um ano/);
 assert.match(scheduleIssues({modo: "AGENDADA", libera_em: "ontem"}, NOW)[0], /válid/);
});

test("pendências de publicação trazem seção e orientação", () => {
 const row = {status: "RASCUNHO", nota_minima: 6, pontuacao_maxima: 10, modo_liberacao: "MANUAL", encerra_em: null, duracao_minutos: 30, permite_voltar: 1, permite_revisar: 1, exibir_respostas: 0, exibir_ranking: 0, exibicao_resultado: "APOS_ENCERRAMENTO", tentativas_max: 1};
 const ok = publicationIssues({row, summary: {pontuacao_restante: 0}, questions: [{tipo: "DISCURSIVA", pendencias: []}], eligible: 3, authorized: true, now: NOW});
 assert.deepEqual(ok, []);
 const bad = publicationIssues({row: {...row, status: "AGENDADA"}, summary: {pontuacao_restante: 2}, questions: [{tipo: "VERDADEIRO_FALSO", pendencias: ["Indique se a afirmação é verdadeira ou falsa."]}], eligible: 0, authorized: false, now: NOW});
 assert.deepEqual(bad.map(p => p.codigo), ["sem_permissao", "situacao", "sem_gabarito", "pontuacao", "sem_participantes"]);
 for (const p of bad) { assert.ok(p.mensagem && p.orientacao && p.secao, JSON.stringify(p)); }
});

test("versão publicada guarda enunciados, alternativas, gabarito, pontuação, referências e critérios", () => {
 const q = {id: "q1", origem_questao_id: null, tipo: "MULTIPLA_UMA", enunciado: "E", pontuacao: 10, obrigatoria: true, referencia_biblica: "Jo 3:16", explicacao: "x", correcao_modo: "INTEGRAL", resposta_esperada: null, criterios_correcao: "c", lacunas: null, alternativas: [{id: "a", texto: "A", correta: true, ordem: 0}]};
 const s = buildSnapshot({titulo: "T", tentativas_max: 1, pontuacao_maxima: 10}, {classes: [{id: "c1"}], participantes: [], questions: [q], schedule: {modo: "IMEDIATA", libera_em: NOW, encerra_em: null}, eligible: 4});
 assert.equal(s.questoes[0].alternativas[0].correta, true);
 assert.equal(s.questoes[0].referencia_biblica, "Jo 3:16");
 assert.equal(s.questoes[0].criterios_correcao, "c");
 assert.deepEqual(s.configuracao.classes, ["c1"]);
 assert.equal(s.configuracao.alunos_elegiveis, 4);
});

test("fuso horário da igreja: São Paulo (UTC−3), Manaus (UTC−4), horário de verão e validação", () => {
 assert.equal(zonedInputToUtc("2026-12-20T19:30", "America/Sao_Paulo"), "2026-12-20T22:30:00.000Z");
 assert.equal(utcToZonedInput("2026-12-20T22:30:00.000Z", "America/Sao_Paulo"), "2026-12-20T19:30");
 assert.equal(zonedInputToUtc("2026-12-20T19:30", "America/Manaus"), "2026-12-20T23:30:00.000Z");
 assert.equal(zonedInputToUtc("2026-07-01T09:00", "America/New_York"), "2026-07-01T13:00:00.000Z", "horário de verão (UTC−4)");
 assert.equal(zonedInputToUtc("2026-01-15T09:00", "America/New_York"), "2026-01-15T14:00:00.000Z", "horário padrão (UTC−5)");
 assert.equal(dayKey("2026-12-21T02:00:00.000Z", "America/Sao_Paulo"), "2026-12-20", "23h em Brasília ainda é dia 20");
 assert.equal(zonedInputToUtc("", "America/Sao_Paulo"), null);
 assert.match(zoneLabel("America/Sao_Paulo"), /Brasília \(UTC−3\)/);
 for (const tz of ["America/Sao_Paulo", "America/Manaus", "UTC", "America/Argentina/Buenos_Aires"]) assert.ok(isValidTimeZone(tz), tz);
 for (const tz of ["Marte/Olimpo", "", "America/Sao_Paulo; DROP", 5]) assert.ok(!isValidTimeZone(tz), String(tz));
});
