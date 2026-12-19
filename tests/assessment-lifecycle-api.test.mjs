// Missão 04: gerenciamento, liberação e agendamento (API, permissões, horário do servidor e integridade).
import test from "node:test";
import assert from "node:assert/strict";
import {setup, newAssessment, uuid, IG_A, C1, C2, TRI} from "./helpers/assessment-fixture.mjs";

const MC = {tipo: "MULTIPLA_UMA", enunciado: "Quem construiu a arca?", alternativas: [{texto: "Noé", correta: true}, {texto: "Moisés"}], referencia_biblica: "Gênesis 6:14"};
const MC_SEM_GABARITO = {tipo: "MULTIPLA_UMA", enunciado: "Quem liderou o êxodo?", alternativas: [{texto: "Moisés"}, {texto: "Josué"}]};
const DISC = {tipo: "DISCURSIVA", enunciado: "Explique a graça.", resposta_esperada: "Favor imerecido.", criterios_correcao: "Citar Efésios 2:8."};
const A = id => "/api/avaliacoes/" + id;
const later = minutes => new Date(Date.now() + minutes * 60000).toISOString();

async function ready(call, who = "prof1", extra = {}, questions = [MC, DISC]) {
 const r = await call(who, "POST", "/api/avaliacoes", newAssessment({pontuacao_maxima: 10, nota_minima: 6, trimestre_id: TRI, ...extra}));
 assert.equal(r.status, 201, JSON.stringify(r.body));
 for (const q of questions) assert.equal((await call(who, "POST", A(r.body.id) + "/questoes", q)).status, 201);
 return (await call(who, "GET", A(r.body.id))).body;
}
const publish = async (call, who, a) => call(who, "POST", A(a.id) + "/publicar", {versao: a.versao, confirmacao: true});
const sit = async (call, who, id) => (await call(who, "GET", A(id))).body;

test("liberação imediata: pendências zeradas, resumo, confirmação explícita, versão imutável e auditoria", async () => {
 const {db, call} = await setup();
 try {
  const a = await ready(call, "prof1", {encerra_em: later(180), duracao_minutos: 40, tentativas_max: 2});
  const check = await call("prof1", "GET", A(a.id) + "/publicacao");
  assert.equal(check.status, 200);
  assert.equal(check.body.pode_publicar, true, JSON.stringify(check.body.pendencias));
  const r = check.body.resumo;
  assert.equal(r.titulo, a.titulo); assert.equal(r.total_questoes, 2); assert.equal(r.pontuacao_maxima, 10); assert.equal(r.nota_minima, 6);
  assert.deepEqual(r.classes.map(c => c.id), [C1]); assert.equal(r.alunos_elegiveis, 1); assert.equal(r.modo, "IMEDIATA");
  assert.equal(r.duracao_minutos, 40); assert.equal(r.tentativas_max, 2); assert.equal(r.permite_biblia, true); assert.equal(r.fuso_horario, "America/Sao_Paulo");
  assert.ok(r.encerra_em);
  // Sem confirmação explícita não publica.
  assert.equal((await call("prof1", "POST", A(a.id) + "/publicar", {versao: a.versao})).status, 400);
  const ok = await publish(call, "prof1", a);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.situacao, "DISPONIVEL");
  const d = await sit(call, "prof1", a.id);
  assert.equal(d.situacao, "DISPONIVEL"); assert.equal(d.status, "LIBERADA"); assert.ok(d.liberada_em); assert.equal(d.versao_publicada.numero, 1);
  assert.ok(d.acoes.includes("encerrar") && d.acoes.includes("cancelar") && !d.acoes.includes("editar"));
  const v = db.prepare("SELECT * FROM avaliacao_versoes WHERE avaliacao_id=?").get(a.id);
  const qs = JSON.parse(v.questoes_json);
  assert.equal(qs.length, 2); assert.equal(qs[0].alternativas.find(x => x.correta).texto, "Noé"); assert.equal(qs[0].referencia_biblica, "Gênesis 6:14");
  assert.equal(qs[1].criterios_correcao, "Citar Efésios 2:8.");
  assert.equal(JSON.parse(v.configuracao_json).tentativas_max, 2);
  assert.match(v.hash, /^[0-9a-f]{64}$/);
  assert.throws(() => db.exec("UPDATE avaliacao_versoes SET questoes_json='[]'"), /imutavel/);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_eventos WHERE avaliacao_id=? AND tipo='PUBLICADA_IMEDIATA'").get(a.id).n, 1);
  // Publicada = congelada: configurações e questões não mudam mais.
  assert.equal((await call("prof1", "PATCH", A(a.id), {versao: d.versao, titulo: "Outro título"})).status, 409);
  assert.equal((await call("prof1", "POST", A(a.id) + "/questoes", MC)).status, 409);
  assert.equal((await publish(call, "prof1", d)).status, 409, "não publica duas vezes");
  // O aluno da classe vê a avaliação disponível, sem gabarito.
  const st = await call("aluno1", "GET", "/api/avaliacoes");
  assert.equal(st.body.items[0].situacao, "DISPONIVEL"); assert.equal(st.body.items[0].classe, "Adultos"); assert.equal(st.body.items[0].professor, "prof1");
  assert.doesNotMatch(JSON.stringify(st.body), /Noé|correta|criterios|resposta_esperada|questoes_json/);
  const sd = await call("aluno1", "GET", A(a.id));
  assert.doesNotMatch(JSON.stringify(sd.body), /Noé|correta|criterios|resposta_esperada|versao_publicada/);
  for (const p of ["/publicacao", "/versoes", "/questoes", "/previa?gabarito=1", "/eventos"]) assert.equal((await call("aluno1", "GET", A(a.id) + p)).status, 403, p);
 } finally { db.close(); }
});

test("publicação bloqueada: sem questões, sem gabarito, pontuação, datas inválidas, sem participantes e regras incompatíveis", async () => {
 const {db, call} = await setup();
 try {
  const codes = async id => (await call("prof1", "GET", A(id) + "/publicacao")).body.pendencias.map(p => p.codigo).sort();
  const empty = await ready(call, "prof1", {}, []);
  assert.deepEqual(await codes(empty.id), ["sem_questoes"]);
  const r = await publish(call, "prof1", empty);
  assert.equal(r.status, 422); assert.equal(r.body.pendencias[0].codigo, "sem_questoes"); assert.ok(r.body.pendencias[0].orientacao);
  const noKey = await ready(call, "prof1", {}, [MC_SEM_GABARITO]);
  assert.deepEqual(await codes(noKey.id), ["sem_gabarito"]);
  assert.equal((await publish(call, "prof1", noKey)).status, 422);
  const pts = await ready(call, "prof1", {}, [MC]);
  await call("prof1", "POST", A(pts.id) + "/distribuicao", {modo: "MANUAL"});
  const q = (await call("prof1", "GET", A(pts.id) + "/questoes")).body.questoes[0];
  await call("prof1", "PATCH", A(pts.id) + "/questoes/" + q.id, {versao: q.versao, pontuacao: 4});
  assert.deepEqual(await codes(pts.id), ["pontuacao"]);
  // Datas: agendamento no passado (gravado direto no banco, como um rascunho antigo) e janela menor que a duração.
  const past = await ready(call, "prof1", {modo_liberacao: "AGENDADA", libera_em: later(60), encerra_em: later(80), duracao_minutos: 40});
  assert.deepEqual(await codes(past.id), ["datas"]);
  db.prepare("UPDATE avaliacoes SET libera_em=?,encerra_em=NULL WHERE id=?").run(new Date(Date.now() - 60000).toISOString(), past.id);
  assert.deepEqual(await codes(past.id), ["datas"]);
  const closed = await ready(call, "prof1", {encerra_em: later(60)});
  db.prepare("UPDATE avaliacoes SET encerra_em=? WHERE id=?").run(new Date(Date.now() - 1000).toISOString(), closed.id);
  assert.deepEqual(await codes(closed.id), ["datas"]);
  // Regras incompatíveis.
  const rules = await ready(call, "prof1", {permite_voltar: false, permite_revisar: true, exibicao_resultado: "IMEDIATA", exibir_respostas: true, tentativas_max: 3});
  assert.deepEqual(await codes(rules.id), ["config_gabarito", "config_revisao"]);
  // Sem participantes: único aluno da classe excluído.
  const ids = (await call("prof1", "GET", "/api/avaliacoes/alunos?classes=" + C1)).body.items.map(s => s.id);
  const none = await ready(call, "prof1", {exclusoes: ids});
  assert.equal(none.alunos_elegiveis, 0);
  assert.deepEqual(await codes(none.id), ["sem_participantes"]);
  // Sem autorização: professor de outra classe não publica nem enxerga.
  const ok = await ready(call, "prof1");
  assert.equal((await publish(call, "prof2", ok)).status, 404);
  assert.equal((await call("prof2", "GET", A(ok.id) + "/publicacao")).status, 404);
 } finally { db.close(); }
});

test("agendamento futuro, reagendamento, liberação automática e encerramento automático pelo horário do servidor", async () => {
 const {db, call} = await setup();
 try {
  const a = await ready(call, "prof1", {modo_liberacao: "AGENDADA", libera_em: later(120), encerra_em: later(300)});
  const ok = await publish(call, "prof1", a);
  assert.equal(ok.body.situacao, "AGENDADA");
  let d = await sit(call, "prof1", a.id);
  assert.equal(d.situacao, "AGENDADA");
  // Aluno vê como "Próxima", sem poder começar.
  const up = await call("aluno1", "GET", "/api/avaliacoes");
  assert.equal(up.body.items[0].situacao, "AGENDADA");
  // Reagendar: datas no passado são recusadas; datas válidas são gravadas e auditadas.
  assert.equal((await call("prof1", "POST", A(a.id) + "/reagendar", {versao: d.versao, libera_em: later(-5), encerra_em: later(300)})).status, 400);
  const newStart = later(30);
  assert.equal((await call("prof1", "POST", A(a.id) + "/reagendar", {versao: d.versao, libera_em: newStart, encerra_em: later(200)})).status, 200);
  d = await sit(call, "prof1", a.id);
  assert.equal(d.libera_em, newStart);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_eventos WHERE avaliacao_id=? AND tipo='REAGENDADA'").get(a.id).n, 1);
  // O tempo passa (simulado no banco): a próxima requisição libera pelo relógio do servidor, sem tarefa agendada.
  db.prepare("UPDATE avaliacoes SET libera_em=? WHERE id=?").run(new Date(Date.now() - 1000).toISOString(), a.id);
  d = await sit(call, "aluno1", a.id);
  assert.equal(d.situacao, "DISPONIVEL");
  assert.equal(db.prepare("SELECT status FROM avaliacoes WHERE id=?").get(a.id).status, "LIBERADA");
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_eventos WHERE avaliacao_id=? AND tipo='LIBERADA_AUTOMATICAMENTE'").get(a.id).n, 1);
  db.prepare("UPDATE avaliacoes SET encerra_em=? WHERE id=?").run(new Date(Date.now() - 500).toISOString(), a.id);
  d = await sit(call, "prof1", a.id);
  assert.equal(d.situacao, "ENCERRADA"); assert.equal(d.encerramento_modo, "AUTOMATICO");
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_eventos WHERE avaliacao_id=? AND tipo='ENCERRADA_AUTOMATICAMENTE'").get(a.id).n, 1);
  // Requisições seguintes não repetem eventos.
  await call("prof1", "GET", "/api/avaliacoes"); await call("aluno1", "GET", "/api/avaliacoes");
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_eventos WHERE avaliacao_id=? AND tipo LIKE '%AUTOMATICAMENTE'").get(a.id).n, 2);
  assert.deepEqual(d.acoes, ["arquivar", "duplicar", "historico"]);
  assert.equal((await call("prof1", "POST", A(a.id) + "/arquivar", {versao: d.versao})).status, 200);
 } finally { db.close(); }
});

test("liberar agora, cancelar agendamento (volta a rascunho), encerrar manualmente e cancelar", async () => {
 const {db, call} = await setup();
 try {
  const a = await ready(call, "prof1", {modo_liberacao: "AGENDADA", libera_em: later(120)});
  await publish(call, "prof1", a);
  let d = await sit(call, "prof1", a.id);
  assert.equal((await call("prof1", "POST", A(a.id) + "/arquivar", {versao: d.versao})).status, 409, "agendada não é arquivada");
  assert.equal((await call("prof1", "POST", A(a.id) + "/cancelar-agendamento", {versao: d.versao})).status, 200);
  d = await sit(call, "prof1", a.id);
  assert.equal(d.situacao, "RASCUNHO"); assert.equal(d.versao_publicada, null);
  assert.equal((await call("prof1", "PATCH", A(a.id), {versao: d.versao, titulo: "Título corrigido"})).status, 200, "rascunho volta a ser editável");
  d = await sit(call, "prof1", a.id);
  assert.equal((await publish(call, "prof1", d)).status, 200);
  assert.deepEqual(db.prepare("SELECT numero FROM avaliacao_versoes WHERE avaliacao_id=? ORDER BY numero").all(a.id).map(r => r.numero), [1, 2], "versões anteriores preservadas");
  d = await sit(call, "prof1", a.id);
  assert.equal((await call("prof1", "POST", A(a.id) + "/liberar", {versao: d.versao})).status, 200);
  d = await sit(call, "prof1", a.id);
  assert.equal(d.situacao, "DISPONIVEL");
  assert.equal((await call("prof1", "POST", A(a.id) + "/arquivar", {versao: d.versao})).status, 409, "disponível não é arquivada");
  assert.equal((await call("prof1", "POST", A(a.id) + "/encerrar", {versao: d.versao})).status, 400, "encerrar exige confirmação");
  assert.equal((await call("prof1", "POST", A(a.id) + "/encerrar", {versao: d.versao, confirmacao: true})).status, 200);
  d = await sit(call, "prof1", a.id);
  assert.equal(d.situacao, "ENCERRADA"); assert.equal(d.encerramento_modo, "MANUAL");
  assert.equal((await call("prof1", "POST", A(a.id) + "/cancelar", {versao: d.versao, confirmacao: true})).status, 409, "encerrada não é cancelada");
  // Cancelamento de uma disponível.
  const b = await ready(call, "prof1");
  await publish(call, "prof1", b);
  let e = await sit(call, "prof1", b.id);
  assert.equal((await call("prof1", "POST", A(b.id) + "/cancelar", {versao: e.versao})).status, 400);
  assert.equal((await call("prof1", "POST", A(b.id) + "/cancelar", {versao: e.versao, confirmacao: true, motivo: "Aula remarcada"})).status, 200);
  e = await sit(call, "prof1", b.id);
  assert.equal(e.situacao, "CANCELADA"); assert.equal(e.motivo_cancelamento, "Aula remarcada");
  assert.equal((await call("aluno1", "GET", A(b.id))).status, 404, "aluno não vê canceladas");
  const filtered = await call("prof1", "GET", "/api/avaliacoes?situacao=CANCELADA");
  assert.deepEqual(filtered.body.items.map(i => i.id), [b.id]);
  assert.deepEqual((await call("prof1", "GET", "/api/avaliacoes?situacao=ENCERRADA")).body.items.map(i => i.id), [a.id]);
  assert.equal((await call("prof1", "POST", A(b.id) + "/arquivar", {versao: e.versao})).status, 200);
  assert.deepEqual((await call("prof1", "GET", "/api/avaliacoes?situacao=ARQUIVADA")).body.items.map(i => i.id), [b.id]);
  const types = db.prepare("SELECT tipo FROM avaliacao_eventos WHERE avaliacao_id=? ORDER BY created_at,rowid").all(a.id).map(r => r.tipo);
  for (const t of ["PUBLICADA_AGENDADA", "AGENDAMENTO_CANCELADO", "ATUALIZADA", "LIBERADA_MANUALMENTE", "ENCERRADA_MANUALMENTE"]) assert.ok(types.includes(t), t);
  assert.ok((await call("prof1", "GET", A(a.id) + "/eventos")).body.items.length >= 6);
 } finally { db.close(); }
});

test("tentativas em andamento: encerramento só pode ser adiado", async () => {
 const {db, call, ids} = await setup();
 try {
  const a = await ready(call, "prof1", {encerra_em: later(120)});
  await publish(call, "prof1", a);
  const now = new Date().toISOString();
  db.prepare("INSERT INTO avaliacao_tentativas(id,igreja_id,avaliacao_id,pessoa_id,numero,status,iniciada_em,prazo_em,created_at,updated_at) VALUES ('t1',?,?,?,1,'EM_ANDAMENTO',?,?,?,?)").run(IG_A, a.id, ids.aluno1, now, later(40), now, now);
  let d = await sit(call, "prof1", a.id);
  assert.equal(d.tentativas_em_andamento, 1);
  const r = await call("prof1", "POST", A(a.id) + "/reagendar", {versao: d.versao, encerra_em: later(60)});
  assert.equal(r.status, 409); assert.equal(r.body.tentativas_em_andamento, 1);
  assert.equal((await call("prof1", "POST", A(a.id) + "/reagendar", {versao: d.versao, encerra_em: later(240)})).status, 200);
  d = await sit(call, "prof1", a.id);
  assert.equal(d.situacao, "DISPONIVEL");
 } finally { db.close(); }
});

test("público: todas as classes autorizadas, alunos específicos, exclusões e contagem de elegíveis", async () => {
 const {db, call, ids} = await setup();
 try {
  const extra = [["aluno3", C1], ["aluno4", C1], ["aluno5", C2]];
  extra.forEach(([nome, classe], i) => db.prepare("INSERT INTO pessoas(id,igreja_id,classe_id,nome,email,perfil,status) VALUES (?,?,?,?,?,'ALUNO','ATIVO')").run(uuid(900 + i), IG_A, classe, nome, nome + "@t"));
  const [a3, , a5] = extra.map((_, i) => uuid(900 + i));
  // Professor: "todas as classes autorizadas" = só a sua classe.
  const t = await ready(call, "prof1", {publico_modo: "TODAS"});
  assert.deepEqual(t.classes.map(c => c.id), [C1]); assert.equal(t.alunos_elegiveis, 3);
  // Administrador: todas as classes da igreja.
  const all = await ready(call, "adminA", {publico_modo: "TODAS", classes: undefined});
  assert.deepEqual(all.classes.map(c => c.id).sort(), [C1, C2].sort()); assert.equal(all.alunos_elegiveis, 5);
  // Exclusão individual.
  const ex = await call("adminA", "PATCH", A(all.id), {versao: all.versao, exclusoes: [a3, ids.aluno2]});
  assert.equal(ex.status, 200, JSON.stringify(ex.body)); assert.equal(ex.body.alunos_elegiveis, 3);
  assert.deepEqual(ex.body.exclusoes.map(p => p.nome).sort(), ["aluno2", "aluno3"]);
  // Alunos específicos: classes derivadas dos alunos escolhidos.
  const sel = await ready(call, "adminA", {publico_modo: "ALUNOS", classes: undefined, alunos: [ids.aluno1, a5]});
  assert.deepEqual(sel.classes.map(c => c.id).sort(), [C1, C2].sort()); assert.equal(sel.alunos_elegiveis, 2);
  await publish(call, "adminA", sel);
  const seen = async who => (await call(who, "GET", "/api/avaliacoes")).body.items.map(i => i.id);
  assert.ok((await seen("aluno1")).includes(sel.id));
  assert.ok(!(await seen("aluno2")).includes(sel.id), "aluno da mesma classe não selecionado não vê");
  await publish(call, "adminA", ex.body);
  assert.ok(!(await seen("aluno2")).includes(all.id), "aluno excluído não vê");
  assert.equal((await call("aluno2", "GET", A(all.id))).status, 404);
  assert.ok((await seen("aluno1")).includes(all.id));
  // Professor não seleciona alunos de classes fora do seu escopo.
  assert.equal((await call("prof1", "POST", "/api/avaliacoes", newAssessment({publico_modo: "ALUNOS", alunos: [ids.aluno2]}))).status, 400);
  assert.deepEqual((await call("prof1", "GET", "/api/avaliacoes/alunos")).body.items.map(s => s.classe_id).filter(c => c !== C1), []);
  assert.equal((await call("aluno1", "GET", "/api/avaliacoes/alunos")).status, 403);
  assert.equal((await call("prof1", "POST", "/api/avaliacoes", newAssessment({publico_modo: "ALUNOS", alunos: []}))).status, 400);
 } finally { db.close(); }
});

test("permissões do professor e isolamento entre igrejas em todas as operações", async () => {
 const {db, call} = await setup();
 try {
  const a = await ready(call, "prof1");
  const body = {versao: a.versao, confirmacao: true, libera_em: later(10)};
  for (const act of ["publicar", "reagendar", "liberar", "cancelar-agendamento", "encerrar", "cancelar", "duplicar", "arquivar"]) {
   assert.equal((await call("prof2", "POST", A(a.id) + "/" + act, body)).status, 404, "prof2 " + act);
   assert.equal((await call("adminB", "POST", A(a.id) + "/" + act, body)).status, 404, "adminB " + act);
   assert.equal((await call("aluno1", "POST", A(a.id) + "/" + act, body)).status, 403, "aluno " + act);
   assert.equal((await call("pastorA", "POST", A(a.id) + "/" + act, body)).status, 403, "pastor " + act);
  }
  assert.equal((await call("adminB", "GET", A(a.id) + "/versoes")).status, 404);
  // Superintendente gerencia avaliações de toda a igreja.
  assert.equal((await publish(call, "superA", a)).status, 200);
  // Origem estranha é recusada.
  assert.equal((await call("prof1", "POST", A(a.id) + "/encerrar", {versao: 2, confirmacao: true}, {Origin: "https://evil.example"})).status, 403);
  // Avaliação de classe mista: professor vê, mas não opera.
  const mixed = await ready(call, "adminA", {classes: [C1, C2]});
  assert.equal((await sit(call, "prof1", mixed.id)).pode_editar, false);
  assert.deepEqual((await sit(call, "prof1", mixed.id)).acoes, ["historico"]);
  assert.equal((await publish(call, "prof1", mixed)).status, 403);
 } finally { db.close(); }
});

test("concorrência: versão desatualizada, operações simultâneas e edição de questão durante a publicação", async () => {
 const {db, DB, call} = await setup();
 try {
  const a = await ready(call, "prof1");
  const [r1, r2] = await Promise.all([publish(call, "prof1", a), publish(call, "adminA", a)]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_versoes WHERE avaliacao_id=?").get(a.id).n, 1, "uma única versão");
  const d = await sit(call, "prof1", a.id);
  const [c1, c2] = await Promise.all([
   call("prof1", "POST", A(a.id) + "/encerrar", {versao: d.versao, confirmacao: true}),
   call("adminA", "POST", A(a.id) + "/cancelar", {versao: d.versao, confirmacao: true})
  ]);
  assert.deepEqual([c1.status, c2.status].sort(), [200, 409]);
  assert.equal((await call("prof1", "POST", A(a.id) + "/arquivar", {versao: d.versao})).status, 409, "versão antiga");
  // Questão alterada entre a conferência e a gravação: a impressão digital cancela a publicação.
  const b = await ready(call, "prof1");
  const original = DB.batch;
  DB.batch = async statements => {
   if (statements[0]?.sql?.includes("versao_publicada_id=?")) db.prepare("UPDATE avaliacao_questoes SET enunciado='Editada no meio',versao=versao+1 WHERE avaliacao_id=? AND ordem=0").run(b.id);
   return original(statements);
  };
  const raced = await publish(call, "prof1", b);
  DB.batch = original;
  assert.equal(raced.status, 409, JSON.stringify(raced.body));
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_versoes WHERE avaliacao_id=?").get(b.id).n, 0, "nenhuma versão com questões desatualizadas");
  assert.equal((await sit(call, "prof1", b.id)).situacao, "RASCUNHO");
  assert.equal((await publish(call, "prof1", await sit(call, "prof1", b.id))).status, 200, "nova conferência publica normalmente");
 } finally { db.close(); }
});

test("versão publicada preservada: banco de questões e duplicação não alteram a avaliação publicada", async () => {
 const {db, call} = await setup();
 try {
  const bank = await call("prof1", "POST", "/api/avaliacoes/banco", {...MC, trimestre_id: TRI});
  assert.equal(bank.status, 201, JSON.stringify(bank.body));
  const a = await ready(call, "prof1", {}, []);
  assert.equal((await call("prof1", "POST", A(a.id) + "/questoes/importar", {ids: [bank.body.id]})).status, 201);
  const fresh = await sit(call, "prof1", a.id);
  assert.equal((await publish(call, "prof1", fresh)).status, 200);
  const before = db.prepare("SELECT questoes_json,hash FROM avaliacao_versoes WHERE avaliacao_id=?").get(a.id);
  // Edita a questão no banco: a avaliação publicada e sua versão não mudam.
  const bq = (await call("prof1", "GET", "/api/avaliacoes/banco/" + bank.body.id)).body;
  const edited = await call("prof1", "PATCH", "/api/avaliacoes/banco/" + bank.body.id, {versao: bq.versao, enunciado: "Enunciado alterado no banco", alternativas: [{texto: "Sem", correta: true}, {texto: "Cam"}]});
  assert.equal(edited.status, 200, JSON.stringify(edited.body));
  const live = (await call("prof1", "GET", A(a.id) + "/questoes")).body.questoes[0];
  assert.equal(live.enunciado, MC.enunciado);
  assert.deepEqual(db.prepare("SELECT questoes_json,hash FROM avaliacao_versoes WHERE avaliacao_id=?").get(a.id), before);
  const versions = await call("prof1", "GET", A(a.id) + "/versoes");
  assert.equal(versions.body.items[0].vigente, true);
  const full = await call("prof1", "GET", A(a.id) + "/versoes/" + versions.body.items[0].id);
  assert.equal(full.body.questoes[0].enunciado, MC.enunciado);
  // Duplicar cria um rascunho independente com as mesmas questões e gabarito.
  const dup = await call("prof1", "POST", A(a.id) + "/duplicar", {}, {"Idempotency-Key": "dup-key-0001"});
  assert.equal(dup.status, 201, JSON.stringify(dup.body));
  assert.equal(dup.body.situacao, "RASCUNHO"); assert.match(dup.body.titulo, /^Cópia de /); assert.equal(dup.body.libera_em, null);
  const again = await call("prof1", "POST", A(a.id) + "/duplicar", {}, {"Idempotency-Key": "dup-key-0001"});
  assert.equal(again.body.id, dup.body.id, "idempotente");
  const copy = (await call("prof1", "GET", A(dup.body.id) + "/questoes")).body;
  assert.equal(copy.questoes.length, 1); assert.equal(copy.questoes[0].alternativas.find(x => x.correta).texto, "Noé");
  await call("prof1", "PATCH", A(dup.body.id) + "/questoes/" + copy.questoes[0].id, {versao: copy.questoes[0].versao, enunciado: "Alterada na cópia"});
  assert.equal((await call("prof1", "GET", A(a.id) + "/questoes")).body.questoes[0].enunciado, MC.enunciado);
 } finally { db.close(); }
});

test("fuso horário da igreja: padrão America/Sao_Paulo, alteração só pelo administrador e validação", async () => {
 const {db, call} = await setup();
 try {
  assert.equal((await call("prof1", "GET", "/api/avaliacoes/escopo")).body.fuso_horario, "America/Sao_Paulo");
  assert.equal((await call("prof1", "PUT", "/api/avaliacoes/configuracoes", {fuso_horario: "America/Manaus"})).status, 403);
  assert.equal((await call("adminA", "PUT", "/api/avaliacoes/configuracoes", {fuso_horario: "Marte/Olimpo"})).status, 400);
  assert.equal((await call("adminA", "PUT", "/api/avaliacoes/configuracoes", {fuso_horario: "America/Manaus"})).status, 200);
  assert.equal((await call("aluno1", "GET", "/api/avaliacoes/escopo")).body.fuso_horario, "America/Manaus");
  assert.equal((await call("adminB", "GET", "/api/avaliacoes/escopo")).body.fuso_horario, "America/Sao_Paulo", "outra igreja não muda");
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_eventos WHERE tipo='FUSO_HORARIO_ALTERADO'").get().n, 1);
 } finally { db.close(); }
});
