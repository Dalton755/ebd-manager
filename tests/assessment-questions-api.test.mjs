// Integração e segurança da API de questões e do banco de questões (Missão 02).
import test from "node:test";
import assert from "node:assert/strict";
import {setup, newAssessment, C2, TRI} from "./helpers/assessment-fixture.mjs";

const MC = {tipo: "MULTIPLA_UMA", enunciado: "Quem construiu a arca?", alternativas: [{texto: "Noé", correta: true}, {texto: "Moisés"}, {texto: "Abraão"}], referencia_biblica: "Gênesis 6:14", categoria: "Antigo Testamento", dificuldade: "FACIL"};
const MR = {tipo: "MULTIPLA_VARIAS", enunciado: "Quais são evangelhos?", alternativas: [{texto: "Mateus", correta: true}, {texto: "Marcos", correta: true}, {texto: "Atos"}], correcao_modo: "PROPORCIONAL"};
const VF = {tipo: "VERDADEIRO_FALSO", enunciado: "Davi foi rei de Israel.", alternativas: [{correta: true}, {correta: false}]};
const DISC = {tipo: "DISCURSIVA", enunciado: "Explique o que é graça.", resposta_esperada: "Favor imerecido de Deus.", criterios_correcao: "Mencionar Efésios 2:8.", explicacao: "Ef 2:8-9"};
const LAC = {tipo: "LACUNAS", enunciado: "Jesus nasceu em ___, cidade de ___.", lacunas: {respostas: [["Belém", "Belem"], ["Davi"]], diferenciar_maiusculas: false, diferenciar_acentos: false}};

async function draft(call, who = "prof1", extra = {}) {
 const r = await call(who, "POST", "/api/avaliacoes", newAssessment({pontuacao_maxima: 10, nota_minima: 6, trimestre_id: TRI, ...extra}));
 assert.equal(r.status, 201, JSON.stringify(r.body));
 return r.body;
}
const Q = id => "/api/avaliacoes/" + id + "/questoes";

test("cria os cinco tipos, distribui pontos automaticamente e audita", async () => {
 const {db, call} = await setup();
 try {
  const a = await draft(call);
  let last;
  for (const q of [MC, MR, VF, DISC, LAC]) {
   last = await call("prof1", "POST", Q(a.id), q);
   assert.equal(last.status, 201, JSON.stringify(last.body));
  }
  const {questoes, resumo, pode_editar, avaliacao} = last.body;
  assert.equal(pode_editar, true);
  assert.equal(avaliacao.distribuicao_pontos, "AUTOMATICA");
  assert.deepEqual(questoes.map(q => q.tipo), ["MULTIPLA_UMA", "MULTIPLA_VARIAS", "VERDADEIRO_FALSO", "DISCURSIVA", "LACUNAS"]);
  assert.deepEqual(questoes.map(q => q.pontuacao), [2, 2, 2, 2, 2]);
  assert.equal(resumo.pontuacao_distribuida, 10);
  assert.equal(resumo.pontuacao_restante, 0);
  assert.equal(resumo.completa, true, JSON.stringify(resumo.pendencias));
  assert.equal(questoes[0].alternativas.find(a => a.correta).texto, "Noé");
  assert.deepEqual(questoes[2].alternativas.map(a => a.texto), ["Verdadeiro", "Falso"]);
  assert.deepEqual(questoes[4].lacunas.respostas, [["Belém", "Belem"], ["Davi"]]);
  assert.equal(questoes[0].referencia_biblica, "Gênesis 6:14");
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_eventos WHERE avaliacao_id=? AND tipo='QUESTAO_CRIADA'").get(a.id).n, 5);
  assert.equal((await call("prof1", "GET", "/api/avaliacoes/" + a.id)).body.total_questoes, 5);
  // 3 questões em 10 pontos: 3,34 + 3,33 + 3,33
  const b = await draft(call);
  for (const q of [MC, VF, DISC]) last = await call("prof1", "POST", Q(b.id), q);
  assert.deepEqual(last.body.questoes.map(q => q.pontuacao), [3.34, 3.33, 3.33]);
  // Alterar a pontuação máxima redistribui
  const changed = await call("prof1", "PATCH", "/api/avaliacoes/" + b.id, {versao: b.versao, pontuacao_maxima: 30, nota_minima: 18});
  assert.equal(changed.status, 200);
  assert.deepEqual((await call("prof1", "GET", Q(b.id))).body.questoes.map(q => q.pontuacao), [10, 10, 10]);
 } finally { db.close(); }
});

test("edita, duplica, exclui e reordena com controle de versão", async () => {
 const {db, call} = await setup();
 try {
  const a = await draft(call);
  await call("prof1", "POST", Q(a.id), MC);
  const r = await call("prof1", "POST", Q(a.id), DISC);
  const [q1, q2] = r.body.questoes;
  const edit = await call("prof1", "PATCH", Q(a.id) + "/" + q1.id, {versao: q1.versao, enunciado: "Quem construiu a arca de Noé?", alternativas: [{texto: "Noé"}, {texto: "Moisés", correta: true}]});
  assert.equal(edit.status, 200, JSON.stringify(edit.body));
  const e1 = edit.body.questoes[0];
  assert.equal(e1.versao, 2);
  assert.equal(e1.alternativas.length, 2);
  assert.equal(e1.alternativas.find(x => x.correta).texto, "Moisés");
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_alternativas WHERE questao_id=?").get(q1.id).n, 2, "alternativas antigas substituídas");
  const stale = await call("prof1", "PATCH", Q(a.id) + "/" + q1.id, {versao: 1, enunciado: "Versão velha"});
  assert.equal(stale.status, 409);
  assert.equal(stale.body.versao_atual, 2);
  assert.equal((await call("prof1", "PATCH", Q(a.id) + "/" + q1.id, {versao: 2, alternativas: [{texto: "A", correta: true}, {texto: "B", correta: true}]})).status, 400, "duas corretas");

  const dup = await call("prof1", "POST", Q(a.id) + "/" + q1.id + "/duplicar");
  assert.equal(dup.status, 201);
  assert.deepEqual(dup.body.questoes.map(q => q.enunciado), ["Quem construiu a arca de Noé?", "Quem construiu a arca de Noé?", DISC.enunciado], "cópia logo abaixo da original");
  const copy = dup.body.questoes[1];
  assert.notEqual(copy.id, q1.id);
  assert.equal(copy.origem_questao_id, q1.id);
  assert.notDeepEqual(copy.alternativas.map(x => x.id), e1.alternativas.map(x => x.id), "alternativas copiadas, não compartilhadas");
  assert.deepEqual(dup.body.questoes.map(q => q.pontuacao), [3.34, 3.33, 3.33]);

  const order = [q2.id, copy.id, q1.id];
  const re = await call("prof1", "POST", Q(a.id) + "/ordem", {ids: order});
  assert.equal(re.status, 200);
  assert.deepEqual(re.body.questoes.map(q => q.id), order);
  assert.equal((await call("prof1", "POST", Q(a.id) + "/ordem", {ids: [q2.id, q1.id]})).status, 409, "lista incompleta");
  assert.equal((await call("prof1", "POST", Q(a.id) + "/ordem", {ids: [q2.id, q2.id, q1.id]})).status, 400);

  assert.equal((await call("prof1", "DELETE", Q(a.id) + "/" + copy.id, {versao: 99})).status, 409);
  const del = await call("prof1", "DELETE", Q(a.id) + "/" + copy.id, {versao: copy.versao});
  assert.equal(del.status, 200);
  assert.equal(del.body.questoes.length, 2);
  assert.deepEqual(del.body.questoes.map(q => q.pontuacao), [5, 5]);
  const row = db.prepare("SELECT excluida_em FROM avaliacao_questoes WHERE id=?").get(copy.id);
  assert.ok(row.excluida_em, "exclusão lógica preserva a linha");
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_alternativas WHERE questao_id=?").get(copy.id).n, 2);
  assert.equal((await call("prof1", "PATCH", Q(a.id) + "/" + copy.id, {versao: 2, enunciado: "x"})).status, 404);
  const tipos = db.prepare("SELECT tipo FROM avaliacao_eventos WHERE avaliacao_id=? ORDER BY created_at").all(a.id).map(r => r.tipo);
  for (const t of ["QUESTAO_ATUALIZADA", "QUESTAO_DUPLICADA", "QUESTOES_REORDENADAS", "QUESTAO_EXCLUIDA"]) assert.ok(tipos.includes(t), "auditoria sem " + t);
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length, 0);
 } finally { db.close(); }
});

test("distribuição manual permite valores diferentes e sinaliza inconsistências", async () => {
 const {db, call} = await setup();
 try {
  const a = await draft(call);
  await call("prof1", "POST", Q(a.id), MC);
  let r = await call("prof1", "POST", Q(a.id), DISC);
  assert.equal((await call("prof1", "POST", "/api/avaliacoes/" + a.id + "/distribuicao", {modo: "OUTRO"})).status, 400);
  r = await call("prof1", "POST", "/api/avaliacoes/" + a.id + "/distribuicao", {modo: "MANUAL"});
  assert.equal(r.body.avaliacao.distribuicao_pontos, "MANUAL");
  const [q1, q2] = r.body.questoes;
  r = await call("prof1", "PATCH", Q(a.id) + "/" + q1.id, {versao: q1.versao, pontuacao: 7.5});
  assert.equal(r.body.questoes[0].pontuacao, 7.5);
  assert.equal(r.body.resumo.pontuacao_restante, -2.5);
  assert.equal(r.body.resumo.completa, false);
  r = await call("prof1", "PATCH", Q(a.id) + "/" + q2.id, {versao: q2.versao, pontuacao: 2.5});
  assert.equal(r.body.resumo.pontuacao_restante, 0);
  assert.equal(r.body.resumo.completa, true);
  assert.equal((await call("prof1", "PATCH", Q(a.id) + "/" + q2.id, {versao: q2.versao + 1, pontuacao: -1})).status, 400);
  // Nova questão no modo manual não altera as demais
  r = await call("prof1", "POST", Q(a.id), {...VF, pontuacao: 0});
  assert.deepEqual(r.body.questoes.map(q => q.pontuacao), [7.5, 2.5, 0]);
  assert.ok(r.body.questoes[2].pendencias.includes("Pontuação zerada."));
  // "Distribuir igualmente" mantendo o modo manual
  r = await call("prof1", "POST", "/api/avaliacoes/" + a.id + "/distribuicao", {modo: "MANUAL", igualar: true});
  assert.deepEqual(r.body.questoes.map(q => q.pontuacao), [3.34, 3.33, 3.33]);
  // Volta ao automático: pontuação enviada pelo cliente é ignorada
  r = await call("prof1", "POST", "/api/avaliacoes/" + a.id + "/distribuicao", {modo: "AUTOMATICA"});
  const q = r.body.questoes[0];
  r = await call("prof1", "PATCH", Q(a.id) + "/" + q.id, {versao: q.versao, pontuacao: 9});
  assert.equal(r.body.questoes[0].pontuacao, 3.34);
  // Rascunho incompleto é salvo e sinalizado
  r = await call("prof1", "POST", Q(a.id), {tipo: "MULTIPLA_UMA", enunciado: "Sem gabarito", alternativas: [{texto: "A"}, {texto: "B"}]});
  assert.equal(r.status, 201);
  assert.ok(r.body.resumo.pendencias.some(p => /incompleta/.test(p)));
 } finally { db.close(); }
});

test("banco de questões: criar, pesquisar, filtrar, editar, duplicar e arquivar", async () => {
 const {db, call} = await setup();
 try {
  const B = "/api/avaliacoes/banco";
  const c1 = await call("prof1", "POST", B, {...MC, trimestre_id: TRI});
  assert.equal(c1.status, 201, JSON.stringify(c1.body));
  assert.equal(c1.body.pode_editar, true);
  await call("prof1", "POST", B, {...DISC, categoria: "Doutrina", dificuldade: "DIFICIL", referencia_biblica: "Efésios 2:8"});
  await call("superA", "POST", B, {...LAC, categoria: "Evangelhos", dificuldade: "MEDIO", referencia_biblica: "Lucas 2:4"});
  assert.equal((await call("prof1", "POST", B, {...MC, trimestre_id: "nao-existe"})).status, 400);
  const all = await call("prof2", "GET", B);
  assert.equal(all.body.items.length, 3, "professores da igreja compartilham o banco");
  assert.deepEqual(all.body.categorias, ["Antigo Testamento", "Doutrina", "Evangelhos"]);
  const find = async qs => (await call("prof1", "GET", B + "?" + qs)).body.items.map(i => i.enunciado);
  assert.deepEqual(await find("q=arca"), [MC.enunciado]);
  assert.deepEqual(await find("q=" + encodeURIComponent("100%")), [], "curinga escapado");
  assert.deepEqual(await find("tipo=LACUNAS"), [LAC.enunciado]);
  assert.deepEqual(await find("dificuldade=DIFICIL"), [DISC.enunciado]);
  assert.deepEqual(await find("categoria=Doutrina"), [DISC.enunciado]);
  assert.deepEqual(await find("referencia=" + encodeURIComponent("Lucas")), [LAC.enunciado]);
  assert.deepEqual(await find("trimestre_id=" + TRI), [MC.enunciado]);
  assert.equal((await call("prof1", "GET", B + "?tipo=XYZ")).status, 400);
  assert.equal((await call("prof1", "GET", B + "?situacao=todas")).status, 400);

  const own = c1.body;
  const others = all.body.items.find(i => i.enunciado === LAC.enunciado);
  assert.equal(all.body.items.find(i => i.id === others.id).pode_editar, false, "prof2 não edita questão do superintendente");
  assert.equal((await call("prof2", "PATCH", B + "/" + own.id, {versao: 1, enunciado: "Invasão"})).status, 403);
  assert.equal((await call("prof1", "PATCH", B + "/" + others.id, {versao: 1, enunciado: "Invasão"})).status, 403);
  const ed = await call("prof1", "PATCH", B + "/" + own.id, {versao: 1, enunciado: "Quem construiu a grande arca?"});
  assert.equal(ed.status, 200);
  assert.equal(ed.body.versao, 2);
  assert.equal((await call("prof1", "PATCH", B + "/" + own.id, {versao: 1, enunciado: "x"})).status, 409);
  assert.equal((await call("adminA", "PATCH", B + "/" + others.id, {versao: 1, categoria: "Natal"})).status, 200, "administração edita qualquer questão");

  const dup = await call("prof2", "POST", B + "/" + own.id + "/duplicar");
  assert.equal(dup.status, 201);
  assert.equal(dup.body.origem_questao_id, own.id);
  assert.equal(dup.body.pode_editar, true, "cópia pertence a quem duplicou");

  const arch = await call("prof1", "POST", B + "/" + own.id + "/arquivar", {versao: 2, arquivar: true});
  assert.equal(arch.status, 200);
  assert.equal(arch.body.arquivada, true);
  assert.ok(!(await call("prof1", "GET", B)).body.items.some(i => i.id === own.id), "arquivada sai da lista ativa");
  assert.deepEqual(await find("situacao=arquivadas"), ["Quem construiu a grande arca?"]);
  assert.equal((await call("prof1", "PATCH", B + "/" + own.id, {versao: 3, enunciado: "x"})).status, 409, "arquivada não é editada");
  assert.equal((await call("prof1", "POST", B + "/" + own.id + "/arquivar", {versao: 3, arquivar: false})).body.arquivada, false);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_questoes").get().n, 4, "nada é apagado");
  const tipos = db.prepare("SELECT tipo FROM avaliacao_eventos WHERE avaliacao_id IS NULL").all().map(r => r.tipo);
  for (const t of ["BANCO_QUESTAO_CRIADA", "BANCO_QUESTAO_ATUALIZADA", "BANCO_QUESTAO_DUPLICADA", "BANCO_QUESTAO_ARQUIVADA", "BANCO_QUESTAO_REATIVADA"]) assert.ok(tipos.includes(t), "auditoria sem " + t);
 } finally { db.close(); }
});

test("importação do banco cria cópia independente e salvar no banco também", async () => {
 const {db, call} = await setup();
 try {
  const B = "/api/avaliacoes/banco";
  const bank1 = (await call("prof1", "POST", B, MC)).body;
  const bank2 = (await call("prof1", "POST", B, LAC)).body;
  const a = await draft(call);
  await call("prof1", "POST", Q(a.id), DISC);
  const imp = await call("prof1", "POST", Q(a.id) + "/importar", {ids: [bank1.id, bank2.id]});
  assert.equal(imp.status, 201, JSON.stringify(imp.body));
  assert.equal(imp.body.importadas, 2);
  assert.deepEqual(imp.body.questoes.map(q => q.tipo), ["DISCURSIVA", "MULTIPLA_UMA", "LACUNAS"]);
  const copy = imp.body.questoes[1];
  assert.notEqual(copy.id, bank1.id);
  assert.equal(copy.origem_questao_id, bank1.id);
  // Alteração posterior no banco não modifica a avaliação
  await call("prof1", "PATCH", B + "/" + bank1.id, {versao: 1, enunciado: "Alterada no banco", alternativas: [{texto: "Outra", correta: true}, {texto: "B"}]});
  const after = (await call("prof1", "GET", Q(a.id))).body.questoes[1];
  assert.equal(after.enunciado, MC.enunciado);
  assert.equal(after.alternativas.find(x => x.correta).texto, "Noé");
  // E alteração na avaliação não modifica o banco
  await call("prof1", "PATCH", Q(a.id) + "/" + copy.id, {versao: copy.versao, enunciado: "Alterada na avaliação"});
  assert.equal((await call("prof1", "GET", B + "/" + bank1.id)).body.enunciado, "Alterada no banco");
  // Importar arquivada ou inexistente falha sem importar nada
  await call("prof1", "POST", B + "/" + bank2.id + "/arquivar", {versao: 1, arquivar: true});
  const before = db.prepare("SELECT count(*) n FROM avaliacao_questoes WHERE avaliacao_id=?").get(a.id).n;
  assert.equal((await call("prof1", "POST", Q(a.id) + "/importar", {ids: [bank1.id, bank2.id]})).status, 400);
  assert.equal((await call("prof1", "POST", Q(a.id) + "/importar", {ids: []})).status, 400);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_questoes WHERE avaliacao_id=?").get(a.id).n, before);
  // Salvar questão da avaliação no banco
  const disc = imp.body.questoes[0];
  const saved = await call("prof1", "POST", Q(a.id) + "/" + disc.id + "/banco");
  assert.equal(saved.status, 201);
  const again = await call("prof1", "POST", Q(a.id) + "/" + disc.id + "/banco");
  assert.equal(again.body.banco_questao_id, saved.body.banco_questao_id, "reenvio não duplica");
  const bankCopy = (await call("prof1", "GET", B + "/" + saved.body.banco_questao_id)).body;
  assert.equal(bankCopy.enunciado, DISC.enunciado);
  assert.equal(bankCopy.trimestre_id, TRI, "herda o trimestre da avaliação");
  assert.equal(bankCopy.criterios_correcao, DISC.criterios_correcao);
 } finally { db.close(); }
});

test("pré-visualização não grava nada e só mostra gabarito ao gestor quando pedido", async () => {
 const {db, call} = await setup();
 try {
  const a = await draft(call);
  for (const q of [MC, LAC, DISC]) await call("prof1", "POST", Q(a.id), q);
  const counts = () => db.prepare("SELECT (SELECT count(*) FROM avaliacao_tentativas)+(SELECT count(*) FROM avaliacao_respostas)+(SELECT count(*) FROM avaliacao_eventos) n").get().n;
  const before = counts();
  const p = await call("prof1", "GET", "/api/avaliacoes/" + a.id + "/previa");
  assert.equal(p.status, 200);
  assert.equal(p.body.gabarito, false);
  assert.equal(p.body.avaliacao.titulo, a.titulo);
  assert.equal(p.body.questoes.length, 3);
  const raw = JSON.stringify(p.body.questoes);
  for (const secret of ["correta", "Belém", "Favor imerecido", "Efésios 2:8", "Ef 2:8-9", "lacunas\":{"]) assert.ok(!raw.includes(secret), "vazou " + secret);
  const g = await call("prof1", "GET", "/api/avaliacoes/" + a.id + "/previa?gabarito=1");
  assert.equal(g.body.questoes[0].alternativas.find(x => x.correta).texto, "Noé");
  assert.equal(counts(), before, "pré-visualização não cria tentativas, respostas nem eventos");
  assert.equal((await call("aluno1", "GET", "/api/avaliacoes/" + a.id + "/previa")).status, 403);
  assert.equal((await call("aluno1", "GET", "/api/avaliacoes/" + a.id + "/previa?gabarito=1")).status, 403);
  assert.equal((await call("aluno1", "GET", Q(a.id))).status, 403, "aluno não lê o editor");
  assert.equal((await call("aluno1", "GET", "/api/avaliacoes/banco")).status, 403);
  // Mesmo uma avaliação liberada não expõe questões ao aluno pela API de detalhe
  db.prepare("UPDATE avaliacoes SET status='LIBERADA' WHERE id=?").run(a.id);
  const det = await call("aluno1", "GET", "/api/avaliacoes/" + a.id);
  assert.equal(det.status, 200);
  assert.ok(!("questoes" in det.body) && !JSON.stringify(det.body).includes("Noé"));
 } finally { db.close(); }
});

test("isolamento entre igrejas e permissões por classe", async () => {
 const {db, call} = await setup();
 try {
  const a = await draft(call);
  const q = (await call("prof1", "POST", Q(a.id), MC)).body.questoes[0];
  const bank = (await call("prof1", "POST", "/api/avaliacoes/banco", DISC)).body;
  // Outra igreja
  assert.equal((await call("adminB", "GET", Q(a.id))).status, 404);
  assert.equal((await call("adminB", "POST", Q(a.id), MC)).status, 404);
  assert.equal((await call("adminB", "PATCH", Q(a.id) + "/" + q.id, {versao: 1, enunciado: "x"})).status, 404);
  assert.equal((await call("adminB", "GET", "/api/avaliacoes/" + a.id + "/previa?gabarito=1")).status, 404);
  assert.equal((await call("adminB", "GET", "/api/avaliacoes/banco/" + bank.id)).status, 404);
  assert.equal((await call("adminB", "GET", "/api/avaliacoes/banco")).body.items.length, 0);
  assert.equal((await call("adminB", "POST", "/api/avaliacoes/banco/" + bank.id + "/duplicar")).status, 404);
  const bAssessment = (await call("adminB", "POST", "/api/avaliacoes", {titulo: "Prova B", classes: [(await call("adminB", "GET", "/api/avaliacoes/escopo")).body.classes[0].id]})).body;
  assert.equal((await call("adminB", "POST", Q(bAssessment.id) + "/importar", {ids: [bank.id]})).status, 400, "não importa do banco de outra igreja");
  // Outra classe: prof2 não vê nem altera a avaliação da classe do prof1
  assert.equal((await call("prof2", "GET", Q(a.id))).status, 404);
  assert.equal((await call("prof2", "POST", Q(a.id), MC)).status, 404);
  assert.equal((await call("prof2", "POST", Q(a.id) + "/" + q.id + "/duplicar")).status, 404);
  assert.equal((await call("prof2", "POST", "/api/avaliacoes/" + a.id + "/distribuicao", {modo: "MANUAL"})).status, 404);
  // Superintendente vê e edita; avaliação de outro professor em classe própria é somente leitura
  assert.equal((await call("superA", "GET", Q(a.id))).body.pode_editar, true);
  const prof2Own = await call("prof2", "POST", "/api/avaliacoes", newAssessment({classes: [C2]}));
  const adminAssess = (await call("adminA", "POST", "/api/avaliacoes", newAssessment({classes: [C2]}))).body;
  assert.equal((await call("prof2", "GET", Q(adminAssess.id))).body.pode_editar, false);
  assert.equal((await call("prof2", "POST", Q(adminAssess.id), MC)).status, 403);
  assert.equal((await call("prof2", "POST", Q(prof2Own.body.id), MC)).status, 201);
  // Questão de uma avaliação não pode ser manipulada pela rota de outra
  assert.equal((await call("prof2", "PATCH", Q(prof2Own.body.id) + "/" + q.id, {versao: 1, enunciado: "x"})).status, 404);
  assert.equal((await call("superA", "PATCH", Q(adminAssess.id) + "/" + q.id, {versao: 1, enunciado: "x"})).status, 404);
  assert.equal((await call("prof1", "GET", "/api/avaliacoes/banco/" + q.id)).status, 404, "questão de avaliação não aparece como do banco");
  // Questões de avaliação liberada não podem ser alteradas
  db.prepare("UPDATE avaliacoes SET status='LIBERADA' WHERE id=?").run(a.id);
  assert.equal((await call("prof1", "POST", Q(a.id), MC)).status, 409);
  assert.equal((await call("prof1", "PATCH", Q(a.id) + "/" + q.id, {versao: 1, enunciado: "x"})).status, 409);
  assert.equal((await call("prof1", "DELETE", Q(a.id) + "/" + q.id, {versao: 1})).status, 409);
  assert.equal((await call("prof1", "POST", Q(a.id) + "/ordem", {ids: [q.id]})).status, 409);
  assert.equal((await call("prof1", "GET", Q(a.id))).body.pode_editar, false);
  assert.equal((await call("prof1", "POST", Q(a.id) + "/" + q.id + "/banco")).status, 201, "salvar no banco continua permitido");
  // Origem estranha e entradas maliciosas
  assert.equal((await call("prof1", "POST", "/api/avaliacoes/banco", MC, {Origin: "https://malicioso.example"})).status, 403);
  assert.equal((await call("prof1", "GET", "/api/avaliacoes/banco?q=" + encodeURIComponent("' OR 1=1 --"))).status, 200);
  assert.equal((await call("prof1", "GET", "/api/avaliacoes/banco/x'--")).status, 400);
  assert.equal((await call("prof1", "PATCH", Q(a.id) + "/x'--", {versao: 1})).status, 400);
 } finally { db.close(); }
});

test("concorrência: duas edições simultâneas da mesma questão aplicam apenas uma", async () => {
 const {db, DB, call} = await setup();
 try {
  const a = await draft(call);
  const q = (await call("prof1", "POST", Q(a.id), MC)).body.questoes[0];
  const [x, y] = await Promise.all([
   call("prof1", "PATCH", Q(a.id) + "/" + q.id, {versao: q.versao, enunciado: "Primeira", alternativas: [{texto: "A", correta: true}, {texto: "B"}]}),
   call("superA", "PATCH", Q(a.id) + "/" + q.id, {versao: q.versao, enunciado: "Segunda", alternativas: [{texto: "C", correta: true}, {texto: "D"}, {texto: "E"}]})
  ]);
  assert.deepEqual([x.status, y.status].sort(), [200, 409]);
  const winner = x.status === 200 ? "Primeira" : "Segunda";
  const row = db.prepare("SELECT enunciado,versao FROM avaliacao_questoes WHERE id=?").get(q.id);
  assert.equal(row.enunciado, winner);
  assert.equal(row.versao, 2);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_alternativas WHERE questao_id=?").get(q.id).n, winner === "Primeira" ? 2 : 3, "sem mistura de alternativas");
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_eventos WHERE tipo='QUESTAO_ATUALIZADA'").get().n, 1);
  // Corrida entre a leitura e a gravação: outra pessoa altera no meio, nada parcial é aplicado
  const original = DB.batch.bind(DB);
  let injected = false;
  DB.batch = async ops => {
   if (!injected) { injected = true; db.prepare("UPDATE avaliacao_questoes SET versao=versao+1 WHERE id=?").run(q.id); }
   return original(ops);
  };
  const race = await call("prof1", "PATCH", Q(a.id) + "/" + q.id, {versao: 2, enunciado: "Perdida", alternativas: [{texto: "Z", correta: true}, {texto: "W"}]});
  DB.batch = original;
  assert.equal(race.status, 409);
  assert.equal(db.prepare("SELECT enunciado FROM avaliacao_questoes WHERE id=?").get(q.id).enunciado, winner);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_alternativas WHERE questao_id=? AND texto IN ('Z','W')").get(q.id).n, 0);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_eventos WHERE tipo='QUESTAO_ATUALIZADA'").get().n, 1);
 } finally { db.close(); }
});
