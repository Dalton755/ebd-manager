// Missão 06: motor de correção, notas e resultados pela API completa (permissões, isolamento, divulgação,
// revisão, anulação, concorrência, idempotência e proteção do gabarito).
import test from "node:test";
import assert from "node:assert/strict";
import {setup, newAssessment, C1, C2, TRI} from "./helpers/assessment-fixture.mjs";
import {syncGrading, gradeAttempt, recomputeResult} from "../worker/assessment-grading.mjs";

const A = id => "/api/avaliacoes/" + id;
const later = minutes => new Date(Date.now() + minutes * 60000).toISOString();
const Q = {
 unica: {tipo: "MULTIPLA_UMA", enunciado: "Quem construiu a arca?", alternativas: [{texto: "Noé", correta: true}, {texto: "Moisés"}], referencia_biblica: "Gênesis 6:14", explicacao: "Gênesis 6 narra a construção."},
 varias: {tipo: "MULTIPLA_VARIAS", enunciado: "Quais foram apóstolos?", correcao_modo: "PROPORCIONAL", alternativas: [{texto: "Pedro", correta: true}, {texto: "João", correta: true}, {texto: "Tiago", correta: true}, {texto: "Saul"}]},
 vf: {tipo: "VERDADEIRO_FALSO", enunciado: "Jonas foi engolido por um grande peixe.", alternativas: [{correta: true}, {correta: false}]},
 lacunas: {tipo: "LACUNAS", enunciado: "No princípio era o ___ e o Verbo era ___.", lacunas: {respostas: [["Verbo", "Palavra"], ["Deus"]]}},
 disc: {tipo: "DISCURSIVA", enunciado: "Explique a graça.", resposta_esperada: "Favor imerecido.", criterios_correcao: "Citar Efésios 2:8."}
};
const ALL = [Q.unica, Q.varias, Q.vf, Q.lacunas, Q.disc];

async function published(call, who = "prof1", extra = {}, questions = ALL) {
 const r = await call(who, "POST", "/api/avaliacoes", newAssessment({pontuacao_maxima: 10, nota_minima: 6, trimestre_id: TRI, encerra_em: later(180), ...extra}));
 assert.equal(r.status, 201, JSON.stringify(r.body));
 for (const q of questions) assert.equal((await call(who, "POST", A(r.body.id) + "/questoes", q)).status, 201);
 const a = (await call(who, "GET", A(r.body.id))).body;
 const p = await call(who, "POST", A(a.id) + "/publicar", {versao: a.versao, confirmacao: true});
 assert.equal(p.status, 200, JSON.stringify(p.body));
 return (await call(who, "GET", A(a.id))).body;
}

// Responde e entrega uma tentativa. `pick` recebe a questão (visão do aluno) e devolve a resposta usando textos.
async function attempt(call, who, id, pick) {
 const before = (await call(who, "GET", A(id) + "/tentativa")).body;
 const start = await call(who, "POST", A(id) + "/iniciar", {confirmacao: true, anterior_id: before.tentativa?.id ?? null});
 assert.ok([200, 201].includes(start.status), JSON.stringify(start.body));
 const t = start.body.tentativa;
 for (const q of t.questoes) {
  const byText = text => q.alternativas.find(x => x.texto === text)?.id;
  const value = pick(q, byText);
  if (value === undefined) continue;
  const s = await call(who, "PUT", A(id) + "/respostas", {tentativa_id: t.id, questao_id: q.id, resposta: value, sequencia_cliente: 1, marcada_revisao: false});
  assert.equal(s.status, 200, JSON.stringify(s.body));
 }
 const f = await call(who, "POST", A(id) + "/finalizar", {tentativa_id: t.id, confirmacao: true});
 assert.equal(f.status, 200, JSON.stringify(f.body));
 return t.id;
}

const good = (q, byText) => ({
 MULTIPLA_UMA: byText("Noé"), MULTIPLA_VARIAS: [byText("Pedro"), byText("João")].sort(), VERDADEIRO_FALSO: byText("Verdadeiro"),
 LACUNAS: ["  palavra ", "DEUS"], DISCURSIVA: "Graça é favor imerecido (Efésios 2:8)."
})[q.tipo];

test("correção automática no servidor, discursiva pendente, nota provisória oculta, correção manual, revisão e auditoria", async () => {
 const {db, call} = await setup();
 try {
  const a = await published(call, "prof1", {exibicao_resultado: "IMEDIATA"});
  const tid = await attempt(call, "aluno1", a.id, good);
  // Antes da correção humana: nada de nota para o aluno, nem por acesso direto.
  const pending = await call("aluno1", "GET", A(a.id) + "/resultado");
  assert.equal(pending.status, 200);
  assert.equal(pending.body.divulgado, false); assert.equal(pending.body.situacao_resultado, "EM_CORRECAO");
  assert.equal(pending.body.resultado, undefined); assert.equal(pending.body.questoes, undefined);
  assert.equal(pending.body.tentativas[0].nota, undefined);
  assert.doesNotMatch(JSON.stringify(pending.body), /Noé|Favor imerecido|correta|pontuacao/);
  // Central de correção.
  const dash = await call("prof1", "GET", "/api/avaliacoes/correcoes");
  assert.equal(dash.status, 200);
  assert.deepEqual([dash.body.indicadores.entregues, dash.body.indicadores.pendentes, dash.body.indicadores.corrigidas], [1, 1, 0]);
  assert.equal(dash.body.itens[0].tentativa_id, tid); assert.equal(dash.body.itens[0].classe, "Adultos"); assert.equal(dash.body.itens[0].aprovado, null);
  assert.equal((await call("prof1", "GET", "/api/avaliacoes/correcoes?situacao=CORRIGIDA")).body.itens.length, 0);
  assert.equal((await call("prof1", "GET", "/api/avaliacoes/correcoes?situacao=OUTRA")).status, 400);
  const view = await call("prof1", "GET", "/api/avaliacoes/correcoes/" + tid);
  assert.equal(view.status, 200, JSON.stringify(view.body));
  const byType = Object.fromEntries(view.body.questoes.map(q => [q.tipo, q]));
  assert.deepEqual([byType.MULTIPLA_UMA.correcao.pontuacao, byType.MULTIPLA_UMA.correcao.situacao], [2, "CORRETA"]);
  assert.deepEqual([byType.MULTIPLA_VARIAS.correcao.pontuacao, byType.MULTIPLA_VARIAS.correcao.situacao], [1.33, "PARCIAL"]);
  assert.equal(byType.VERDADEIRO_FALSO.correcao.pontuacao, 2);
  assert.equal(byType.LACUNAS.correcao.situacao, "CORRETA", "normalização de espaços, maiúsculas e resposta alternativa");
  assert.deepEqual([byType.DISCURSIVA.correcao.situacao, byType.DISCURSIVA.correcao.pontuacao], ["PENDENTE", null]);
  assert.equal(byType.DISCURSIVA.resposta_esperada, "Favor imerecido."); assert.equal(byType.DISCURSIVA.criterios_correcao, "Citar Efésios 2:8.");
  assert.equal(byType.MULTIPLA_UMA.referencia_biblica, "Gênesis 6:14");
  assert.equal(view.body.tentativa.correcao_status, "PENDENTE"); assert.equal(view.body.tentativa.aprovado, null, "nota provisória não é final");
  assert.equal(view.body.aluno.classe, "Adultos"); assert.equal(view.body.navegacao.total, 1);
  const disc = byType.DISCURSIVA;
  const save = body => call("prof1", "PUT", "/api/avaliacoes/correcoes/" + tid + "/questoes/" + disc.id, body);
  assert.equal((await save({versao: disc.correcao.versao, pontuacao: 2.5})).status, 400, "acima do valor da questão");
  assert.equal((await save({versao: disc.correcao.versao, pontuacao: -1})).status, 400, "negativa");
  // Correção parcial: feedback salvo primeiro, nota depois.
  const fb = await save({versao: disc.correcao.versao, feedback: "Boa citação bíblica."});
  assert.equal(fb.status, 200, JSON.stringify(fb.body));
  assert.equal(fb.body.tentativa.correcao_status, "PENDENTE");
  const v2 = fb.body.questoes.find(q => q.id === disc.id).correcao.versao;
  const ok = await save({versao: v2, pontuacao: 1.5, feedback: "Boa citação bíblica."});
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.tentativa.correcao_status, "CONCLUIDA");
  assert.equal(ok.body.tentativa.nota, 8.83); assert.equal(ok.body.tentativa.percentual, 88.3); assert.equal(ok.body.tentativa.aprovado, 1);
  assert.deepEqual([ok.body.tentativa.acertos, ok.body.tentativa.parciais, ok.body.tentativa.erros, ok.body.tentativa.nao_respondidas, ok.body.tentativa.pendentes], [3, 2, 0, 0, 0]);
  // Repetir o mesmo salvamento é idempotente; versão antiga com outro valor é conflito.
  assert.equal((await save({versao: v2, pontuacao: 1.5, feedback: "Boa citação bíblica."})).status, 200);
  assert.equal((await save({versao: v2, pontuacao: 1, feedback: "Outro"})).status, 409);
  // Revisão de correção concluída exige justificativa.
  const mc = ok.body.questoes.find(q => q.tipo === "MULTIPLA_UMA");
  const rev = body => call("prof1", "PUT", "/api/avaliacoes/correcoes/" + tid + "/questoes/" + mc.id, {versao: mc.correcao.versao, ...body});
  assert.equal((await rev({pontuacao: 1})).status, 400);
  const revised = await rev({pontuacao: 1, justificativa: "Resposta rasurada conferida na revisão."});
  assert.equal(revised.status, 200, JSON.stringify(revised.body));
  assert.equal(revised.body.tentativa.nota, 7.83);
  const hist = revised.body.historico.find(h => h.tipo === "REVISAO");
  assert.equal(hist.justificativa, "Resposta rasurada conferida na revisão."); assert.equal(hist.pontuacao_anterior, 2); assert.equal(hist.pontuacao_nova, 1);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_correcao_historico WHERE tentativa_id=? AND tipo='AUTOMATICA'").get(tid).n, 5);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_eventos WHERE avaliacao_id=? AND tipo='CORRECAO_REVISADA'").get(a.id).n, 1);
  // Divulgação automática após a correção completa, sem gabarito enquanto a avaliação está aberta.
  const res = await call("aluno1", "GET", A(a.id) + "/resultado");
  assert.equal(res.body.divulgado, true);
  assert.equal(res.body.resultado.nota, 7.83); assert.equal(res.body.resultado.aprovado, true); assert.equal(res.body.resultado.percentual, 78.3);
  const sd = res.body.questoes.find(q => q.tipo === "DISCURSIVA");
  assert.equal(sd.feedback, "Boa citação bíblica."); assert.equal(sd.pontuacao, 1.5); assert.equal(sd.resposta, "Graça é favor imerecido (Efésios 2:8).");
  assert.equal(res.body.questoes.find(q => q.tipo === "MULTIPLA_UMA").referencia_biblica, "Gênesis 6:14");
  assert.doesNotMatch(JSON.stringify(res.body), /"correta"|Favor imerecido|Gênesis 6 narra|criterios/, "gabarito e explicações protegidos");
  const list = await call("aluno1", "GET", "/api/avaliacoes/resultados");
  assert.equal(list.body.items[0].nota, 7.83); assert.equal(list.body.items[0].situacao_resultado, "DIVULGADO");
  // Respostas entregues imutáveis.
  const q0 = view.body.questoes[0];
  assert.equal((await call("aluno1", "PUT", A(a.id) + "/respostas", {tentativa_id: tid, questao_id: q0.id, resposta: null, sequencia_cliente: 9, marcada_revisao: false})).status, 409);
  assert.throws(() => db.prepare("UPDATE avaliacao_respostas SET resposta_json='null' WHERE tentativa_id=?").run(tid), /imutavel/);
  const dash2 = await call("prof1", "GET", "/api/avaliacoes/correcoes");
  assert.deepEqual([dash2.body.indicadores.corrigidas, dash2.body.indicadores.divulgados, dash2.body.indicadores.aprovados, dash2.body.indicadores.media_aproveitamento], [1, 1, 1, 78.3]);
 } finally { db.close(); }
});

test("permissões por perfil, classe e igreja na correção e nos resultados", async () => {
 const {db, call} = await setup();
 try {
  const a = await published(call, "prof1", {exibicao_resultado: "IMEDIATA"});
  const tid = await attempt(call, "aluno1", a.id, good);
  const path = "/api/avaliacoes/correcoes/" + tid;
  assert.equal((await call("adminA", "GET", path)).status, 200, "administrador da igreja");
  assert.equal((await call("superA", "GET", path)).status, 200, "superintendente");
  assert.equal((await call("prof2", "GET", path)).status, 404, "professor de outra classe");
  assert.equal((await call("prof2", "GET", "/api/avaliacoes/correcoes")).body.itens.length, 0);
  assert.equal((await call("adminB", "GET", path)).status, 404, "outra igreja");
  assert.equal((await call("adminB", "GET", "/api/avaliacoes/correcoes")).body.indicadores.entregues, 0);
  assert.equal((await call("adminB", "GET", A(a.id) + "/resultados")).status, 404);
  for (const who of ["aluno1", "pastorA"]) assert.ok([403].includes((await call(who, "GET", "/api/avaliacoes/correcoes")).status), who);
  assert.equal((await call("aluno1", "GET", path)).status, 403);
  assert.equal((await call("aluno1", "GET", A(a.id) + "/resultados")).status, 403);
  assert.equal((await call("aluno1", "POST", A(a.id) + "/divulgar", {versao: 1, confirmacao: true})).status, 403);
  assert.equal((await call("aluno2", "GET", A(a.id) + "/resultado")).status, 404, "aluno de outra classe");
  assert.equal((await call("alunoB", "GET", A(a.id) + "/resultado")).status, 404, "aluno de outra igreja");
  assert.equal((await call("prof1", "GET", A(a.id) + "/resultado")).status, 403, "área do aluno");
  assert.equal((await call("prof1", "GET", "/api/avaliacoes/resultados")).status, 403);
  const r = (await call("adminA", "GET", A(a.id) + "/resultados")).body;
  assert.equal(r.avaliacao.pode_gerenciar, true);
  // Professor de outra classe não divulga nem anula.
  assert.equal((await call("prof2", "PUT", A(a.id) + "/divulgacao", {versao: r.avaliacao.versao, divulgacao_modo: "MANUAL"})).status, 404);
  const disc = (await call("prof1", "GET", path)).body.questoes.find(q => q.tipo === "DISCURSIVA");
  assert.equal((await call("prof2", "PUT", path + "/questoes/" + disc.id, {versao: 1, pontuacao: 1})).status, 404);
  assert.equal((await call("aluno1", "PUT", path + "/questoes/" + disc.id, {versao: 1, pontuacao: 2})).status, 403);
  assert.equal(db.prepare("SELECT situacao FROM avaliacao_correcao_itens WHERE tentativa_id=? AND questao_id=?").get(tid, disc.id).situacao, "PENDENTE");
 } finally { db.close(); }
});

test("divulgação manual, agendada e proteção do gabarito contra acesso direto", async () => {
 const {db, call} = await setup();
 try {
  const a = await published(call, "prof1", {exibicao_resultado: "MANUAL", exibir_respostas: true}, [Q.unica, Q.vf]);
  await attempt(call, "aluno1", a.id, good);
  let st = (await call("aluno1", "GET", A(a.id) + "/resultado")).body;
  assert.equal(st.divulgado, false); assert.equal(st.situacao_resultado, "AGUARDANDO_DIVULGACAO");
  assert.doesNotMatch(JSON.stringify(st), /Noé|"nota":\d|correta/);
  let r = (await call("prof1", "GET", A(a.id) + "/resultados")).body;
  assert.equal(r.divulgacao.modo, "MANUAL"); assert.equal(r.indicadores.finais, 1); assert.equal(r.indicadores.divulgados, 0);
  assert.equal((await call("prof1", "POST", A(a.id) + "/divulgar", {versao: r.avaliacao.versao})).status, 400, "exige confirmação");
  r = (await call("prof1", "POST", A(a.id) + "/divulgar", {versao: r.avaliacao.versao, confirmacao: true})).body;
  assert.equal(r.indicadores.divulgados, 1);
  st = (await call("aluno1", "GET", A(a.id) + "/resultado")).body;
  assert.equal(st.divulgado, true); assert.equal(st.resultado.nota, 10);
  assert.doesNotMatch(JSON.stringify(st), /"correta"/, "gabarito só após o encerramento");
  // Ocultar novamente.
  r = (await call("prof1", "POST", A(a.id) + "/ocultar-resultados", {versao: r.avaliacao.versao, confirmacao: true})).body;
  assert.equal((await call("aluno1", "GET", A(a.id) + "/resultado")).body.divulgado, false);
  // Agendada: futura não divulga; vencida (horário do servidor) divulga.
  const future = later(60);
  r = (await call("prof1", "PUT", A(a.id) + "/divulgacao", {versao: r.avaliacao.versao, divulgacao_modo: "AGENDADA", divulgacao_em: future, exibir_explicacoes: true})).body;
  assert.equal(r.divulgacao.modo, "AGENDADA"); assert.equal(r.divulgacao.em, future);
  st = (await call("aluno1", "GET", A(a.id) + "/resultado")).body;
  assert.equal(st.divulgado, false); assert.equal(st.divulgacao_prevista, future);
  db.prepare("UPDATE avaliacoes SET divulgacao_em=? WHERE id=?").run(new Date(Date.now() - 1000).toISOString(), a.id);
  assert.equal((await call("aluno1", "GET", A(a.id) + "/resultado")).body.divulgado, true);
  assert.ok(db.prepare("SELECT publicado_em FROM avaliacao_resultados WHERE avaliacao_id=?").get(a.id).publicado_em, "publicação registrada");
  // Após o encerramento o gabarito e as explicações aparecem (configurados).
  const d = (await call("prof1", "GET", A(a.id))).body;
  assert.equal((await call("prof1", "POST", A(a.id) + "/encerrar", {versao: d.versao, confirmacao: true})).status, 200);
  st = (await call("aluno1", "GET", A(a.id) + "/resultado")).body;
  const mc = st.questoes.find(q => q.tipo === "MULTIPLA_UMA");
  assert.equal(mc.alternativas.find(x => x.correta).texto, "Noé"); assert.equal(mc.explicacao, "Gênesis 6 narra a construção.");
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_eventos WHERE avaliacao_id=? AND tipo IN ('RESULTADOS_DIVULGADOS','RESULTADOS_OCULTOS','DIVULGACAO_CONFIGURADA')").get(a.id).n, 3);
 } finally { db.close(); }
});

test("múltiplas tentativas preservam histórico e aplicam a política de nota (média)", async () => {
 const {db, call, env} = await setup();
 try {
  const a = await published(call, "prof1", {exibicao_resultado: "IMEDIATA", tentativas_max: 3, politica_nota: "MEDIA"}, [{...Q.unica, obrigatoria: false}, Q.vf]);
  const t1 = await attempt(call, "aluno1", a.id, good);
  const t2 = await attempt(call, "aluno1", a.id, (q, byText) => q.tipo === "MULTIPLA_UMA" ? byText("Moisés") : byText("Verdadeiro"));
  const t3 = await attempt(call, "aluno1", a.id, (q, byText) => q.tipo === "MULTIPLA_UMA" ? null : byText("Falso")); // em branco e errada
  const rows = db.prepare("SELECT id,nota,correcao_status FROM avaliacao_tentativas WHERE avaliacao_id=? ORDER BY numero").all(a.id);
  assert.deepEqual(rows.map(r => [r.id, r.nota, r.correcao_status]), [[t1, 10, "CONCLUIDA"], [t2, 5, "CONCLUIDA"], [t3, 0, "CONCLUIDA"]]);
  const res = (await call("aluno1", "GET", A(a.id) + "/resultado")).body;
  assert.equal(res.resultado.nota, 5, "média de 10, 5 e 0"); assert.equal(res.resultado.aprovado, false); assert.equal(res.resultado.tentativas, 3);
  assert.deepEqual(res.tentativas.map(t => t.nota), [10, 5, 0]);
  assert.equal(res.tentativa_detalhada.nao_respondidas, 1); assert.equal(res.tentativa_detalhada.erros, 1);
  const other = (await call("aluno1", "GET", A(a.id) + "/resultado?tentativa=" + t1)).body;
  assert.equal(other.tentativa_detalhada.nota, 10);
  // Mudança de política recalcula sem perder tentativas (maior nota).
  db.prepare("UPDATE avaliacoes SET politica_nota='MAIOR' WHERE id=?").run(a.id);
  const row = db.prepare("SELECT * FROM avaliacoes WHERE id=?").get(a.id);
  const maior = await recomputeResult(env, row.igreja_id, {...row, politica_nota: "MAIOR"}, db.prepare("SELECT pessoa_id FROM avaliacao_tentativas WHERE id=?").get(t1).pessoa_id, {escala: 10, nota_minima: 6});
  assert.equal(maior.tentativa_id, t1); assert.equal(maior.nota_cent, 1000); assert.equal(maior.aprovado, 1);
  db.prepare("UPDATE avaliacoes SET politica_nota='ULTIMA' WHERE id=?").run(a.id);
  const ultima = await recomputeResult(env, row.igreja_id, {...row, politica_nota: "ULTIMA"}, db.prepare("SELECT pessoa_id FROM avaliacao_tentativas WHERE id=?").get(t1).pessoa_id, {escala: 10, nota_minima: 6});
  assert.equal(ultima.tentativa_id, t3); assert.equal(ultima.nota_cent, 0);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_tentativas WHERE avaliacao_id=?").get(a.id).n, 3, "tentativas preservadas");
 } finally { db.close(); }
});

test("anulação de questão: simulação sem efeitos, justificativa, duas políticas, recálculo e preservação", async () => {
 const {db, call} = await setup();
 try {
  const a = await published(call, "adminA", {classes: [C1, C2], exibicao_resultado: "IMEDIATA", nota_minima: 6}, [Q.unica, Q.vf]);
  await attempt(call, "aluno1", a.id, (q, byText) => q.tipo === "MULTIPLA_UMA" ? byText("Moisés") : byText("Verdadeiro")); // 5
  await attempt(call, "aluno2", a.id, good); // 10
  const hash = db.prepare("SELECT hash,questoes_json FROM avaliacao_versoes WHERE avaliacao_id=?").get(a.id);
  const answers = db.prepare("SELECT resposta_json FROM avaliacao_respostas ORDER BY id").all().map(r => r.resposta_json);
  let r = (await call("adminA", "GET", A(a.id) + "/resultados")).body;
  const mc = r.questoes.find(q => q.tipo === "MULTIPLA_UMA");
  assert.equal(r.indicadores.aprovados, 1); assert.equal(r.indicadores.abaixo_minima, 1);
  const sim = await call("adminA", "POST", A(a.id) + "/anulacoes/simulacao", {questao_id: mc.id, politica: "PONTUACAO_INTEGRAL"});
  assert.equal(sim.status, 200, JSON.stringify(sim.body));
  assert.deepEqual([sim.body.simulacao.aprovados_antes, sim.body.simulacao.aprovados_depois, sim.body.simulacao.media_antes, sim.body.simulacao.media_depois, sim.body.simulacao.mudam_situacao], [1, 2, 7.5, 10, 1]);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_anulacoes").get().n, 0, "simulação não grava");
  assert.equal((await call("adminA", "GET", A(a.id) + "/resultados")).body.indicadores.aprovados, 1);
  const dis = await call("adminA", "POST", A(a.id) + "/anulacoes/simulacao", {questao_id: mc.id, politica: "DESCONSIDERAR"});
  assert.deepEqual(dis.body.simulacao.alunos.map(x => x.depois.nota).sort(), [10, 10], "recálculo proporcional sobre a questão restante");
  assert.equal((await call("adminA", "POST", A(a.id) + "/anulacoes", {questao_id: mc.id, politica: "DESCONSIDERAR", confirmacao: true})).status, 400, "justificativa obrigatória");
  assert.equal((await call("adminA", "POST", A(a.id) + "/anulacoes", {questao_id: mc.id, politica: "DESCONSIDERAR", justificativa: "Enunciado ambíguo."})).status, 400, "confirmação obrigatória");
  assert.equal((await call("prof1", "POST", A(a.id) + "/anulacoes", {questao_id: mc.id, politica: "DESCONSIDERAR", justificativa: "Enunciado ambíguo.", confirmacao: true})).status, 403, "professor que não criou");
  r = (await call("adminA", "POST", A(a.id) + "/anulacoes", {questao_id: mc.id, politica: "DESCONSIDERAR", justificativa: "Enunciado ambíguo.", confirmacao: true})).body;
  assert.equal(r.indicadores.aprovados, 2); assert.equal(r.anulacoes.length, 1); assert.equal(r.anulacoes[0].resumo.aprovados_depois, 2);
  assert.equal(r.alunos.find(x => x.nome === "aluno1").nota, 10);
  assert.equal((await call("adminA", "POST", A(a.id) + "/anulacoes", {questao_id: mc.id, politica: "PONTUACAO_INTEGRAL", justificativa: "Outra justificativa.", confirmacao: true})).status, 409, "já anulada");
  const vf = r.questoes.find(q => q.tipo === "VERDADEIRO_FALSO");
  assert.equal((await call("adminA", "POST", A(a.id) + "/anulacoes", {questao_id: vf.id, politica: "DESCONSIDERAR", justificativa: "Tentativa de anular tudo.", confirmacao: true})).status, 409, "não desconsidera todas");
  // Gabarito publicado, respostas originais e trilha preservados.
  assert.deepEqual(db.prepare("SELECT hash,questoes_json FROM avaliacao_versoes WHERE avaliacao_id=?").get(a.id), hash);
  assert.deepEqual(db.prepare("SELECT resposta_json FROM avaliacao_respostas ORDER BY id").all().map(x => x.resposta_json), answers);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_correcao_historico WHERE tipo='ANULACAO'").get().n, 2);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_correcao_historico WHERE tipo='AUTOMATICA'").get().n, 4, "correções anteriores preservadas");
  // Questão anulada não aceita nova correção; aluno vê a questão como anulada.
  const tid = db.prepare("SELECT id FROM avaliacao_tentativas WHERE pessoa_id=(SELECT pessoa_id FROM avaliacao_resultados WHERE nota=10 LIMIT 1) LIMIT 1").get().id;
  const it = db.prepare("SELECT versao FROM avaliacao_correcao_itens WHERE tentativa_id=? AND questao_id=?").get(tid, mc.id);
  assert.equal((await call("adminA", "PUT", "/api/avaliacoes/correcoes/" + tid + "/questoes/" + mc.id, {versao: it.versao, pontuacao: 1, justificativa: "Teste de revisão anulada."})).status, 409);
  const st = (await call("aluno1", "GET", A(a.id) + "/resultado")).body;
  assert.equal(st.questoes.find(q => q.tipo === "MULTIPLA_UMA").situacao, "ANULADA");
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_eventos WHERE tipo='QUESTAO_ANULADA'").get().n, 1);
 } finally { db.close(); }
});

test("concorrência e idempotência: correção automática única e salvamentos simultâneos", async () => {
 const {db, call, env, ids} = await setup();
 try {
  const a = await published(call, "prof1", {exibicao_resultado: "IMEDIATA"});
  const tid = await attempt(call, "aluno1", a.id, good);
  // Várias requisições simultâneas e reprocessamento explícito não duplicam itens nem histórico.
  const church = db.prepare("SELECT igreja_id FROM avaliacoes WHERE id=?").get(a.id).igreja_id;
  await Promise.all([syncGrading(env, church), syncGrading(env, church), call("prof1", "GET", "/api/avaliacoes/correcoes"), call("aluno1", "GET", A(a.id) + "/resultado"), call("adminA", "GET", "/api/avaliacoes/correcoes/" + tid)]);
  const t = db.prepare("SELECT * FROM avaliacao_tentativas WHERE id=?").get(tid);
  await gradeAttempt(env, t.igreja_id, t);
  await gradeAttempt(env, t.igreja_id, t);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_correcao_itens WHERE tentativa_id=?").get(tid).n, 5);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_correcao_historico WHERE tentativa_id=? AND tipo='AUTOMATICA'").get(tid).n, 5);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_resultados WHERE avaliacao_id=?").get(a.id).n, 1);
  const disc = db.prepare("SELECT questao_id,versao FROM avaliacao_correcao_itens WHERE tentativa_id=? AND tipo='DISCURSIVA'").get(tid);
  const path = "/api/avaliacoes/correcoes/" + tid + "/questoes/" + disc.questao_id;
  const results = await Promise.all([call("prof1", "PUT", path, {versao: disc.versao, pontuacao: 1}), call("adminA", "PUT", path, {versao: disc.versao, pontuacao: 2})]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409], "apenas um salvamento vence");
  const final = db.prepare("SELECT pontuacao_cent FROM avaliacao_correcao_itens WHERE tentativa_id=? AND questao_id=?").get(tid, disc.questao_id).pontuacao_cent;
  assert.equal(db.prepare("SELECT nota FROM avaliacao_tentativas WHERE id=?").get(tid).nota, 7.33 + final / 100, "totais coerentes com o item gravado");
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_correcao_historico WHERE tentativa_id=? AND tipo='MANUAL'").get(tid).n, 1);
 } finally { db.close(); }
});

test("avaliações anteriores à Missão 06 são corrigidas sem alterar respostas nem a versão publicada", async () => {
 const {db, call} = await setup();
 try {
  const a = await published(call, "prof1", {exibicao_resultado: "APOS_ENCERRAMENTO"}, [Q.unica, Q.disc]);
  const tid = await attempt(call, "aluno1", a.id, good);
  // Simula entrega antiga: sem itens de correção e sem status de correção.
  db.exec("DELETE FROM avaliacao_resultados; UPDATE avaliacao_tentativas SET correcao_status=NULL,nota=NULL");
  db.exec("DELETE FROM avaliacao_correcao_itens WHERE tentativa_id='" + tid + "'");
  const before = db.prepare("SELECT resposta_json FROM avaliacao_respostas WHERE tentativa_id=? ORDER BY questao_id").all(tid).map(r => r.resposta_json);
  const v = db.prepare("SELECT hash FROM avaliacao_versoes WHERE avaliacao_id=?").get(a.id).hash;
  const dash = await call("prof1", "GET", "/api/avaliacoes/correcoes");
  assert.equal(dash.body.indicadores.pendentes, 1);
  assert.equal(db.prepare("SELECT correcao_status FROM avaliacao_tentativas WHERE id=?").get(tid).correcao_status, "PENDENTE");
  assert.deepEqual(db.prepare("SELECT resposta_json FROM avaliacao_respostas WHERE tentativa_id=? ORDER BY questao_id").all(tid).map(r => r.resposta_json), before);
  assert.equal(db.prepare("SELECT hash FROM avaliacao_versoes WHERE avaliacao_id=?").get(a.id).hash, v);
  // "Após o encerramento" vira divulgação agendada no encerramento: ainda não divulgado.
  const r = (await call("prof1", "GET", A(a.id) + "/resultados")).body;
  assert.equal(r.divulgacao.modo, "AGENDADA");
  assert.equal((await call("aluno1", "GET", A(a.id) + "/resultado")).body.divulgado, false);
 } finally { db.close(); }
});
