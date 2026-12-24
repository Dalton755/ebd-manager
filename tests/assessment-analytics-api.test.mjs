// Missão 07: inteligência pedagógica pela API completa (indicadores, filtros, classes, perfil individual, questões,
// ranking, exportações, integridade, permissões, isolamento, privacidade e volume).
import test from "node:test";
import assert from "node:assert/strict";
import {inflateRawSync} from "node:zlib";
import {setup, newAssessment, C1, C2, CB, TRI, IG_A, IG_B} from "./helpers/assessment-fixture.mjs";
import {addStudent, addAssessment, addResult, addOpenAttempt, nid} from "./helpers/analytics-seed.mjs";
import {pdfText} from "../worker/report-files.mjs";

const AN = "/api/avaliacoes/analises/";
const A = id => "/api/avaliacoes/" + id;
const later = minutes => new Date(Date.now() + minutes * 60000).toISOString();
// Missão 08: o ranking passou a vir desabilitado para igrejas sem configuração. Estes cenários representam uma igreja
// que já havia habilitado o ranking (configuração existente, preservada pela migration 0021).
const enableRanking = db => db.prepare("INSERT INTO avaliacao_configuracoes(igreja_id,ranking_habilitado,updated_at) VALUES (?,1,'x') ON CONFLICT(igreja_id) DO UPDATE SET ranking_habilitado=1").run(IG_A);

// Base conhecida, calculada à mão (ver comentários dos valores esperados).
async function base() {
 const env = await setup();
 const {db, call, ids} = env;
 assert.equal((await call("adminA", "GET", "/api/avaliacoes/escopo")).status, 200); // cria o esquema
 enableRanking(db);
 const s3 = addStudent(db, {classe: C1, nome: "Carla"}), s4 = addStudent(db, {classe: C1, nome: "Davi"}), s5 = addStudent(db, {classe: C2, nome: "Elisa"});
 const q = [{tipo: "MULTIPLA_UMA", referencia_biblica: "Gênesis 6:14", alternativas: [{correta: true, texto: "Noé"}, {texto: "Moisés"}]}, {tipo: "VERDADEIRO_FALSO", referencia_biblica: "Gênesis 7:1", alternativas: [{correta: true, texto: "Verdadeiro"}, {texto: "Falso"}]}, {tipo: "DISCURSIVA", referencia_biblica: "Êxodo 3:2"}];
 const a1 = addAssessment(db, {titulo: "Prova de outubro", classes: [C1, C2], autor: ids.prof1, trimestre_id: TRI, liberada_em: "2026-10-05T12:00:00.000Z", encerra_em: "2026-10-06T12:00:00.000Z", questions: q, exibir_ranking: 1});
 const a2 = addAssessment(db, {titulo: "Prova de novembro", classes: [C1], autor: ids.prof1, trimestre_id: TRI, liberada_em: "2026-11-10T12:00:00.000Z", encerra_em: "2026-11-11T12:00:00.000Z", questions: q});
 const a3 = addAssessment(db, {titulo: "Prova cancelada", classes: [C1], autor: ids.prof1, liberada_em: "2026-11-15T12:00:00.000Z", cancelada: true, questions: q});
 const a4 = addAssessment(db, {titulo: "Prova aberta", classes: [C2], autor: ids.prof2, status: "LIBERADA", liberada_em: "2026-12-01T12:00:00.000Z", encerra_em: later(600), questions: q});
 const it = (a, sits) => sits.map((s, i) => ({questao: a.questions[i], situacao: s, max: 2, pts: s === "CORRETA" ? 2 : s === "PARCIAL" ? 1 : 0}));
 addResult(db, {avaliacao: a1.id, pessoa: ids.aluno1, percentual: 80, vid: a1.vid, tempo: 900, itens: it(a1, ["CORRETA", "CORRETA", "PARCIAL"]), respostas: {[a1.questions[0].id]: a1.questions[0].alternativas[0].id}});
 addResult(db, {avaliacao: a1.id, pessoa: s3, percentual: 50, vid: a1.vid, itens: it(a1, ["INCORRETA", "CORRETA", "PARCIAL"]), respostas: {[a1.questions[0].id]: a1.questions[0].alternativas[1].id}});
 addResult(db, {avaliacao: a1.id, pessoa: ids.aluno2, percentual: 90, vid: a1.vid, itens: it(a1, ["CORRETA", "CORRETA", "CORRETA"])});
 addResult(db, {avaliacao: a1.id, pessoa: s5, percentual: 70, vid: a1.vid, itens: it(a1, ["CORRETA", "INCORRETA", "CORRETA"])});
 addResult(db, {avaliacao: a2.id, pessoa: ids.aluno1, percentual: 60, vid: a2.vid, tempo: 300, itens: it(a2, ["CORRETA", "INCORRETA", "EM_BRANCO"])});
 addResult(db, {avaliacao: a2.id, pessoa: s3, percentual: null, status: "PENDENTE", vid: a2.vid, itens: it(a2, ["CORRETA", "CORRETA", "PENDENTE"])});
 addResult(db, {avaliacao: a2.id, pessoa: s4, percentual: 30, vid: a2.vid, itens: it(a2, ["INCORRETA", "INCORRETA", "PARCIAL"])});
 addResult(db, {avaliacao: a3.id, pessoa: ids.aluno1, percentual: 100, vid: a3.vid});
 addOpenAttempt(db, {avaliacao: a4.id, pessoa: ids.aluno2});
 return {...env, s3, s4, s5, a1, a2, a3, a4};
}

test("exatidão dos indicadores, canceladas fora, provisórios e não realizadas separados de nota zero", async () => {
 const {db, call} = await base();
 try {
  const r = await call("adminA", "GET", AN + "painel");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const i = r.body.indicadores;
  assert.deepEqual({
   total_avaliacoes: i.total_avaliacoes, total_alunos_avaliados: i.total_alunos_avaliados, pares_alvo: i.pares_alvo, taxa_participacao: i.taxa_participacao, taxa_conclusao: i.taxa_conclusao,
   media_geral: i.media_geral, mediana: i.mediana, maior_nota: i.maior_nota, menor_nota: i.menor_nota, taxa_aprovacao: i.taxa_aprovacao, taxa_reprovacao: i.taxa_reprovacao,
   avaliacoes_nao_realizadas: i.avaliacoes_nao_realizadas, correcoes_pendentes: i.correcoes_pendentes, resultados_provisorios: i.resultados_provisorios, resultados_finais: i.resultados_finais
  }, {
   total_avaliacoes: 3, // A1, A2 e A4 (a cancelada não entra)
   total_alunos_avaliados: 5, pares_alvo: 10,
   taxa_participacao: 88.89, // 8 iniciaram ÷ (8 pares de avaliações encerradas + 1 iniciado na aberta)
   taxa_conclusao: 87.5, // 7 entregas ÷ 8 iniciadas
   media_geral: 63.33, mediana: 65, maior_nota: 90, menor_nota: 30, // finais: 30, 50, 60, 70, 80, 90 (100 da cancelada excluído)
   taxa_aprovacao: 66.67, taxa_reprovacao: 33.33,
   avaliacoes_nao_realizadas: 1, // Davi não entregou a A1 encerrada: não é nota zero
   correcoes_pendentes: 1, resultados_provisorios: 1, resultados_finais: 6
  });
  assert.deepEqual(r.body.evolucao.map(e => [e.mes, e.resultados, e.media]), [["2026-10", 4, 72.5], ["2026-11", 2, 45]]);
  assert.deepEqual(r.body.distribuicao.map(d => d.alunos), [0, 0, 0, 1, 0, 1, 1, 1, 1, 1]);
  assert.ok(r.body.denominadores.taxa_participacao && r.body.denominadores.media_geral, "denominadores documentados na resposta");
  // A avaliação cancelada também não aparece filtrando por ela.
  const canc = await call("adminA", "GET", AN + "painel?avaliacao_id=" + (await base_a3(db)));
  assert.equal(canc.body.indicadores.total_avaliacoes, 0); assert.equal(canc.body.indicadores.media_geral, null);
 } finally { db.close(); }
});
const base_a3 = async db => db.prepare("SELECT id FROM avaliacoes WHERE titulo='Prova cancelada'").get().id;

test("filtros combinados: classe, trimestre, período, avaliação, aluno e professor", async () => {
 const {db, call, ids, a1, a2, s3} = await base();
 try {
  const get = async qs => (await call("adminA", "GET", AN + "painel?" + qs)).body.indicadores;
  const c1 = await get("classe_id=" + C1);
  assert.deepEqual([c1.resultados_finais, c1.media_geral, c1.mediana, c1.avaliacoes_nao_realizadas], [4, 55, 55, 1]); // 80, 50, 60, 30
  const c1oct = await get("classe_id=" + C1 + "&trimestre_id=" + TRI + "&de=2026-10-01&ate=2026-10-31");
  assert.deepEqual([c1oct.total_avaliacoes, c1oct.resultados_finais, c1oct.media_geral], [1, 2, 65]);
  const one = await get("avaliacao_id=" + a2.id + "&aluno_id=" + s3);
  assert.deepEqual([one.resultados_finais, one.resultados_provisorios, one.media_geral, one.correcoes_pendentes], [0, 1, null, 1]);
  const prof2 = await get("professor_id=" + ids.prof2); // prof2 responde pela classe Jovens (aula)
  assert.deepEqual([prof2.resultados_finais, prof2.media_geral], [2, 80]);
  const combo = await get("professor_id=" + ids.prof1 + "&avaliacao_id=" + a1.id);
  assert.deepEqual([combo.resultados_finais, combo.media_geral], [2, 65]);
  assert.equal((await call("adminA", "GET", AN + "painel?classe_id=%3Cx%3E")).status, 400);
  assert.equal((await call("adminA", "GET", AN + "painel?classe_id=inexistente")).status, 403);
  assert.equal((await call("adminA", "GET", AN + "painel?de=2026-12-01&ate=2026-11-01")).status, 400);
  assert.equal((await call("adminA", "GET", AN + "painel?classe_id=" + CB)).status, 403, "classe de outra igreja");
 } finally { db.close(); }
});

test("comparação entre classes, trimestres e sinalização de acompanhamento", async () => {
 const {db, call, ids} = await base();
 try {
  const r = await call("superA", "GET", AN + "classes");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const by = Object.fromEntries(r.body.classes.map(c => [c.classe, c]));
  assert.deepEqual([by.Adultos.resultados_finais, by.Adultos.media_geral, by.Adultos.mediana, by.Adultos.taxa_aprovacao, by.Adultos.taxa_participacao], [4, 55, 55, 50, 83.33]);
  assert.deepEqual([by.Jovens.resultados_finais, by.Jovens.media_geral, by.Jovens.taxa_aprovacao], [2, 80, 100]);
  assert.equal(by.Adultos.amostra_insuficiente, true, "menos de 5 resultados: sem alerta precipitado");
  assert.deepEqual(by.Adultos.distribuicao.map(d => d.alunos), [0, 0, 0, 1, 0, 1, 1, 0, 1, 0]);
  assert.ok(r.body.comparativo.some(c => c.classe_id === C1 && c.trimestre === "4º/2026" && c.media === 55));
  // Com amostra suficiente e média baixa, a classe é sinalizada.
  const a = addAssessment(db, {titulo: "Prova extra", classes: [C2], autor: ids.prof2, liberada_em: "2026-11-20T12:00:00.000Z", encerra_em: "2026-11-21T12:00:00.000Z"});
  for (let k = 0; k < 6; k++) addResult(db, {avaliacao: a.id, pessoa: addStudent(db, {classe: C2, nome: "Jovem " + k}), percentual: 20 + k, vid: a.vid});
  const r2 = (await call("superA", "GET", AN + "classes")).body.classes.find(c => c.classe === "Jovens");
  assert.equal(r2.acompanhamento, true); assert.ok(r2.motivos.some(m => /Média/.test(m)));
 } finally { db.close(); }
});

test("perfil pedagógico individual: histórico, evolução, média acumulada, tipos, conteúdos, em branco, tentativas e recomendações", async () => {
 const {db, call, ids, s4} = await base();
 try {
  const r = await call("adminA", "GET", AN + "alunos/" + ids.aluno1);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(r.body.historico.map(h => [h.avaliacao, h.situacao, h.percentual]), [["Prova de outubro", "APROVADO", 80], ["Prova de novembro", "APROVADO", 60]], "cancelada fora do histórico de desempenho");
  assert.deepEqual(r.body.evolucao.map(e => [e.percentual, e.media_acumulada]), [[80, 80], [60, 70]]);
  assert.equal(r.body.indicadores.media_acumulada, 70);
  assert.deepEqual(Object.fromEntries(r.body.desempenho_por_tipo.map(t => [t.tipo, [t.questoes, t.aproveitamento]])), {MULTIPLA_UMA: [2, 100], VERDADEIRO_FALSO: [2, 50], DISCURSIVA: [2, 25]});
  assert.equal(r.body.nao_respondidas.length, 1); assert.equal(r.body.nao_respondidas[0].avaliacao, "Prova de novembro");
  assert.deepEqual(r.body.dificuldades.map(d => d.conteudo), ["Êxodo 3", "Gênesis 7"]);
  assert.deepEqual(r.body.pontos_fortes.map(d => d.conteudo), ["Gênesis 6"]);
  assert.equal(r.body.tentativas.length, 2); assert.ok(r.body.tentativas.every(t => t.considerada));
  assert.ok(r.body.recomendacoes.length >= 1 && r.body.recomendacoes.every(x => x.base));
  // Aluno sem entrega na prova encerrada: "não realizada", não nota zero.
  const d = (await call("adminA", "GET", AN + "alunos/" + s4)).body;
  assert.equal(d.historico.find(h => h.avaliacao === "Prova de outubro").situacao, "NAO_REALIZADA");
  assert.equal(d.historico.find(h => h.avaliacao === "Prova de outubro").percentual, null);
  assert.deepEqual([d.indicadores.media_geral, d.indicadores.avaliacoes_nao_realizadas], [30, 1]);
  // Lista paginada com busca.
  const list = await call("adminA", "GET", AN + "alunos?busca=ar&ordem=media_desc");
  assert.deepEqual(list.body.itens.map(x => x.nome), ["Carla"]);
  assert.equal((await call("adminA", "GET", AN + "alunos?por_pagina=10")).body.total, 5);
 } finally { db.close(); }
});

test("análise de questões: acertos, erros, branco, alternativas, dificuldade com amostra mínima e anuladas", async () => {
 const env = await setup();
 const {db, call, ids} = env;
 try {
  await call("adminA", "GET", "/api/avaliacoes/escopo");
  const q = [{tipo: "MULTIPLA_UMA", referencia_biblica: "Romanos 3:23", alternativas: [{correta: true, texto: "Todos"}, {texto: "Alguns"}, {texto: "Nenhum"}]}, {tipo: "VERDADEIRO_FALSO", referencia_biblica: "João 3:16", alternativas: [{correta: true}, {}]}, {tipo: "DISCURSIVA"}];
  const a = addAssessment(db, {titulo: "Prova de questões", classes: [C1], autor: ids.prof1, questions: q});
  const [q1, q2, q3] = a.questions;
  const sits = [["CORRETA", "CORRETA", "CORRETA"], ["INCORRETA", "CORRETA", "INCORRETA"], ["INCORRETA", "INCORRETA", "INCORRETA"], ["INCORRETA", "EM_BRANCO", "INCORRETA"], ["EM_BRANCO", "CORRETA", "INCORRETA"], ["INCORRETA", "CORRETA", "INCORRETA"]];
  const alts = [0, 1, 1, 2, null, 1];
  for (let k = 0; k < 6; k++) {
   const p = addStudent(db, {classe: C1, nome: "Aluno Q" + k});
   addResult(db, {avaliacao: a.id, pessoa: p, percentual: 50, vid: a.vid, itens: [
    {questao: q1, situacao: sits[k][0], pts: sits[k][0] === "CORRETA" ? 2 : 0}, {questao: q2, situacao: sits[k][1], pts: sits[k][1] === "CORRETA" ? 2 : 0},
    {questao: q3, situacao: k === 5 ? "ANULADA" : sits[k][2], pts: k === 5 ? 2 : 0}],
    respostas: alts[k] === null ? {} : {[q1.id]: q1.alternativas[alts[k]].id}});
  }
  const r = await call("prof1", "GET", AN + "questoes");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const by = Object.fromEntries(r.body.itens.map(x => [x.numero, x]));
  assert.deepEqual([by[1].respostas, by[1].taxa_acerto, by[1].taxa_erro, by[1].taxa_branco, by[1].indice_facilidade, by[1].classificacao], [6, 16.67, 66.67, 16.67, 0.167, "DIFICIL"]);
  assert.deepEqual(by[1].alternativas.map(x => [x.letra, x.respostas, x.correta]), [["A", 1, true], ["B", 3, false], ["C", 1, false]]);
  assert.equal(by[1].referencia_biblica, "Romanos 3:23");
  assert.deepEqual([by[2].taxa_acerto, by[2].classificacao], [66.67, "MEDIA"]);
  assert.deepEqual([by[3].respostas, by[3].anulada, by[3].indice_facilidade, by[3].classificacao], [5, true, 0, "DIFICIL"], "item anulado fica fora dos índices");
  assert.equal(r.body.itens[0].numero, 3, "ordenadas da mais difícil para a mais fácil");
  assert.equal(r.body.resumo.anuladas, 1);
  assert.ok(r.body.conteudos_revisar.some(c => c.conteudo === "Romanos 3"));
  // Amostra insuficiente quando há menos de 5 respostas.
  const small = await call("prof1", "GET", AN + "questoes?aluno_id=" + db.prepare("SELECT id FROM pessoas WHERE nome='Aluno Q0'").get().id);
  assert.ok(small.body.itens.every(x => x.amostra_insuficiente && x.classificacao === "AMOSTRA_INSUFICIENTE"));
  const page = await call("prof1", "GET", AN + "questoes?por_pagina=10&pagina=1&ordem=numero");
  assert.deepEqual(page.body.itens.map(x => x.numero), [1, 2, 3]); assert.equal(page.body.tem_mais, false);
 } finally { db.close(); }
});

async function rankingBase() {
 const env = await setup();
 const {db, call, ids} = env;
 await call("adminA", "GET", "/api/avaliacoes/escopo");
 enableRanking(db);
 const ra = addAssessment(db, {titulo: "Ranking A", classes: [C1, C2], autor: ids.prof1, exibir_ranking: 1, liberada_em: "2026-10-01T12:00:00.000Z", encerra_em: "2026-10-02T12:00:00.000Z"});
 const rb = addAssessment(db, {titulo: "Ranking B", classes: [C1, C2], autor: ids.prof1, exibir_ranking: 0, liberada_em: "2026-11-01T12:00:00.000Z", encerra_em: "2026-11-02T12:00:00.000Z"});
 const rc = addAssessment(db, {titulo: "Ranking oculto", classes: [C1], autor: ids.prof1, exibir_ranking: 1, divulgacao_modo: "MANUAL", liberada_em: "2026-11-05T12:00:00.000Z", encerra_em: "2026-11-06T12:00:00.000Z"});
 const st = {};
 for (const [nome, classe] of [["Ana", C1], ["Bia", C1], ["Caio", C2], ["Davi", C2], ["Eva", C1]]) st[nome] = addStudent(db, {classe, nome});
 const put = (who, a, pct, tempo) => addResult(db, {avaliacao: a.id, pessoa: st[who], percentual: pct, tempo, vid: a.vid});
 put("Ana", ra, 90, 500); put("Ana", rb, 70, 700);   // 80, 2 avaliações, 600 s
 put("Bia", ra, 80, 100);                              // 80, 1 avaliação
 put("Caio", ra, 70, 200); put("Caio", rb, 90, 400); // 80, 2, 300 s
 put("Davi", ra, 100, 900);                            // 100
 put("Eva", ra, 60, 300); put("Eva", rb, 100, 300);  // 80, 2, 300 s (empate total com Caio)
 put("Bia", rc, 100, 100);                             // resultado não divulgado aos alunos
 db.prepare("UPDATE pessoas SET classe_id=? WHERE id=?").run(C1, ids.aluno1);
 return {...env, ra, rb, rc, st};
}

test("ranking: critérios de desempate documentados, posições compartilhadas, tipos e configuração do administrador", async () => {
 const {db, call, ids, ra, st} = await rankingBase();
 try {
  const r = await call("adminA", "GET", "/api/avaliacoes/ranking?tipo=igreja");
  assert.equal(r.status, 200, JSON.stringify(r.body));
  // Staff: todas as avaliações finais (inclusive B e a oculta) → Bia tem 80 e 100 = 90.
  // Missão 08: sem o desempate por tempo (padrão), Ana, Caio e Eva (80%, 2 avaliações) dividem o 3º lugar.
  assert.deepEqual(r.body.itens.map(x => [x.nome, x.posicao, x.media, x.avaliacoes]), [["Davi", 1, 100, 1], ["Bia", 2, 90, 2], ["Ana", 3, 80, 2], ["Caio", 3, 80, 2], ["Eva", 3, 80, 2]]);
  assert.ok(r.body.criterios.length >= 5); assert.equal(r.body.podio.length, 5, "empate no 3º lugar mostra todos no pódio");
  assert.ok(!r.body.criterios.some(c => /tempo/.test(c)), "critérios exibidos refletem a configuração");
  // Com o desempate por tempo habilitado pelo administrador, volta o critério da Missão 07.
  assert.equal((await call("adminA", "PUT", "/api/avaliacoes/ranking/configuracao", {desempate_tempo: true})).status, 200);
  const comTempo = await call("adminA", "GET", "/api/avaliacoes/ranking?tipo=igreja");
  assert.deepEqual(comTempo.body.itens.map(x => [x.nome, x.posicao]), [["Davi", 1], ["Bia", 2], ["Caio", 3], ["Eva", 3], ["Ana", 5]]);
  assert.ok(comTempo.body.criterios.some(c => /menor tempo/.test(c)));
  assert.equal((await call("adminA", "PUT", "/api/avaliacoes/ranking/configuracao", {desempate_tempo: "sim"})).status, 400);
  assert.equal((await call("adminA", "PUT", "/api/avaliacoes/ranking/configuracao", {desempate_tempo: false})).status, 200);
  const porAval = await call("adminA", "GET", "/api/avaliacoes/ranking?tipo=avaliacao&avaliacao_id=" + ra.id);
  assert.deepEqual(porAval.body.itens.map(x => [x.nome, x.posicao]), [["Davi", 1], ["Ana", 2], ["Bia", 3], ["Caio", 4], ["Eva", 5]]);
  const porClasse = await call("adminA", "GET", "/api/avaliacoes/ranking?tipo=classe&classe_id=" + C2);
  assert.deepEqual(porClasse.body.itens.map(x => x.nome), ["Davi", "Caio"]);
  const periodo = await call("adminA", "GET", "/api/avaliacoes/ranking?tipo=periodo&de=2026-10-01&ate=2026-10-31");
  assert.deepEqual(periodo.body.itens.map(x => x.nome), ["Davi", "Ana", "Bia", "Caio", "Eva"]);
  assert.equal((await call("adminA", "GET", "/api/avaliacoes/ranking?tipo=periodo")).status, 400);
  assert.equal((await call("adminA", "GET", "/api/avaliacoes/ranking?tipo=trimestre")).status, 400);
  assert.equal((await call("adminA", "GET", "/api/avaliacoes/ranking?tipo=outro")).status, 400);
  // Professor vê somente as próprias classes.
  assert.deepEqual((await call("prof1", "GET", "/api/avaliacoes/ranking")).body.itens.map(x => x.nome), ["Bia", "Ana", "Eva"]);
  // Configuração: somente o administrador altera; valores validados; evento auditado.
  assert.equal((await call("superA", "PUT", "/api/avaliacoes/ranking/configuracao", {habilitado: false})).status, 403);
  assert.equal((await call("adminA", "PUT", "/api/avaliacoes/ranking/configuracao", {posicoes: 2})).status, 400);
  assert.equal((await call("adminA", "PUT", "/api/avaliacoes/ranking/configuracao", {visibilidade_alunos: "TODOS"})).status, 400);
  const off = await call("adminA", "PUT", "/api/avaliacoes/ranking/configuracao", {habilitado: false});
  assert.deepEqual(off.body, {habilitado: false, visibilidade_alunos: "OCULTO", posicoes: 10, desempate_tempo: false});
  assert.equal((await call("prof1", "GET", "/api/avaliacoes/ranking")).status, 403, "desabilitado: professor não acessa");
  assert.equal((await call("adminA", "GET", "/api/avaliacoes/ranking")).status, 200, "administrador continua vendo para conferir");
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_eventos WHERE tipo='RANKING_CONFIGURADO'").get().n, 3);
  void ids; void st;
 } finally { db.close(); }
});

test("privacidade do ranking para alunos: oculto, posição própria, top anônimo, completo e resultados não autorizados", async () => {
 const {db, call, ids, st} = await rankingBase();
 try {
  // aluno1 (Adultos) sem resultados.
  assert.equal((await call("aluno1", "GET", "/api/avaliacoes/ranking")).status, 403, "padrão: oculto para alunos");
  assert.ok(!(await call("aluno1", "GET", "/api/avaliacoes/escopo")).body.menu.some(m => m.chave === "ranking"), "sem atalho no menu quando oculto");
  assert.equal((await call("aluno1", "GET", AN + "painel")).status, 403);
  assert.equal((await call("aluno1", "GET", "/api/avaliacoes/relatorios/ranking?formato=pdf")).status, 403);
  await call("adminA", "PUT", "/api/avaliacoes/ranking/configuracao", {visibilidade_alunos: "TOP_ANONIMO", posicoes: 3});
  assert.ok((await call("aluno1", "GET", "/api/avaliacoes/escopo")).body.menu.some(m => m.chave === "ranking"));
  const anon = await call("aluno1", "GET", "/api/avaliacoes/ranking");
  assert.equal(anon.status, 200, JSON.stringify(anon.body));
  // Somente a avaliação A (ranking autorizado e divulgada): Davi 100, Ana 90, Bia 80. B (não autorizada) e a oculta ficam fora.
  assert.deepEqual(anon.body.itens.map(x => [x.posicao, x.media]), [[1, 100], [2, 90], [3, 80]]);
  assert.doesNotMatch(JSON.stringify(anon.body), /Davi|Ana|Bia|Caio|Eva|aluno_id|pessoa_id/, "anonimizado");
  assert.equal(anon.body.minha_posicao, null);
  // Aluno com resultado vê a própria posição (e o próprio nome).
  const tokenless = st; void tokenless;
  db.prepare("UPDATE pessoas SET classe_id=? WHERE id=?").run(C1, ids.aluno1);
  const ra = db.prepare("SELECT id,versao_publicada_id vid FROM avaliacoes WHERE titulo='Ranking A'").get();
  addResult(db, {avaliacao: ra.id, pessoa: ids.aluno1, percentual: 85, vid: ra.vid});
  const mine = (await call("aluno1", "GET", "/api/avaliacoes/ranking")).body;
  assert.equal(mine.minha_posicao.posicao, 3);
  assert.ok(mine.itens.some(x => x.voce && x.nome === "aluno1"));
  await call("adminA", "PUT", "/api/avaliacoes/ranking/configuracao", {visibilidade_alunos: "POSICAO_PROPRIA"});
  const own = (await call("aluno1", "GET", "/api/avaliacoes/ranking")).body;
  assert.deepEqual(own.itens, []); assert.equal(own.minha_posicao.posicao, 3);
  await call("adminA", "PUT", "/api/avaliacoes/ranking/configuracao", {visibilidade_alunos: "COMPLETO", posicoes: 3});
  assert.deepEqual((await call("aluno1", "GET", "/api/avaliacoes/ranking")).body.itens.map(x => x.nome), ["Davi", "Ana", "aluno1"]);
  // Tipo classe é sempre a classe do próprio aluno; avaliação precisa ser elegível.
  assert.ok((await call("aluno1", "GET", "/api/avaliacoes/ranking?tipo=classe&classe_id=" + C2)).body.itens.every(x => x.nome !== "Davi"));
  const other = addAssessment(db, {titulo: "Só Jovens", classes: [C2], autor: ids.prof2, exibir_ranking: 1});
  assert.equal((await call("aluno1", "GET", "/api/avaliacoes/ranking?tipo=avaliacao&avaliacao_id=" + other.id)).status, 404);
  assert.equal((await call("aluno1", "GET", "/api/avaliacoes/ranking/configuracao")).status, 403);
  assert.equal((await call("aluno1", "PUT", "/api/avaliacoes/ranking/configuracao", {habilitado: true})).status, 403);
 } finally { db.close(); }
});

function unzip(bytes) {
 const buf = Buffer.from(bytes), files = {};
 let p = 0;
 while (buf.readUInt32LE(p) === 0x04034b50) {
  const method = buf.readUInt16LE(p + 8), size = buf.readUInt32LE(p + 18), nlen = buf.readUInt16LE(p + 26), xlen = buf.readUInt16LE(p + 28);
  const name = buf.subarray(p + 30, p + 30 + nlen).toString("utf8");
  const raw = buf.subarray(p + 30 + nlen + xlen, p + 30 + nlen + xlen + size);
  files[name] = (method === 0 ? raw : inflateRawSync(raw)).toString("utf8");
  p += 30 + nlen + xlen + size;
 }
 return files;
}

test("exportações PDF e XLSX: mesmos valores da interface, filtros, igreja, data e acesso restrito", async () => {
 const {db, call, raw, ids, a1} = await base();
 try {
  const ui = (await call("adminA", "GET", AN + "classes?trimestre_id=" + TRI)).body;
  const pdf = await raw("adminA", "GET", "/api/avaliacoes/relatorios/classe?formato=pdf&trimestre_id=" + TRI);
  assert.equal(pdf.status, 200); assert.equal(pdf.headers.get("Content-Type"), "application/pdf");
  assert.match(pdf.headers.get("Content-Disposition"), /attachment; filename="ebd-classe-\d{4}-\d{2}-\d{2}\.pdf"/);
  const text = pdfText(new Uint8Array(await pdf.arrayBuffer()));
  for (const s of ["Desempenho por classe", "Igreja A", "Trimestre", "4º trimestre de 2026", "Gerado em", "Adultos", "Jovens"]) assert.ok(text.includes(s), "PDF sem " + s);
  for (const c of ui.classes) assert.ok(text.includes(c.media_geral.toLocaleString("pt-BR")), "média da classe " + c.classe + " igual à interface");
  const xlsx = await raw("adminA", "GET", "/api/avaliacoes/relatorios/classe?formato=xlsx&trimestre_id=" + TRI);
  assert.equal(xlsx.headers.get("Content-Type"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  const files = unzip(new Uint8Array(await xlsx.arrayBuffer()));
  const sheet = files["xl/worksheets/sheet2.xml"];
  for (const c of ui.classes) assert.match(sheet, new RegExp("<v>" + c.media_geral + "</v>"), "XLSX com a média exata da interface");
  assert.match(files["xl/worksheets/sheet1.xml"], /Igreja A/);
  // Painel × relatório JSON (mesma fonte).
  const panel = (await call("adminA", "GET", AN + "painel?avaliacao_id=" + a1.id)).body.indicadores;
  const rep = (await call("adminA", "GET", "/api/avaliacoes/relatorios/avaliacao?formato=json&avaliacao_id=" + a1.id)).body;
  assert.equal(rep.indicadores.find(r => r[0] === "Média geral (%)")[1], panel.media_geral);
  assert.deepEqual(rep.tabelas[0].linhas.map(l => [l[0], l[2]]), [["aluno1", "Aprovado"], ["aluno2", "Aprovado"], ["Carla", "Abaixo da mínima"], ["Davi", "Não realizada"], ["Elisa", "Aprovado"]]);
  // Todos os tipos de relatório, nos dois formatos.
  for (const [tipo, qs] of [["individual", "aluno_id=" + ids.aluno1], ["classe", ""], ["avaliacao", "avaliacao_id=" + a1.id], ["trimestral", "trimestre_id=" + TRI], ["ranking", "tipo=igreja"], ["questoes", ""], ["participacao", ""]]) {
   for (const formato of ["pdf", "xlsx"]) {
    const res = await raw("superA", "GET", "/api/avaliacoes/relatorios/" + tipo + "?formato=" + formato + (qs ? "&" + qs : ""));
    assert.equal(res.status, 200, tipo + " " + formato + ": " + (res.status !== 200 ? await res.text() : ""));
    assert.ok((await res.arrayBuffer()).byteLength > 500);
   }
  }
  const part = (await call("adminA", "GET", "/api/avaliacoes/relatorios/participacao?formato=json")).body;
  const davi = part.tabelas[0].linhas.find(l => l[0] === "Davi");
  assert.deepEqual(davi.slice(2), [2, 1, 1, 1, 50, 30]); // 2 avaliações, iniciou 1, entregou 1, 1 não realizada, 50% de participação, média 30
  assert.equal((await call("adminA", "GET", "/api/avaliacoes/relatorios/individual?formato=pdf")).status, 400);
  assert.equal((await call("adminA", "GET", "/api/avaliacoes/relatorios/inexistente?formato=pdf")).status, 404);
  assert.equal((await call("adminA", "GET", "/api/avaliacoes/relatorios/classe?formato=docx")).status, 400);
  assert.equal((await call("prof1", "GET", "/api/avaliacoes/relatorios/classe?formato=pdf")).status, 403, "professor consulta, mas não exporta");
  assert.equal((await call("aluno1", "GET", "/api/avaliacoes/relatorios/individual?formato=pdf&aluno_id=" + ids.aluno1)).status, 403);
  assert.ok(db.prepare("SELECT count(*) n FROM avaliacao_eventos WHERE tipo='RELATORIO_EXPORTADO'").get().n >= 14, "exportações auditadas");
 } finally { db.close(); }
});

test("isolamento entre igrejas e permissões por perfil", async () => {
 const {db, call, ids, a1} = await base();
 try {
  const b = await call("adminB", "GET", AN + "painel");
  assert.equal(b.status, 200);
  assert.deepEqual([b.body.indicadores.total_avaliacoes, b.body.indicadores.media_geral, b.body.indicadores.taxa_participacao], [0, null, null], "igreja B não vê nada da A e sem dados não vira zero");
  assert.equal((await call("adminB", "GET", AN + "painel?avaliacao_id=" + a1.id)).status, 404);
  assert.equal((await call("adminB", "GET", AN + "alunos/" + ids.aluno1)).status, 404);
  assert.equal((await call("adminB", "GET", AN + "painel?aluno_id=" + ids.aluno1)).status, 404);
  assert.equal((await call("adminB", "GET", "/api/avaliacoes/relatorios/individual?formato=json&aluno_id=" + ids.aluno1)).status, 404);
  assert.deepEqual((await call("adminB", "GET", "/api/avaliacoes/ranking")).body.itens, []);
  assert.equal((await call("adminB", "GET", AN + "opcoes")).body.avaliacoes.length, 0);
  for (const who of ["pastorA"]) assert.equal((await call(who, "GET", AN + "painel")).status, 403);
  // Professor: só as classes atuais.
  const p1 = (await call("prof1", "GET", AN + "painel")).body.indicadores;
  assert.deepEqual([p1.resultados_finais, p1.media_geral], [4, 55]);
  assert.equal((await call("prof1", "GET", AN + "painel?classe_id=" + C2)).status, 403);
  assert.equal((await call("prof1", "GET", AN + "alunos/" + ids.aluno2)).status, 404);
  assert.equal((await call("prof1", "GET", AN + "painel?professor_id=" + ids.prof2)).status, 403);
  assert.deepEqual((await call("prof1", "GET", AN + "opcoes")).body.classes.map(c => c.nome), ["Adultos"]);
  assert.equal((await call("prof1", "PUT", AN + "painel", {})).status, 405);
 } finally { db.close(); }
});

test("professor que perdeu a responsabilidade pela classe deixa de acessar resultados (análises e central da Missão 06)", async () => {
 const {db, call, ids} = await base();
 try {
  // prof2 responde pela classe Jovens via aula e criou a "Prova aberta".
  const tid = db.prepare("SELECT t.id FROM avaliacao_tentativas t JOIN avaliacoes a ON a.id=t.avaliacao_id WHERE a.titulo='Prova de outubro' AND t.pessoa_id=?").get(ids.aluno2).id;
  assert.equal((await call("prof2", "GET", AN + "painel")).body.indicadores.resultados_finais, 2);
  assert.equal((await call("prof2", "GET", "/api/avaliacoes/correcoes")).body.indicadores.entregues, 2);
  assert.equal((await call("prof2", "GET", "/api/avaliacoes/correcoes/" + tid)).status, 200);
  db.prepare("UPDATE aulas SET professor_id=NULL").run();
  const after = (await call("prof2", "GET", AN + "painel")).body.indicadores;
  assert.deepEqual([after.resultados_finais, after.total_avaliacoes, after.media_geral], [0, 0, null]);
  assert.equal((await call("prof2", "GET", "/api/avaliacoes/correcoes")).body.indicadores.entregues, 0);
  assert.equal((await call("prof2", "GET", "/api/avaliacoes/correcoes/" + tid)).status, 404);
  assert.equal((await call("prof2", "GET", AN + "alunos/" + ids.aluno2)).status, 404);
  assert.deepEqual((await call("prof2", "GET", "/api/avaliacoes/ranking")).body.itens, []);
  const own = db.prepare("SELECT id FROM avaliacoes WHERE titulo='Prova aberta'").get().id;
  const res = await call("prof2", "GET", A(own) + "/resultados");
  assert.ok(res.status === 404 || (res.status === 200 && res.body.alunos.length === 0), "mesmo como autora não vê alunos de classe que deixou");
  // O histórico permanece intacto para quem tem responsabilidade.
  assert.equal((await call("adminA", "GET", AN + "painel?classe_id=" + C2)).body.indicadores.resultados_finais, 2);
 } finally { db.close(); }
});

// ---------- Fluxos reais (Missão 06): múltiplas tentativas, provisório, revisão e anulação ----------

const Q = {
 unica: {tipo: "MULTIPLA_UMA", enunciado: "Quem construiu a arca?", alternativas: [{texto: "Noé", correta: true}, {texto: "Moisés"}], referencia_biblica: "Gênesis 6:14"},
 vf: {tipo: "VERDADEIRO_FALSO", enunciado: "Jonas foi engolido por um grande peixe.", alternativas: [{correta: true}, {correta: false}]},
 disc: {tipo: "DISCURSIVA", enunciado: "Explique a graça.", resposta_esperada: "Favor imerecido.", obrigatoria: false}
};
async function published(call, extra, questions) {
 const r = await call("prof1", "POST", "/api/avaliacoes", newAssessment({pontuacao_maxima: 10, nota_minima: 6, trimestre_id: TRI, encerra_em: later(180), exibicao_resultado: "IMEDIATA", ...extra}));
 assert.equal(r.status, 201, JSON.stringify(r.body));
 for (const q of questions) assert.equal((await call("prof1", "POST", A(r.body.id) + "/questoes", q)).status, 201);
 const a = (await call("prof1", "GET", A(r.body.id))).body;
 assert.equal((await call("prof1", "POST", A(a.id) + "/publicar", {versao: a.versao, confirmacao: true})).status, 200);
 return (await call("prof1", "GET", A(a.id))).body;
}
async function attempt(call, id, pick) {
 const before = (await call("aluno1", "GET", A(id) + "/tentativa")).body;
 const start = await call("aluno1", "POST", A(id) + "/iniciar", {confirmacao: true, anterior_id: before.tentativa?.id ?? null});
 assert.ok([200, 201].includes(start.status), JSON.stringify(start.body));
 const t = start.body.tentativa;
 for (const q of t.questoes) {
  const v = pick(q, text => q.alternativas.find(x => x.texto === text)?.id);
  if (v === undefined) continue;
  assert.equal((await call("aluno1", "PUT", A(id) + "/respostas", {tentativa_id: t.id, questao_id: q.id, resposta: v, sequencia_cliente: 1, marcada_revisao: false})).status, 200);
 }
 assert.equal((await call("aluno1", "POST", A(id) + "/finalizar", {tentativa_id: t.id, confirmacao: true})).status, 200);
 return t.id;
}

test("múltiplas tentativas contam uma vez por aluno, conforme a política de nota", async () => {
 const {db, call} = await setup();
 try {
  const a = await published(call, {tentativas_max: 2, politica_nota: "MAIOR"}, [Q.unica, Q.vf]);
  await attempt(call, a.id, (q, t) => q.tipo === "MULTIPLA_UMA" ? t("Noé") : t("Falso"));       // 50%
  await attempt(call, a.id, (q, t) => q.tipo === "MULTIPLA_UMA" ? t("Noé") : t("Verdadeiro"));  // 100%
  const p = (await call("prof1", "GET", AN + "painel")).body.indicadores;
  assert.deepEqual([p.resultados_finais, p.total_alunos_avaliados, p.media_geral, p.taxa_conclusao, p.pares_alvo], [1, 1, 100, 100, 1], "a tentativa duplicada não distorce os indicadores");
  const prof = (await call("prof1", "GET", AN + "alunos/" + db.prepare("SELECT id FROM pessoas WHERE nome='aluno1'").get().id)).body;
  assert.equal(prof.tentativas.length, 2); assert.equal(prof.tentativas.filter(t => t.considerada).length, 1);
  assert.equal(prof.historico[0].tentativas, 2);
  const q = (await call("prof1", "GET", AN + "questoes")).body.itens;
  assert.ok(q.every(x => x.respostas === 1), "análise de questões usa só a tentativa considerada");
  const rk = (await call("adminA", "GET", "/api/avaliacoes/ranking")).body.itens;
  assert.deepEqual(rk.map(x => [x.media, x.avaliacoes]), [[100, 1]]);
 } finally { db.close(); }
});

test("resultado provisório fica fora das médias; revisão de nota e anulação refletem nos indicadores", async () => {
 const {db, call} = await setup();
 try {
  const a = await published(call, {}, [Q.unica, Q.vf, Q.disc]);
  const tid = await attempt(call, a.id, (q, t) => q.tipo === "MULTIPLA_UMA" ? t("Noé") : q.tipo === "VERDADEIRO_FALSO" ? t("Falso") : "Graça é favor.");
  let p = (await call("prof1", "GET", AN + "painel")).body.indicadores;
  assert.deepEqual([p.resultados_finais, p.resultados_provisorios, p.correcoes_pendentes, p.media_geral, p.taxa_aprovacao], [0, 1, 1, null, null], "provisório não conta como definitivo");
  // Correção manual da discursiva (pontuação integral) → resultado final.
  const view = (await call("prof1", "GET", "/api/avaliacoes/correcoes/" + tid)).body;
  const disc = view.questoes.find(q => q.tipo === "DISCURSIVA");
  const saved = await call("prof1", "PUT", "/api/avaliacoes/correcoes/" + tid + "/questoes/" + disc.id, {versao: disc.correcao.versao, pontuacao: disc.pontuacao});
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  p = (await call("prof1", "GET", AN + "painel")).body.indicadores;
  const first = p.media_geral;
  assert.deepEqual([p.resultados_finais, p.resultados_provisorios, p.correcoes_pendentes], [1, 0, 0]);
  assert.ok(first > 0 && first < 100);
  // Revisão (reduz a discursiva para zero, com justificativa) → média cai.
  const v2 = (await call("prof1", "GET", "/api/avaliacoes/correcoes/" + tid)).body.questoes.find(q => q.tipo === "DISCURSIVA");
  const rev = await call("prof1", "PUT", "/api/avaliacoes/correcoes/" + tid + "/questoes/" + v2.id, {versao: v2.correcao.versao, pontuacao: 0, justificativa: "Revisão após conferência dos critérios."});
  assert.equal(rev.status, 200, JSON.stringify(rev.body));
  const revised = (await call("prof1", "GET", AN + "painel")).body.indicadores.media_geral;
  assert.ok(revised < first, "revisão refletida: " + first + " → " + revised);
  // Anulação com desconsideração da questão errada → média sobe e a questão aparece como anulada.
  const vf = view.questoes.find(q => q.tipo === "VERDADEIRO_FALSO");
  const an = await call("prof1", "POST", A(a.id) + "/anulacoes", {questao_id: vf.id, politica: "DESCONSIDERAR", justificativa: "Enunciado ambíguo para a turma.", confirmacao: true, versao: (await call("prof1", "GET", A(a.id))).body.versao});
  assert.equal(an.status, 200, JSON.stringify(an.body));
  const annulled = (await call("prof1", "GET", AN + "painel")).body.indicadores.media_geral;
  assert.ok(annulled > revised, "anulação refletida: " + revised + " → " + annulled);
  const qs = (await call("prof1", "GET", AN + "questoes?ordem=numero")).body.itens;
  const qvf = qs.find(x => x.tipo === "VERDADEIRO_FALSO");
  assert.equal(qvf.anulada, true); assert.equal(qvf.politica_anulacao, "DESCONSIDERAR"); assert.equal(qvf.indice_facilidade, null);
  // Avaliação cancelada sai das métricas. (Cancelamento direto: o ciclo já impede cancelar com entregas.)
  db.prepare("UPDATE avaliacoes SET cancelada_em=? WHERE id=?").run(new Date().toISOString(), a.id);
  p = (await call("prof1", "GET", AN + "painel")).body.indicadores;
  assert.deepEqual([p.total_avaliacoes, p.resultados_finais, p.media_geral], [0, 0, null]);
 } finally { db.close(); }
});

test("grandes volumes: indicadores por SQL sem teto, central paginada além de 1.000 entregas e tempo aceitável", async () => {
 const {db, call, ids} = await setup();
 try {
  await call("adminA", "GET", "/api/avaliacoes/escopo");
  const STUDENTS = 900, ASSESSMENTS = 14;
  db.exec("BEGIN");
  const students = Array.from({length: STUDENTS}, (_, i) => addStudent(db, {classe: i % 2 ? C2 : C1, nome: "Aluno " + String(i).padStart(4, "0")}));
  let expectedSum = 0, expectedFinal = 0, delivered = 0;
  for (let k = 0; k < ASSESSMENTS; k++) {
   const a = addAssessment(db, {titulo: "Volume " + k, classes: [C1, C2], autor: ids.adminA, liberada_em: new Date(Date.UTC(2026, k % 10, 3, 12)).toISOString(), encerra_em: new Date(Date.UTC(2026, k % 10, 4, 12)).toISOString()});
   students.forEach((s, i) => {
    if ((i + k) % 5 === 0) return; // 20% não realizam
    const pct = (i * 7 + k * 13) % 101;
    const pending = (i + k) % 37 === 0;
    addResult(db, {avaliacao: a.id, pessoa: s, percentual: pending ? null : pct, status: pending ? "PENDENTE" : "FINAL", vid: a.vid});
    delivered++;
    if (!pending) { expectedSum += pct; expectedFinal++; }
   });
  }
  db.exec("COMMIT");
  const t0 = performance.now();
  const p = await call("adminA", "GET", AN + "painel");
  const tPanel = performance.now() - t0;
  assert.equal(p.status, 200);
  assert.equal(p.body.indicadores.resultados_finais, expectedFinal);
  const pairs = (STUDENTS + 2) * ASSESSMENTS; // + aluno1 e aluno2 do cenário base, sem entregas
  assert.equal(p.body.indicadores.pares_alvo, pairs);
  assert.equal(p.body.indicadores.avaliacoes_nao_realizadas, pairs - delivered);
  assert.equal(p.body.indicadores.media_geral, Math.round(expectedSum / expectedFinal * 100) / 100);
  const t1 = performance.now();
  const c = await call("adminA", "GET", "/api/avaliacoes/correcoes?pagina=3&por_pagina=100");
  const tCentral = performance.now() - t1;
  assert.equal(c.body.indicadores.entregues, delivered, "indicadores da central sem o teto de 1.000 registros");
  assert.ok(delivered > 10000);
  assert.equal(c.body.total, delivered); assert.equal(c.body.itens.length, 100); assert.equal(c.body.tem_mais, true);
  const last = await call("adminA", "GET", "/api/avaliacoes/correcoes?por_pagina=100&pagina=" + Math.ceil(delivered / 100));
  assert.equal(last.body.itens.length, delivered % 100 || 100); assert.equal(last.body.tem_mais, false);
  const pend = await call("adminA", "GET", "/api/avaliacoes/correcoes?situacao=PENDENTE&por_pagina=10");
  assert.equal(pend.body.total, delivered - expectedFinal);
  const t2 = performance.now();
  const [cls, st, rk, qs] = await Promise.all([call("adminA", "GET", AN + "classes"), call("adminA", "GET", AN + "alunos?pagina=5"), call("adminA", "GET", "/api/avaliacoes/ranking?pagina=2"), call("adminA", "GET", AN + "questoes")]);
  const tRest = performance.now() - t2;
  assert.equal(cls.body.classes.length, 2); assert.equal(st.body.total, STUDENTS + 2); assert.equal(st.body.itens.length, 50);
  assert.equal(rk.body.total, STUDENTS); assert.equal(rk.body.itens.length, 50); assert.equal(qs.status, 200);
  const xl = await call("adminA", "GET", "/api/avaliacoes/relatorios/participacao?formato=json");
  assert.equal(xl.body.tabelas[0].linhas.length, STUDENTS + 2, "exportação completa, sem corte");
  assert.ok(tPanel < 8000 && tCentral < 8000 && tRest < 20000, "tempos (ms): painel " + tPanel.toFixed(0) + ", central " + tCentral.toFixed(0) + ", demais " + tRest.toFixed(0));
  console.log("volume: " + pairs + " pares, " + delivered + " entregas; painel " + tPanel.toFixed(0) + " ms, central " + tCentral.toFixed(0) + " ms, classes+alunos+ranking+questões " + tRest.toFixed(0) + " ms");
 } finally { db.close(); }
});

void IG_A; void IG_B; void nid;
