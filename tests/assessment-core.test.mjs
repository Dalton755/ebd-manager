import test from "node:test";
import assert from "node:assert/strict";
import {capabilities, menuFor, validateSettings, validateClassIds, canEdit, studentView, changedFields} from "../worker/assessment-core.mjs";

test("menu e capacidades por perfil", () => {
 const keys = perfil => menuFor(perfil).map(i => i.chave);
 assert.deepEqual(keys("ADMIN"), ["nova","importar","banco","disponiveis","calendario","andamento","correcoes","resultados","analises","ranking","notificacoes","automacoes","historico"]);
 assert.deepEqual(keys("PROFESSOR"), keys("ADMIN").filter(k => k !== "automacoes"));
 assert.deepEqual(keys("ALUNO"), ["disponiveis","calendario","andamento","resultados","ranking","notificacoes","historico"]);
 assert.deepEqual(keys("PASTOR"), []);
 assert.equal(capabilities("ALUNO").criar, false);
 assert.equal(capabilities("ALUNO").responder, true);
 assert.equal(capabilities("PROFESSOR").exportar, false);
 assert.equal(capabilities("SUPERINTENDENTE").exportar, true);
 assert.equal(capabilities("SECRETARIO").acesso, false);
 assert.equal(capabilities(undefined).acesso, false);
});

test("validação de configurações aplica padrões e normaliza datas", () => {
 const r = validateSettings({titulo: "  Prova do trimestre  ", libera_em: "2026-12-20T10:00:00-03:00", encerra_em: "2026-12-20T12:00:00-03:00"});
 assert.equal(r.errors, undefined);
 assert.equal(r.data.titulo, "Prova do trimestre");
 assert.equal(r.data.libera_em, "2026-12-20T13:00:00.000Z");
 assert.equal(r.data.tentativas_max, 1);
 assert.equal(r.data.permite_biblia, 1);
});

test("validação rejeita valores inválidos", () => {
 const bad = body => validateSettings({titulo: "Prova", ...body}).errors;
 assert.ok(validateSettings({titulo: "ab"}).errors);
 assert.ok(bad({tentativas_max: 0}));
 assert.ok(bad({tentativas_max: 1.5}));
 assert.ok(bad({duracao_minutos: 601}));
 assert.ok(bad({nota_minima: 11, pontuacao_maxima: 10}));
 assert.ok(bad({modo_liberacao: "AGENDADA"}));
 assert.ok(bad({libera_em: "2026-12-20T10:00:00Z", encerra_em: "2026-12-20T09:00:00Z"}));
 assert.ok(bad({libera_em: "amanhã"}));
 assert.ok(bad({exibicao_resultado: "SEMPRE"}));
 assert.ok(bad({embaralhar_questoes: "sim"}));
 assert.ok(bad({trimestre_id: "1 OR 1=1"}));
 assert.ok(validateSettings(null).errors);
 assert.ok(validateSettings([]).errors);
});

test("atualização parcial preserva valores atuais", () => {
 const current = validateSettings({titulo: "Original", duracao_minutos: 45, permite_biblia: false}).data;
 const r = validateSettings({titulo: "Novo"}, current);
 assert.equal(r.data.duracao_minutos, 45);
 assert.equal(r.data.permite_biblia, 0);
 assert.deepEqual(changedFields(current, r.data), ["titulo"]);
});

test("validação de classes", () => {
 assert.ok(validateClassIds([]).errors);
 assert.ok(validateClassIds("x").errors);
 assert.ok(validateClassIds(["com espaco"]).errors);
 assert.ok(validateClassIds(["x' OR 1=1 --"]).errors);
 assert.deepEqual(validateClassIds(["classe-hml-jovens"]).ids, ["classe-hml-jovens"]);
 const id = "11111111-1111-4111-8111-111111111111";
 assert.deepEqual(validateClassIds([id, id]).ids, [id]);
});

test("professor só edita o que criou dentro das próprias classes", () => {
 const prof = {id: "p1", perfil: "PROFESSOR"};
 const scope = new Set(["c1"]);
 assert.equal(canEdit(prof, {criado_por: "p1"}, ["c1"], scope), true);
 assert.equal(canEdit(prof, {criado_por: "p1"}, ["c1", "c2"], scope), false);
 assert.equal(canEdit(prof, {criado_por: "p2"}, ["c1"], scope), false);
 assert.equal(canEdit({id: "s", perfil: "SUPERINTENDENTE"}, {criado_por: "p2"}, ["c9"], new Set()), true);
 assert.equal(canEdit({id: "a", perfil: "ALUNO"}, {criado_por: "a"}, [], new Set()), false);
});

test("visão do aluno não expõe dados internos", () => {
 const view = studentView({id: "1", titulo: "T", criado_por: "p1", atualizado_por: "p1", chave_idempotencia: "k", operacao_id: "o", versao: 3, permite_biblia: 1, criador_nome: "Prof"});
 for (const k of ["criado_por", "atualizado_por", "chave_idempotencia", "operacao_id", "versao"]) assert.equal(Object.hasOwn(view, k), false, k);
 assert.equal(view.professor, "Prof");
 assert.equal(view.permite_biblia, true);
});
