// Missão 08: motor de automações (Cron) e notificações das avaliações. Cada execução abaixo chama runAutomations
// diretamente, como o Cron Trigger faz, sem nenhuma requisição de usuário entre a preparação e a verificação.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {setup, newAssessment, uuid, ORIGIN, IG_A, IG_B, C1, C2, TRI} from "./helpers/assessment-fixture.mjs";
import {runAutomations} from "../worker/assessment-automation.mjs";
import {processQueue, resetNotificationColumnsCache} from "../worker/assessment-notifications.mjs";
import {notifications} from "../worker/notifications-preview.mjs";
import {localParts, inQuietHours, quietHoursEnd, zonedToUtc, backoffMs, classifyPushStatus, safeUrl, pushPayload, alterationMessage} from "../worker/assessment-notifications-core.mjs";

const A = id => "/api/avaliacoes/" + id;
const NT = "/api/avaliacoes/notificacoes/";
const later = minutes => new Date(Date.now() + minutes * 60000).toISOString();
const ago = minutes => new Date(Date.now() - minutes * 60000).toISOString();
const MC = {tipo: "MULTIPLA_UMA", enunciado: "Quem construiu a arca?", alternativas: [{texto: "Noé", correta: true}, {texto: "Moisés"}]};
const VF = {tipo: "VERDADEIRO_FALSO", enunciado: "Jonas foi engolido por um grande peixe.", alternativas: [{correta: true}, {correta: false}]};
const DISC = {tipo: "DISCURSIVA", enunciado: "Explique a graça.", resposta_esperada: "Favor imerecido."};

// Ambiente: fixture das avaliações + tabelas de notificações e Push existentes; o motor é ativado 2 horas atrás.
async function base(extraEnv = {}) {
 resetNotificationColumnsCache();
 const ctx = await setup(extraEnv);
 for (const f of ["0008_attendance.sql", "0009_notifications.sql", "0010_push.sql"]) ctx.db.exec(readFileSync(new URL("../d1/migrations/" + f, import.meta.url), "utf8"));
 const first = await runAutomations(ctx.env, {now: new Date(Date.now() - 120 * 60000), resumos: false});
 assert.equal(first.status, "CONCLUIDA", JSON.stringify(first));
 return ctx;
}
const run = (env, now = new Date(), resumos = false) => runAutomations(env, {now, resumos});
const queue = (db, where = "1=1", ...args) => db.prepare("SELECT * FROM avaliacao_notificacoes_fila WHERE " + where + " ORDER BY created_at,id").all(...args);
const inbox = (db, pessoa) => db.prepare("SELECT * FROM notificacoes WHERE pessoa_id=? ORDER BY created_at,id").all(pessoa);

async function published(call, who = "prof1", extra = {}, questions = [MC, VF]) {
 const r = await call(who, "POST", "/api/avaliacoes", newAssessment({pontuacao_maxima: 10, nota_minima: 6, trimestre_id: TRI, encerra_em: later(600), ...extra}));
 assert.equal(r.status, 201, JSON.stringify(r.body));
 for (const q of questions) assert.equal((await call(who, "POST", A(r.body.id) + "/questoes", q)).status, 201);
 const a = (await call(who, "GET", A(r.body.id))).body;
 const p = await call(who, "POST", A(a.id) + "/publicar", {versao: a.versao, confirmacao: true});
 assert.equal(p.status, 200, JSON.stringify(p.body));
 return (await call(who, "GET", A(a.id))).body;
}
async function startAttempt(call, who, id) {
 const s = await call(who, "POST", A(id) + "/iniciar", {confirmacao: true, anterior_id: null});
 assert.ok([200, 201].includes(s.status), JSON.stringify(s.body));
 return s.body.tentativa;
}
async function finishAttempt(call, who, id) {
 const t = await startAttempt(call, who, id);
 for (const q of t.questoes) {
  const value = q.tipo === "DISCURSIVA" ? "Favor imerecido." : q.tipo === "VERDADEIRO_FALSO" ? q.alternativas[0].id : q.alternativas.find(x => x.texto === "Noé")?.id;
  assert.equal((await call(who, "PUT", A(id) + "/respostas", {tentativa_id: t.id, questao_id: q.id, resposta: value, sequencia_cliente: 1, marcada_revisao: false})).status, 200);
 }
 assert.equal((await call(who, "POST", A(id) + "/finalizar", {tentativa_id: t.id, confirmacao: true})).status, 200);
 return t.id;
}
function addStudent(db, name, classe = C1, church = IG_A) {
 const id = uuid(5000 + Math.floor(Math.random() * 1e6));
 db.prepare("INSERT INTO pessoas(id,igreja_id,classe_id,nome,email,perfil,status) VALUES (?,?,?,?,?,'ALUNO','ATIVO')").run(id, church, classe, name, id + "@t");
 return id;
}

// Push simulado: chave VAPID real, inscrição com chaves reais e serviço Push respondendo o código configurado.
const b64 = bytes => Buffer.from(bytes).toString("base64url");
async function pushEnv() {
 const pair = await crypto.subtle.generateKey({name: "ECDSA", namedCurve: "P-256"}, true, ["sign"]);
 const {kty, crv, x, y, d} = await crypto.subtle.exportKey("jwk", pair.privateKey);
 return {PUSH_VAPID_JWK: JSON.stringify({kty, crv, x, y, d})};
}
async function addDevice(db, church, pessoa, n = 1) {
 const ecdh = await crypto.subtle.generateKey({name: "ECDH", namedCurve: "P-256"}, true, ["deriveBits"]);
 const raw = new Uint8Array(await crypto.subtle.exportKey("raw", ecdh.publicKey));
 const endpoint = "https://fcm.googleapis.com/fcm/send/teste-" + pessoa.slice(-4) + "-" + n;
 db.prepare("INSERT INTO push_dispositivos(endpoint,igreja_id,pessoa_id,criado_em,ultimo_aviso_em,tentar_apos,p256dh,auth) VALUES (?,?,?,?,?,?,?,?)").run(endpoint, church, pessoa, ago(60), ago(60), ago(60), b64(raw), b64(crypto.getRandomValues(new Uint8Array(16))));
 return endpoint;
}
function mockPush(status = 201) {
 const original = globalThis.fetch;
 const calls = [];
 const mock = {calls, status, restore: () => { globalThis.fetch = original; }};
 globalThis.fetch = async (url, init) => { calls.push({url: String(url), headers: init?.headers}); return new Response(null, {status: typeof mock.status === "function" ? mock.status() : mock.status}); };
 return mock;
}

test("1 e 7: liberação agendada pelo Cron sem usuários conectados e aviso de nova avaliação só a elegíveis", async () => {
 const {db, env, call, ids} = await base();
 try {
  const a = await published(call, "prof1", {modo_liberacao: "AGENDADA", libera_em: later(5)});
  assert.equal(a.situacao, "AGENDADA");
  // O horário de liberação passa; ninguém acessa o sistema.
  db.prepare("UPDATE avaliacoes SET libera_em=? WHERE id=?").run(ago(0.05), a.id);
  const r = await run(env);
  assert.equal(r.status, "CONCLUIDA", JSON.stringify(r));
  const row = db.prepare("SELECT status,liberada_em FROM avaliacoes WHERE id=?").get(a.id);
  assert.equal(row.status, "LIBERADA");
  const ev = db.prepare("SELECT detalhes_json FROM avaliacao_eventos WHERE avaliacao_id=? AND tipo='LIBERADA_AUTOMATICAMENTE'").get(a.id);
  assert.equal(JSON.parse(ev.detalhes_json).origem, "AUTOMACAO");
  const items = queue(db, "entidade_id=? AND tipo='AV_NOVA'", a.id);
  assert.deepEqual(items.map(i => i.pessoa_id), [ids.aluno1], "somente o aluno da classe");
  assert.equal(items[0].status, "ENVIADA"); assert.equal(items[0].canal_interno, "ENTREGUE"); assert.equal(items[0].canal_push, "NAO_CONFIGURADO");
  assert.equal(items[0].chave_idempotencia, "nova:" + a.id + ":" + ids.aluno1);
  const box = inbox(db, ids.aluno1);
  assert.equal(box.length, 1);
  assert.equal(box[0].titulo, "Nova avaliação disponível");
  assert.equal(box[0].mensagem, "Uma nova avaliação de " + a.titulo + " está disponível. Confira o prazo e participe.");
  assert.equal(box[0].url, "/avaliacoes/" + a.id); assert.equal(box[0].id, items[0].id);
  for (const who of ["aluno2", "alunoB", "prof1", "prof2"]) assert.equal(inbox(db, ids[who]).length, 0, who);
  const exec = db.prepare("SELECT * FROM automacao_execucoes WHERE id=?").get(r.id);
  assert.equal(exec.origem, "CRON"); assert.equal(exec.status, "CONCLUIDA"); assert.ok(exec.duracao_ms >= 0);
  assert.equal(JSON.parse(exec.resumo_json).transicoes.liberadas_ou_encerradas, 1);
  // 14 (duplicidade): novas execuções não reenviam nada.
  await run(env); await run(env);
  assert.equal(queue(db, "tipo='AV_NOVA'").length, 1); assert.equal(inbox(db, ids.aluno1).length, 1);
  assert.throws(() => db.prepare("INSERT INTO avaliacao_notificacoes_fila(id,igreja_id,pessoa_id,tipo,categoria,titulo,mensagem,url,agendada_para,status,tentativas,max_tentativas,chave_idempotencia,created_at,updated_at) VALUES ('x',?,?,'AV_NOVA','AVALIACOES','t','m','/avaliacoes','x','PENDENTE',0,5,?,'x','x')").run(IG_A, ids.aluno1, items[0].chave_idempotencia), /UNIQUE/);
 } finally { db.close(); }
});

test("Sem envios retroativos: avaliação liberada antes da ativação do motor não gera aviso em massa", async () => {
 resetNotificationColumnsCache();
 const ctx = await setup();
 const {db, env, call} = ctx;
 try {
  for (const f of ["0008_attendance.sql", "0009_notifications.sql", "0010_push.sql"]) db.exec(readFileSync(new URL("../d1/migrations/" + f, import.meta.url), "utf8"));
  await published(call, "prof1", {encerra_em: later(100)});
  await run(env);
  assert.equal(queue(db, "tipo IN ('AV_NOVA','AV_LEMBRETE')").length, 0);
  // Agendada que vence antes da primeira execução do Cron: liberada pelo próprio motor, o aviso sai.
  resetNotificationColumnsCache();
  const b = await published(call, "prof1", {modo_liberacao: "AGENDADA", libera_em: later(5)});
  db.prepare("UPDATE avaliacoes SET libera_em=? WHERE id=?").run(ago(3), b.id);
  db.exec("DELETE FROM automacao_estado");
  await run(env);
  assert.equal(queue(db, "tipo='AV_NOVA' AND entidade_id=? AND status='ENVIADA'", b.id).length, 1);
  assert.equal(queue(db, "tipo='AV_NOVA'").length, 1, "a liberada antes da ativação continua sem aviso");
 } finally { db.close(); }
});

test("2, 3, 4 e 10: expiração da tentativa, correção automática, resultado sem dados sensíveis e encerramento automático", async () => {
 const {db, env, call, ids} = await base();
 try {
  const a = await published(call, "prof1", {exibicao_resultado: "IMEDIATA", duracao_minutos: 40});
  const t = await startAttempt(call, "aluno1", a.id);
  // O cronômetro individual termina sem o aluno entregar e sem ninguém conectado.
  db.prepare("UPDATE avaliacao_tentativas SET iniciada_em=?,prazo_em=? WHERE id=?").run(ago(41), ago(0.05), t.id);
  let r = await run(env);
  assert.equal(r.status, "CONCLUIDA", JSON.stringify(r));
  const tt = db.prepare("SELECT status,finalizacao,correcao_status FROM avaliacao_tentativas WHERE id=?").get(t.id);
  assert.equal(tt.status, "EXPIRADA"); assert.equal(tt.finalizacao, "AUTOMATICA"); assert.equal(tt.correcao_status, "CONCLUIDA");
  assert.equal(r.resumo.transicoes.tentativas_expiradas, 1); assert.ok(r.resumo.transicoes.corrigidas >= 1);
  const res = db.prepare("SELECT publicado_em,nota FROM avaliacao_resultados WHERE avaliacao_id=? AND pessoa_id=?").get(a.id, ids.aluno1);
  assert.ok(res.publicado_em, "divulgação imediata pelo motor");
  const n = queue(db, "tipo='AV_RESULTADO' AND entidade_id=?", a.id);
  assert.equal(n.length, 1); assert.equal(n[0].status, "ENVIADA");
  assert.equal(n[0].titulo, "Resultado disponível"); assert.equal(n[0].url, "/avaliacoes/" + a.id + "/resultado");
  assert.doesNotMatch(n[0].mensagem + JSON.stringify(pushPayload(n[0])), /nota|acert|%|Noé|gabarito|aprovad|reprovad/i, "sem nota ou gabarito na tela bloqueada");
  // Encerramento automático pelo horário do servidor, com retrato do público.
  db.prepare("UPDATE avaliacoes SET libera_em=?,liberada_em=?,encerra_em=? WHERE id=?").run(ago(60), ago(60), ago(0.05), a.id);
  r = await run(env);
  const row = db.prepare("SELECT status,encerramento_modo,encerrada_em,encerra_em FROM avaliacoes WHERE id=?").get(a.id);
  assert.equal(row.status, "ENCERRADA"); assert.equal(row.encerramento_modo, "AUTOMATICO"); assert.equal(row.encerrada_em, row.encerra_em);
  assert.equal(JSON.parse(db.prepare("SELECT detalhes_json FROM avaliacao_eventos WHERE avaliacao_id=? AND tipo='ENCERRADA_AUTOMATICAMENTE'").get(a.id).detalhes_json).origem, "AUTOMACAO");
  assert.ok(db.prepare("SELECT count(*) n FROM avaliacao_publico_historico WHERE avaliacao_id=?").get(a.id).n >= 1, "público retratado no encerramento");
 } finally { db.close(); }
});

test("5 e 6: divulgação agendada e 'após o encerramento' com encerramento antecipado (data efetiva), pendentes protegidos", async () => {
 const {db, env, call, ids} = await base();
 try {
  // Após o encerramento + encerramento antecipado.
  const a = await published(call, "prof1", {exibicao_resultado: "APOS_ENCERRAMENTO"});
  await finishAttempt(call, "aluno1", a.id);
  await run(env);
  assert.equal(db.prepare("SELECT publicado_em FROM avaliacao_resultados WHERE avaliacao_id=?").get(a.id).publicado_em, null, "antes do encerramento não divulga");
  assert.equal(queue(db, "tipo='AV_RESULTADO'").length, 0);
  const d = (await call("prof1", "GET", A(a.id))).body;
  assert.equal((await call("prof1", "POST", A(a.id) + "/encerrar", {versao: d.versao, confirmacao: true})).status, 200);
  const row = db.prepare("SELECT encerrada_em,encerra_em FROM avaliacoes WHERE id=?").get(a.id);
  assert.ok(row.encerrada_em < row.encerra_em, "encerrada antes do prazo previsto");
  await run(env);
  assert.ok(db.prepare("SELECT publicado_em FROM avaliacao_resultados WHERE avaliacao_id=?").get(a.id).publicado_em, "divulga na data efetiva de encerramento");
  assert.equal(queue(db, "tipo='AV_RESULTADO' AND entidade_id=? AND status='ENVIADA'", a.id).length, 1);

  // Pendentes de correção continuam protegidos e o professor responsável é avisado.
  const b = await published(call, "prof1", {exibicao_resultado: "APOS_ENCERRAMENTO"}, [MC, DISC]);
  await finishAttempt(call, "aluno1", b.id);
  const db2 = (await call("prof1", "GET", A(b.id))).body;
  assert.equal((await call("prof1", "POST", A(b.id) + "/encerrar", {versao: db2.versao, confirmacao: true})).status, 200);
  await run(env);
  assert.equal(db.prepare("SELECT publicado_em FROM avaliacao_resultados WHERE avaliacao_id=?").get(b.id)?.publicado_em ?? null, null, "pendente não divulga");
  const pend = queue(db, "tipo='AV_PROF_ENCERRADA_PENDENTE' AND entidade_id=?", b.id);
  assert.deepEqual(pend.map(p => p.pessoa_id), [ids.prof1], "somente o professor responsável pela classe");
  assert.equal(pend[0].status, "ENVIADA");

  // Divulgação agendada vencida, sem usuários.
  const c = await published(call, "prof1", {exibicao_resultado: "MANUAL"});
  await finishAttempt(call, "aluno1", c.id);
  let r = (await call("prof1", "GET", A(c.id) + "/resultados")).body;
  r = (await call("prof1", "PUT", A(c.id) + "/divulgacao", {versao: r.avaliacao.versao, divulgacao_modo: "AGENDADA", divulgacao_em: later(60)})).body;
  assert.equal(r.divulgacao.modo, "AGENDADA");
  await run(env);
  assert.equal(db.prepare("SELECT publicado_em FROM avaliacao_resultados WHERE avaliacao_id=?").get(c.id).publicado_em, null);
  db.prepare("UPDATE avaliacoes SET divulgacao_em=? WHERE id=?").run(ago(0.05), c.id);
  const out = await run(env);
  assert.ok(out.resumo.transicoes.divulgadas >= 1, JSON.stringify(out.resumo));
  assert.ok(db.prepare("SELECT publicado_em FROM avaliacao_resultados WHERE avaliacao_id=?").get(c.id).publicado_em);
  assert.equal(queue(db, "tipo='AV_RESULTADO' AND entidade_id=? AND status='ENVIADA'", c.id).length, 1);
 } finally { db.close(); }
});

test("8 e 9: lembretes configuráveis só para quem não concluiu e tem tentativa; sem lembrete retroativo em prazo curto; avaliação em andamento", async () => {
 const {db, env, call, ids} = await base();
 try {
  const aluno3 = addStudent(db, "Aluno Três"), aluno4 = addStudent(db, "Aluno Quatro");
  const a = await published(call, "prof1", {duracao_minutos: 40});
  await finishAttempt(call, "aluno1", a.id);
  // Liberada há uma hora, encerra em 110 minutos: janela do lembrete de 2 horas.
  db.prepare("UPDATE avaliacoes SET liberada_em=?,encerra_em=? WHERE id=?").run(ago(60), later(110), a.id);
  // Aluno 4 começou há 35 minutos e o cronômetro termina em 5: aviso de avaliação em andamento.
  db.prepare("INSERT INTO avaliacao_tentativas(id,igreja_id,avaliacao_id,pessoa_id,numero,status,iniciada_em,prazo_em,created_at,updated_at) SELECT 'tt-andamento',igreja_id,avaliacao_id,?,1,'EM_ANDAMENTO',?,?,?,? FROM avaliacao_tentativas WHERE avaliacao_id=? LIMIT 1").run(aluno4, ago(5), later(5), ago(5), ago(5), a.id);
  // Prazo curto: criada agora com encerramento em 100 minutos (o lembrete de 2 h já teria passado).
  const short = await published(call, "prof1", {encerra_em: later(100)});
  await run(env);
  const rem = queue(db, "tipo='AV_LEMBRETE' AND entidade_id=?", a.id);
  assert.deepEqual(rem.map(x => x.pessoa_id).sort(), [aluno3].sort(), "nem quem concluiu (aluno1) nem quem está respondendo (aluno4)");
  assert.equal(JSON.parse(rem[0].detalhes_json).antecedencia_minutos, 120);
  assert.match(rem[0].mensagem, /encerra em 2 horas/);
  assert.equal(rem[0].status, "ENVIADA"); assert.equal(rem[0].expira_em, db.prepare("SELECT encerra_em FROM avaliacoes WHERE id=?").get(a.id).encerra_em);
  assert.equal(queue(db, "tipo='AV_LEMBRETE' AND entidade_id=?", short.id).length, 0, "sem lembrete retroativo");
  const and = queue(db, "tipo='AV_EM_ANDAMENTO'");
  assert.deepEqual(and.map(x => x.pessoa_id), [aluno4]); assert.equal(and[0].status, "ENVIADA");
  // Quem já concluiu não recebe nem o aviso de nova avaliação (revalidado antes do envio).
  const nova = queue(db, "tipo='AV_NOVA' AND entidade_id=? AND pessoa_id=?", a.id, ids.aluno1)[0];
  assert.equal(nova.status, "IGNORADA"); assert.match(nova.motivo_falha, /concluiu/);
  // Configuração da igreja: lembrete de 2 h desligado pelo administrador.
  assert.equal((await call("adminA", "PUT", NT + "configuracao", {lembrete_2h: false})).status, 200);
  const b = await published(call, "prof1");
  db.prepare("UPDATE avaliacoes SET liberada_em=?,encerra_em=? WHERE id=?").run(ago(60), later(110), b.id);
  await run(env);
  assert.equal(queue(db, "tipo='AV_LEMBRETE' AND entidade_id=?", b.id).length, 0);
  // Lembrete enfileirado mas o aluno concluiu antes do envio: revalidação ignora.
  db.prepare("UPDATE avaliacao_notificacoes_fila SET status='PENDENTE',canal_interno=NULL,processada_em=NULL,tentativas=0 WHERE id=?").run(rem[0].id);
  db.prepare("DELETE FROM notificacoes WHERE id=?").run(rem[0].id);
  db.prepare("INSERT INTO avaliacao_tentativas(id,igreja_id,avaliacao_id,pessoa_id,numero,status,iniciada_em,finalizada_em,created_at,updated_at) SELECT 'tt-a3',igreja_id,avaliacao_id,?,1,'ENVIADA',?,?,?,? FROM avaliacao_tentativas WHERE avaliacao_id=? LIMIT 1").run(aluno3, ago(3), ago(1), ago(3), ago(1), a.id);
  await processQueue(env, {onlyId: rem[0].id});
  assert.equal(db.prepare("SELECT status FROM avaliacao_notificacoes_fila WHERE id=?").get(rem[0].id).status, "IGNORADA");
 } finally { db.close(); }
});

test("11, 12 e 13: preferências, horário de silêncio (Push adiado, caixa interna imediata) e fuso horário da igreja", async () => {
 const {db, env, call, ids} = await base(await pushEnv());
 const push = mockPush(201);
 try {
  const pref = await call("aluno1", "GET", NT + "preferencias");
  assert.equal(pref.status, 200); assert.equal(pref.body.preferencias.salvo, false); assert.equal(pref.body.push.configurado, true);
  assert.equal(pref.body.opcoes.correcoes, false); assert.equal(pref.body.opcoes.resultados, true);
  assert.equal((await call("aluno1", "PUT", NT + "preferencias", {silencio_inicio: "22:00"})).status, 400);
  assert.equal((await call("aluno1", "PUT", NT + "preferencias", {lembretes: "sim"})).status, 400);
  assert.equal((await call("aluno1", "PUT", NT + "preferencias", {horario_preferencial: "7h"})).status, 400);
  // Recusa de Push registrada (o aplicativo não pede de novo).
  const denied = await call("aluno1", "PUT", NT + "preferencias", {push_recusado: true});
  assert.ok(denied.body.preferencias.push_recusado_em);
  await addDevice(db, IG_A, ids.aluno1);
  // Silêncio cobrindo o horário atual no fuso da igreja.
  const zone = "America/Sao_Paulo", {hm} = localParts(new Date().toISOString(), zone);
  const shift = (h, d) => { const [x, y] = h.split(":").map(Number); const m = (x * 60 + y + d + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); };
  const quiet = {silencio_inicio: shift(hm, -60), silencio_fim: shift(hm, 60)};
  assert.equal((await call("aluno1", "PUT", NT + "preferencias", quiet)).status, 200);
  const a = await published(call, "prof1", {modo_liberacao: "AGENDADA", libera_em: later(5)});
  db.prepare("UPDATE avaliacoes SET libera_em=? WHERE id=?").run(ago(0.05), a.id);
  await run(env);
  let item = queue(db, "tipo='AV_NOVA' AND entidade_id=?", a.id)[0];
  assert.equal(item.status, "PENDENTE"); assert.equal(item.canal_interno, "ENTREGUE"); assert.match(item.motivo_falha, /silêncio/);
  assert.equal(inbox(db, ids.aluno1).length, 1, "caixa interna recebe na hora");
  assert.equal(push.calls.length, 0, "Push não sai no silêncio");
  const end = quietHoursEnd(new Date().toISOString(), zone, quiet.silencio_inicio, quiet.silencio_fim);
  assert.equal(item.agendada_para, end);
  await run(env, new Date(Date.parse(end) + 1000));
  item = queue(db, "id=?", item.id)[0];
  assert.equal(item.status, "ENVIADA"); assert.equal(item.canal_push, "ACEITO"); assert.ok(item.push_aceito_em); assert.equal(item.recebida_em, null, "aceito pelo serviço não é recebido no aparelho");
  assert.equal(push.calls.length, 1); assert.equal(inbox(db, ids.aluno1).length, 1, "a caixa interna não duplica");
  assert.match(String(push.calls[0].headers.Authorization), /^vapid t=/);
  // Confirmação de recebimento pelo Service Worker do aparelho (diferente do aceite).
  assert.equal((await call("aluno2", "POST", NT + "recebida", {id: item.id, evento: "recebida"})).status, 404, "só o destinatário confirma");
  assert.equal((await call("aluno1", "POST", NT + "recebida", {id: item.id, evento: "recebida"})).status, 200);
  assert.ok(queue(db, "id=?", item.id)[0].recebida_em);
  // Preferência desativada: o aviso é ignorado (sem caixa e sem Push).
  assert.equal((await call("aluno1", "PUT", NT + "preferencias", {avaliacoes: false, silencio_inicio: null, silencio_fim: null})).status, 200);
  const b = await published(call, "prof1", {modo_liberacao: "AGENDADA", libera_em: later(5)});
  db.prepare("UPDATE avaliacoes SET libera_em=? WHERE id=?").run(ago(0.05), b.id);
  await run(env);
  const off = queue(db, "tipo='AV_NOVA' AND entidade_id=?", b.id)[0];
  assert.equal(off.status, "IGNORADA"); assert.match(off.motivo_falha, /preferências/);
  // Só a caixa interna: Push desligado pela pessoa.
  assert.equal((await call("aluno1", "PUT", NT + "preferencias", {avaliacoes: true, push: false})).status, 200);
  const c = await published(call, "prof1", {modo_liberacao: "AGENDADA", libera_em: later(5)});
  db.prepare("UPDATE avaliacoes SET libera_em=? WHERE id=?").run(ago(0.05), c.id);
  await run(env);
  const only = queue(db, "tipo='AV_NOVA' AND entidade_id=?", c.id)[0];
  assert.equal(only.status, "ENVIADA"); assert.equal(only.canal_push, "DESATIVADO"); assert.equal(push.calls.length, 1);

  // Fuso: o resumo diário do professor sai às 07:00 no fuso da igreja.
  await finishAttempt(call, "aluno1", (await published(call, "prof1", {}, [DISC])).id);
  const at = new Date("2026-12-29T09:30:00.000Z"); // 06:30 em São Paulo; 18:30 em Tóquio
  await run(env, at, true);
  assert.equal(queue(db, "tipo='AV_PROF_CORRECOES'").length, 0, "antes das 07:00 locais");
  assert.equal((await call("adminA", "PUT", "/api/avaliacoes/configuracoes", {fuso_horario: "Asia/Tokyo"})).status, 200);
  await run(env, new Date(at.getTime() + 60000), true);
  const dig = queue(db, "tipo='AV_PROF_CORRECOES'");
  assert.deepEqual(dig.map(x => x.pessoa_id), [ids.prof1], "somente o professor com correções pendentes nas suas classes");
  assert.equal(dig[0].chave_idempotencia, "resumo-correcoes:" + ids.prof1 + ":2026-12-29");
  assert.match(dig[0].mensagem, /1 correção pendente/);
  await run(env, new Date(at.getTime() + 120000), true);
  assert.equal(queue(db, "tipo='AV_PROF_CORRECOES'").length, 1, "um resumo por dia");
  // Funções de horário: janela que cruza a meia-noite e conversão de horário local.
  assert.equal(inQuietHours("2026-12-29T01:30:00.000Z", "America/Sao_Paulo", "22:00", "07:00"), true);
  assert.equal(inQuietHours("2026-12-29T12:00:00.000Z", "America/Sao_Paulo", "22:00", "07:00"), false);
  assert.equal(quietHoursEnd("2026-12-29T01:30:00.000Z", "America/Sao_Paulo", "22:00", "07:00"), "2026-12-29T10:00:00.000Z");
  assert.equal(zonedToUtc("2026-12-29", "07:00", "Asia/Tokyo"), "2026-12-28T22:00:00.000Z");
 } finally { push.restore(); db.close(); }
});

test("14 e 15: idempotência e concorrência (trava global e reserva atômica da fila)", async () => {
 const {db, env, ids} = await base();
 try {
  const [r1, r2] = await Promise.all([run(env), run(env)]);
  assert.deepEqual([r1.status, r2.status].sort(), ["CONCLUIDA", "IGNORADA"], "uma execução por vez");
  assert.equal(db.prepare("SELECT count(*) n FROM automacao_execucoes WHERE status='IGNORADA'").get().n, 1);
  // Trava expirada (execução interrompida) é retomada pela próxima.
  db.prepare("UPDATE automacao_travas SET dono='morta',expira_em=?").run(later(3));
  assert.equal((await run(env)).status, "IGNORADA");
  db.prepare("UPDATE automacao_travas SET expira_em=?").run(ago(1));
  assert.equal((await run(env)).status, "CONCLUIDA");
  // Dois processadores simultâneos nunca entregam o mesmo item.
  const now = new Date().toISOString();
  for (let i = 0; i < 30; i++) db.prepare("INSERT INTO avaliacao_notificacoes_fila(id,igreja_id,pessoa_id,tipo,categoria,entidade_tipo,titulo,mensagem,url,agendada_para,status,tentativas,max_tentativas,chave_idempotencia,created_at,updated_at) VALUES (?,?,?,'AV_TESTE','TESTE','TESTE','Teste','Mensagem','/notificacoes',?,'PENDENTE',0,5,?,?,?)").run(crypto.randomUUID().replace(/-/g, ""), IG_A, ids.aluno1, now, "conc:" + i, now, now);
  const [p1, p2, p3] = await Promise.all([processQueue(env, {limits: {fila: 20, push: 5}}), processQueue(env, {limits: {fila: 20, push: 5}}), processQueue(env, {limits: {fila: 20, push: 5}})]);
  assert.equal(p1.enviadas + p2.enviadas + p3.enviadas, 30);
  assert.equal(inbox(db, ids.aluno1).length, 30);
  assert.equal(queue(db, "status='ENVIADA'").length, 30);
  // Item abandonado em PROCESSANDO volta à fila e é entregue uma única vez.
  const stuck = crypto.randomUUID().replace(/-/g, "");
  db.prepare("INSERT INTO avaliacao_notificacoes_fila(id,igreja_id,pessoa_id,tipo,categoria,entidade_tipo,titulo,mensagem,url,agendada_para,status,tentativas,max_tentativas,chave_idempotencia,lote_id,processando_desde,created_at,updated_at) VALUES (?,?,?,'AV_TESTE','TESTE','TESTE','Teste','Mensagem','/notificacoes',?,'PROCESSANDO',1,5,'stuck','lote-morto',?,?,?)").run(stuck, IG_A, ids.aluno1, ago(10), ago(10), ago(10), ago(10));
  const s = await processQueue(env);
  assert.equal(s.recuperadas, 1);
  assert.equal(queue(db, "id=?", stuck)[0].status, "ENVIADA");
  assert.equal(inbox(db, ids.aluno1).length, 31);
 } finally { db.close(); }
});

test("16 e 17: retentativas com backoff e limite, reprocessamento autorizado e remoção de inscrições inválidas", async () => {
 const {db, env, call, ids} = await base(await pushEnv());
 const push = mockPush(503);
 try {
  await addDevice(db, IG_A, ids.aluno1);
  const id = crypto.randomUUID().replace(/-/g, ""), t0 = Date.now();
  db.prepare("INSERT INTO avaliacao_notificacoes_fila(id,igreja_id,pessoa_id,tipo,categoria,entidade_tipo,titulo,mensagem,url,agendada_para,status,tentativas,max_tentativas,chave_idempotencia,created_at,updated_at) VALUES (?,?,?,'AV_TESTE','TESTE','TESTE','Teste','Mensagem','/notificacoes',?,'PENDENTE',0,5,'retry',?,?)").run(id, IG_A, ids.aluno1, new Date(t0).toISOString(), new Date(t0).toISOString(), new Date(t0).toISOString());
  let now = t0;
  const waits = [];
  for (let i = 1; i <= 5; i++) {
   await processQueue(env, {now: new Date(now).toISOString()});
   const it = queue(db, "id=?", id)[0];
   assert.equal(it.tentativas, i);
   if (i < 5) {
    assert.equal(it.status, "PENDENTE"); assert.equal(it.canal_push, "FALHA"); assert.equal(it.canal_interno, "ENTREGUE");
    const wait = Date.parse(it.proxima_tentativa_em) - now; waits.push(wait);
    // Antes do horário da próxima tentativa nada acontece.
    await processQueue(env, {now: new Date(now + wait - 1000).toISOString()});
    assert.equal(queue(db, "id=?", id)[0].tentativas, i);
    now += wait;
   } else {
    assert.equal(it.status, "FALHA"); assert.match(it.motivo_falha, /5 tentativas/);
   }
  }
  assert.deepEqual(waits, [1, 2, 3, 4].map(n => backoffMs(n)));
  assert.ok(waits[3] > waits[0], "espera crescente");
  assert.equal(push.calls.length, 5); assert.equal(inbox(db, ids.aluno1).length, 1, "caixa interna entregue uma única vez");
  // Diagnóstico mostra a falha (sem segredos); reprocessar exige administrador e confirmação.
  const diag = await call("adminA", "GET", "/api/avaliacoes/automacoes/diagnostico");
  assert.equal(diag.status, 200); assert.equal(diag.body.fila.por_status.FALHA, 1); assert.equal(diag.body.falhas_recentes[0].id, id);
  assert.doesNotMatch(JSON.stringify(diag.body), /fcm\.googleapis|p256dh|PUSH_VAPID|"auth"|"d":/);
  assert.equal((await call("superA", "POST", "/api/avaliacoes/automacoes/reprocessar", {confirmacao: true})).status, 403);
  assert.equal((await call("adminA", "POST", "/api/avaliacoes/automacoes/reprocessar", {})).status, 400);
  const rep = await call("adminA", "POST", "/api/avaliacoes/automacoes/reprocessar", {confirmacao: true});
  assert.equal(rep.body.reprocessadas, 1);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_eventos WHERE tipo='NOTIFICACOES_REPROCESSADAS'").get().n, 1);
  push.status = 201;
  await processQueue(env);
  const ok = queue(db, "id=?", id)[0];
  assert.equal(ok.status, "ENVIADA"); assert.equal(ok.canal_push, "ACEITO"); assert.equal(inbox(db, ids.aluno1).length, 1);
  // Inscrição inválida (410): removida e registrada; a caixa interna continua entregue.
  push.status = 410;
  const id2 = crypto.randomUUID().replace(/-/g, "");
  db.prepare("INSERT INTO avaliacao_notificacoes_fila(id,igreja_id,pessoa_id,tipo,categoria,entidade_tipo,titulo,mensagem,url,agendada_para,status,tentativas,max_tentativas,chave_idempotencia,created_at,updated_at) VALUES (?,?,?,'AV_TESTE','TESTE','TESTE','Teste','Mensagem','/notificacoes',?,'PENDENTE',0,5,'invalid',?,?)").run(id2, IG_A, ids.aluno1, new Date().toISOString(), new Date().toISOString(), new Date().toISOString());
  await processQueue(env);
  const inv = queue(db, "id=?", id2)[0];
  assert.equal(inv.status, "ENVIADA"); assert.equal(inv.canal_push, "SEM_DISPOSITIVO"); assert.match(inv.motivo_falha, /inválida/);
  assert.equal(db.prepare("SELECT count(*) n FROM push_dispositivos WHERE pessoa_id=?").get(ids.aluno1).n, 0);
  assert.equal(db.prepare("SELECT count(*) n FROM notificacoes_push_envios WHERE status='INVALIDA'").get().n, 1);
  assert.match(db.prepare("SELECT dispositivo_hash FROM notificacoes_push_envios LIMIT 1").get().dispositivo_hash, /^[0-9a-f]{64}$/, "endpoint guardado só como hash no histórico");
  // Teste de notificação pela API: limitado a um a cada 30 segundos.
  push.status = 201;
  await addDevice(db, IG_A, ids.aluno1, 2);
  const t1 = await call("aluno1", "POST", NT + "teste", {});
  assert.equal(t1.status, 200); assert.equal(t1.body.canal_push, "ACEITO"); assert.match(t1.body.observacao, /confirmada/);
  assert.equal((await call("aluno1", "POST", NT + "teste", {})).status, 429);
  assert.equal(classifyPushStatus(429), "TEMPORARIA"); assert.equal(classifyPushStatus(403), "RECUSADO"); assert.equal(classifyPushStatus(404), "INVALIDA");
 } finally { push.restore(); db.close(); }
});

test("18: central de notificações com categorias, paginação, marcar lidas e destino conferido com as permissões atuais", async () => {
 const {db, env, call, ids} = await base();
 const tokenOf = name => (name + "x".repeat(43)).slice(0, 43);
 const inboxApi = async (who, path = "", body) => {
  const res = await notifications(new Request(ORIGIN + "/api/notifications" + path, {method: body ? "POST" : "GET", headers: {Cookie: "__Host-ebd_session=" + tokenOf(who), Origin: ORIGIN, ...(body ? {"Content-Type": "application/json"} : {})}, body: body ? JSON.stringify(body) : undefined}), env);
  return {status: res.status, body: await res.json()};
 };
 try {
  const a = await published(call, "prof1", {exibicao_resultado: "MANUAL"});
  const tipos = [...Array(12).fill("NOVA_AULA"), "AV_NOVA", "AV_RESULTADO", "CAMPANHA", "AV_LEMBRETE"];
  const idOf = i => String(i).padStart(32, "a");
  tipos.forEach((t, i) => db.prepare("INSERT INTO notificacoes(id,igreja_id,pessoa_id,tipo,titulo,mensagem,url,lida,created_at) VALUES (?,?,?,?,?,?,?,0,?)").run(idOf(i), IG_A, ids.aluno1, t, "T" + i, "M" + i, t === "AV_RESULTADO" ? "/avaliacoes/" + a.id + "/resultado" : "/inicio", new Date(Date.parse("2026-12-20T10:00:00Z") + i * 60000).toISOString()));
  db.prepare("INSERT INTO avaliacao_notificacoes_fila(id,igreja_id,pessoa_id,tipo,categoria,entidade_tipo,entidade_id,titulo,mensagem,url,agendada_para,status,tentativas,max_tentativas,chave_idempotencia,created_at,updated_at) VALUES (?,?,?,'AV_RESULTADO','RESULTADOS','AVALIACAO',?,'Resultado disponível','m',?,?,'ENVIADA',1,5,'res-x',?,?)").run(idOf(13), IG_A, ids.aluno1, a.id, "/avaliacoes/" + a.id + "/resultado", ago(1), ago(1), ago(1));
  let all = await inboxApi("aluno1");
  assert.equal(all.status, 200); assert.equal(all.body.items.length, 16); assert.equal(all.body.nao_lidas, 16);
  assert.equal(all.body.items[0].categoria, "LEMBRETES"); assert.equal(all.body.nao_lidas_por_categoria.AULAS, 12);
  const av = await inboxApi("aluno1", "?categoria=AVALIACOES");
  assert.deepEqual(av.body.items.map(i => i.tipo), ["AV_NOVA"]);
  assert.deepEqual((await inboxApi("aluno1", "?categoria=COMUNICADOS")).body.items.map(i => i.tipo), ["CAMPANHA"]);
  assert.equal((await inboxApi("aluno1", "?categoria=XYZ")).status, 400);
  const p1 = await inboxApi("aluno1", "?limite=10");
  assert.equal(p1.body.items.length, 10); assert.ok(p1.body.proximo);
  const p2 = await inboxApi("aluno1", "?limite=10&antes=" + encodeURIComponent(p1.body.proximo));
  assert.equal(p2.body.items.length, 6); assert.equal(p2.body.proximo, null);
  assert.equal(new Set([...p1.body.items, ...p2.body.items].map(i => i.id)).size, 16, "sem repetição entre páginas");
  assert.equal((await inboxApi("aluno2")).body.items.length, 0, "cada pessoa vê só a própria caixa");
  // Destino: resultado ainda não divulgado não abre; notificação de outra pessoa não existe para quem pede.
  const dest = await call("aluno1", "GET", NT + "destino?id=" + idOf(13));
  assert.equal(dest.status, 200); assert.equal(dest.body.permitido, false); assert.equal(dest.body.url, "/avaliacoes");
  assert.equal((await call("aluno2", "GET", NT + "destino?id=" + idOf(13))).status, 404);
  assert.equal((await call("aluno1", "GET", NT + "destino?id=../x")).status, 400);
  // Divulgado: o mesmo link passa a abrir.
  await finishAttempt(call, "aluno1", a.id);
  const r = (await call("prof1", "GET", A(a.id) + "/resultados")).body;
  assert.equal((await call("prof1", "POST", A(a.id) + "/divulgar", {versao: r.avaliacao.versao, confirmacao: true})).status, 200);
  const ok = await call("aluno1", "GET", NT + "destino?id=" + idOf(13));
  assert.equal(ok.body.permitido, true); assert.equal(ok.body.url, "/avaliacoes/" + a.id + "/resultado");
  assert.ok(queue(db, "id=?", idOf(13))[0].aberta_em, "abertura registrada");
  // Marcar uma e todas como lidas.
  assert.equal((await inboxApi("aluno1", "/read", {id: idOf(0)})).status, 200);
  assert.equal((await inboxApi("aluno1")).body.nao_lidas, 15);
  assert.equal((await inboxApi("aluno1", "/read", {all: true})).status, 200);
  all = await inboxApi("aluno1");
  assert.equal(all.body.nao_lidas, 0); assert.ok(all.body.items.every(i => i.lida));
  // Links nunca saem do aplicativo.
  for (const bad of ["https://mal.example", "//mal.example", "/avaliacoes/<script>", "javascript:alert(1)", "/administracao/usuarios"]) assert.equal(safeUrl(bad), "/notificacoes", bad);
  assert.equal(safeUrl("/avaliacoes/abc/resultado"), "/avaliacoes/abc/resultado");
 } finally { db.close(); }
});

test("19 e 22: isolamento entre igrejas, perfis do diagnóstico e autorização de exportação para professores", async () => {
 const {db, env, call, ids} = await base();
 try {
  // Item com pessoa de outra igreja nunca é entregue.
  const id = crypto.randomUUID().replace(/-/g, "");
  db.prepare("INSERT INTO avaliacao_notificacoes_fila(id,igreja_id,pessoa_id,tipo,categoria,entidade_tipo,titulo,mensagem,url,agendada_para,status,tentativas,max_tentativas,chave_idempotencia,created_at,updated_at) VALUES (?,?,?,'AV_TESTE','TESTE','TESTE','Teste','Mensagem','/notificacoes',?,'PENDENTE',0,5,'cross',?,?)").run(id, IG_B, ids.aluno1, ago(1), ago(1), ago(1));
  await processQueue(env);
  assert.equal(queue(db, "id=?", id)[0].status, "IGNORADA"); assert.equal(inbox(db, ids.aluno1).length, 0);
  db.prepare("UPDATE avaliacao_notificacoes_fila SET status='FALHA' WHERE id=?").run(id);
  // A falha pertence à igreja B: o administrador da igreja A não a vê nem a reprocessa.
  assert.equal((await call("adminA", "GET", "/api/avaliacoes/automacoes/diagnostico")).body.fila.por_status.FALHA, 0);
  assert.equal((await call("adminA", "POST", "/api/avaliacoes/automacoes/reprocessar", {confirmacao: true})).body.reprocessadas, 0);
  assert.equal((await call("adminB", "GET", "/api/avaliacoes/automacoes/diagnostico")).body.fila.por_status.FALHA, 1);
  for (const who of ["prof1", "aluno1", "pastorA"]) assert.equal((await call(who, "GET", "/api/avaliacoes/automacoes/diagnostico")).status, 403, who);
  assert.equal((await call("superA", "GET", "/api/avaliacoes/automacoes/diagnostico")).status, 200);
  assert.equal((await call("prof1", "PUT", NT + "configuracao", {exportacao_professores: true})).status, 403);
  assert.equal((await call("superA", "PUT", NT + "configuracao", {exportacao_professores: true})).status, 403);
  assert.equal((await call("aluno1", "GET", NT + "configuracao")).status, 403);
  assert.equal((await call("adminA", "PUT", NT + "configuracao", {exportacao_professores: "sim"})).status, 400);
  // Exportação: professor bloqueado por padrão; autorizado pelo administrador só no seu escopo; revogável.
  await published(call, "prof1");
  const rel = "/api/avaliacoes/relatorios/participacao?formato=json";
  assert.equal((await call("prof1", "GET", rel)).status, 403);
  assert.equal((await call("prof1", "GET", "/api/avaliacoes/escopo")).body.capacidades.exportar, false);
  assert.equal((await call("adminA", "PUT", NT + "configuracao", {exportacao_professores: true})).body.exportacao_professores, true);
  assert.equal((await call("prof1", "GET", "/api/avaliacoes/escopo")).body.capacidades.exportar, true);
  const okRel = await call("prof1", "GET", rel);
  assert.equal(okRel.status, 200, JSON.stringify(okRel.body));
  assert.doesNotMatch(JSON.stringify(okRel.body), /Jovens|aluno2/, "somente as classes do professor");
  assert.equal((await call("adminB", "GET", NT + "configuracao")).body.exportacao_professores, false, "autorização é por igreja");
  assert.equal((await call("adminA", "PUT", NT + "configuracao", {exportacao_professores: false})).status, 200);
  assert.equal((await call("prof1", "GET", rel)).status, 403);
  assert.deepEqual(db.prepare("SELECT tipo FROM avaliacao_eventos WHERE tipo LIKE 'EXPORTACAO_PROFESSORES_%' ORDER BY created_at").all().map(r => r.tipo), ["EXPORTACAO_PROFESSORES_AUTORIZADA", "EXPORTACAO_PROFESSORES_REVOGADA"]);
  assert.equal((await call("aluno1", "GET", rel)).status, 403);
 } finally { db.close(); }
});

test("20: transferência de aluno e troca de professor (classe histórica preservada, avisos revalidados)", async () => {
 const {db, env, call, ids} = await base();
 try {
  const a = await published(call, "prof1");
  const tid = await finishAttempt(call, "aluno1", a.id);
  const t = db.prepare("SELECT classe_id,classe_origem FROM avaliacao_tentativas WHERE id=?").get(tid);
  assert.deepEqual({...t}, {classe_id: C1, classe_origem: "REGISTRADA"});
  // Aviso pendente para quem foi transferido antes do envio: ignorado.
  const b = await published(call, "prof1");
  const id = crypto.randomUUID().replace(/-/g, "");
  db.prepare("INSERT INTO avaliacao_notificacoes_fila(id,igreja_id,pessoa_id,tipo,categoria,entidade_tipo,entidade_id,titulo,mensagem,url,agendada_para,status,tentativas,max_tentativas,chave_idempotencia,created_at,updated_at) VALUES (?,?,?,'AV_NOVA','AVALIACOES','AVALIACAO',?,'Nova avaliação disponível','m',?,?,'PENDENTE',0,5,'transf',?,?)").run(id, IG_A, ids.aluno1, b.id, "/avaliacoes/" + b.id, ago(1), ago(1), ago(1));
  db.prepare("UPDATE pessoas SET classe_id=? WHERE id=?").run(C2, ids.aluno1);
  await processQueue(env);
  const it = queue(db, "id=?", id)[0];
  assert.equal(it.status, "IGNORADA"); assert.match(it.motivo_falha, /elegível/);
  assert.deepEqual({...db.prepare("SELECT classe_id,classe_origem FROM avaliacao_tentativas WHERE id=?").get(tid)}, {classe_id: C1, classe_origem: "REGISTRADA"}, "a classe da tentativa não muda");
  // Professor que deixou a classe não recebe aviso dela.
  const pid = crypto.randomUUID().replace(/-/g, "");
  db.prepare("INSERT INTO avaliacao_notificacoes_fila(id,igreja_id,pessoa_id,tipo,categoria,entidade_tipo,entidade_id,titulo,mensagem,url,agendada_para,status,tentativas,max_tentativas,chave_idempotencia,created_at,updated_at) VALUES (?,?,?,'AV_PROF_ENCERRAMENTO','AVALIACOES','AVALIACAO',?,'t','m',?,?,'PENDENTE',0,5,'prof-x',?,?)").run(pid, IG_A, ids.prof1, b.id, "/avaliacoes/" + b.id, ago(1), ago(1), ago(1));
  db.prepare("UPDATE pessoas SET classe_id=NULL WHERE id=?").run(ids.prof1);
  await processQueue(env);
  assert.equal(queue(db, "id=?", pid)[0].status, "IGNORADA");
  // Pessoa desativada: nada é entregue.
  db.prepare("UPDATE pessoas SET ativo=0 WHERE id=?").run(ids.aluno2);
  const did = crypto.randomUUID().replace(/-/g, "");
  db.prepare("INSERT INTO avaliacao_notificacoes_fila(id,igreja_id,pessoa_id,tipo,categoria,entidade_tipo,titulo,mensagem,url,agendada_para,status,tentativas,max_tentativas,chave_idempotencia,created_at,updated_at) VALUES (?,?,?,'AV_TESTE','TESTE','TESTE','t','m','/notificacoes',?,'PENDENTE',0,5,'inativo',?,?)").run(did, IG_A, ids.aluno2, ago(1), ago(1), ago(1));
  await processQueue(env);
  assert.equal(queue(db, "id=?", did)[0].status, "IGNORADA");
 } finally { db.close(); }
});

test("Alterações importantes agrupadas (prazo + cancelamento) e cancelamento descarta avisos pendentes", async () => {
 const {db, env, call, ids} = await base();
 try {
  const a = await published(call, "prof1", {encerra_em: later(600)});
  let d = (await call("prof1", "GET", A(a.id))).body;
  const re = await call("prof1", "POST", A(a.id) + "/reagendar", {versao: d.versao, encerra_em: later(900)});
  assert.equal(re.status, 200, JSON.stringify(re.body));
  // Um lembrete pendente do aluno deve ser descartado pelo cancelamento.
  const pend = crypto.randomUUID().replace(/-/g, "");
  db.prepare("INSERT INTO avaliacao_notificacoes_fila(id,igreja_id,pessoa_id,tipo,categoria,entidade_tipo,entidade_id,titulo,mensagem,url,agendada_para,status,tentativas,max_tentativas,chave_idempotencia,created_at,updated_at) VALUES (?,?,?,'AV_LEMBRETE','LEMBRETES','AVALIACAO',?,'t','m','/avaliacoes',?,'PENDENTE',0,5,'lem-pend',?,?)").run(pend, IG_A, ids.aluno1, a.id, later(30), ago(1), ago(1));
  await run(env);
  let alt = queue(db, "tipo='AV_ALTERACAO'");
  assert.equal(alt.length, 1); assert.equal(alt[0].status, "PENDENTE", "aguarda a janela de agrupamento");
  d = (await call("prof1", "GET", A(a.id))).body;
  assert.equal((await call("prof1", "POST", A(a.id) + "/cancelar", {versao: d.versao, confirmacao: true, motivo: "Erro"})).status, 200);
  await run(env);
  alt = queue(db, "tipo='AV_ALTERACAO'");
  assert.equal(alt.length, 1, "uma única notificação para as duas alterações");
  const det = JSON.parse(alt[0].detalhes_json);
  assert.equal(det.PRAZO, 1); assert.equal(det.CANCELADA, 1);
  assert.equal(queue(db, "id=?", pend)[0].status, "CANCELADA");
  await run(env, new Date(Date.now() + 6 * 60000));
  alt = queue(db, "tipo='AV_ALTERACAO'");
  assert.equal(alt[0].status, "ENVIADA"); assert.equal(alt[0].titulo, "Avaliação cancelada");
  assert.equal(inbox(db, ids.aluno1).find(n => n.tipo === "AV_ALTERACAO").mensagem, alterationMessage(a.titulo, {CANCELADA: 1}).mensagem);
  assert.equal(alterationMessage("X", {PRAZO: 1, REVISAO: 1}).titulo, "Alterações em avaliação");
  // Mudança irrelevante de prazo (< 15 min) não notifica.
  const b = await published(call, "prof1", {encerra_em: later(600)});
  const bd = (await call("prof1", "GET", A(b.id))).body;
  assert.equal((await call("prof1", "POST", A(b.id) + "/reagendar", {versao: bd.versao, encerra_em: new Date(Date.parse(bd.encerra_em) + 5 * 60000).toISOString()})).status, 200);
  await run(env);
  assert.equal(queue(db, "tipo='AV_ALTERACAO' AND entidade_id=?", b.id).length, 0);
 } finally { db.close(); }
});

test("21: privacidade do ranking (desabilitado por padrão para novas igrejas, desempate por tempo opcional)", async () => {
 const {db, call} = await base();
 try {
  const cfg = await call("adminA", "GET", "/api/avaliacoes/ranking/configuracao");
  assert.equal(cfg.status, 200); assert.equal(cfg.body.habilitado, false); assert.equal(cfg.body.desempate_tempo, false);
  const st = await call("aluno1", "GET", "/api/avaliacoes/ranking");
  assert.ok(st.status === 403 || (st.body.itens ?? []).length === 0, "aluno não vê ranking desabilitado");
  // Configurar lembretes não liga o ranking de uma igreja nova.
  assert.equal((await call("adminA", "PUT", NT + "configuracao", {lembrete_30min: false})).status, 200);
  assert.equal(db.prepare("SELECT ranking_habilitado FROM avaliacao_configuracoes WHERE igreja_id=?").get(IG_A).ranking_habilitado, 0);
 } finally { db.close(); }
});

test("23: grandes volumes processados em lotes, sem duplicidade e dentro do tempo de cada execução", async () => {
 const {db, env, call} = await base({AUTOMACOES_LOTE_FILA: "40"});
 try {
  const insert = db.prepare("INSERT INTO pessoas(id,igreja_id,classe_id,nome,email,perfil,status) VALUES (?,?,?,?,?,'ALUNO','ATIVO')");
  for (let i = 0; i < 300; i++) insert.run(uuid(900000 + i), IG_A, C1, "Aluno " + i, "v" + i + "@t");
  const a = await published(call, "prof1", {modo_liberacao: "AGENDADA", libera_em: later(5)});
  db.prepare("UPDATE avaliacoes SET libera_em=? WHERE id=?").run(ago(0.05), a.id);
  const runs = [];
  for (let i = 0; i < 12; i++) {
   const r = await run(env);
   runs.push(r);
   if (!queue(db, "status='PENDENTE'").length) break;
  }
  const items = queue(db, "tipo='AV_NOVA' AND entidade_id=?", a.id);
  assert.equal(items.length, 301, "300 alunos novos + o aluno da fixture");
  assert.ok(items.every(i => i.status === "ENVIADA"));
  assert.equal(db.prepare("SELECT count(*) n FROM notificacoes WHERE tipo='AV_NOVA'").get().n, 301);
  assert.equal(db.prepare("SELECT count(DISTINCT pessoa_id) n FROM notificacoes WHERE tipo='AV_NOVA'").get().n, 301);
  assert.equal(runs.length, Math.ceil(301 / 40), "lotes de 40 por execução");
  assert.ok(runs.every(r => r.resumo.fila.processadas <= 40));
  console.log("volume: " + runs.length + " execuções, duração máxima " + Math.max(...runs.map(r => r.duracao_ms)) + " ms (D1 simulado)");
  assert.ok(runs.every(r => r.duracao_ms < 20000));
 } finally { db.close(); }
});
