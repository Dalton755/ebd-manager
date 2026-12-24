import test from "node:test";
import assert from "node:assert/strict";
import {makeOrder,studentQuestions,normalizeAnswer,syncAttempts} from "../worker/assessment-attempts.mjs";
import {setup,questions} from "./helpers/assessment-attempt-fixture.mjs";
test("snapshot sem gabarito, cinco tipos e embaralhamento preservam IDs",()=>{
 const o=makeOrder(questions,{embaralhar_questoes:1,embaralhar_alternativas:1});
 const visible=studentQuestions(questions,o);
 assert.equal(new Set(visible.map(q=>q.id)).size,5);
 assert.doesNotMatch(JSON.stringify(visible),/segredo|correta|resposta_esperada/);
 assert.equal(visible.find(q=>q.id==="q5").lacunas,2);
 assert.deepEqual(normalizeAnswer(questions[1],["b","a"]),["a","b"]);
 assert.throws(()=>normalizeAnswer(questions[0],"inexistente"));
 assert.throws(()=>normalizeAnswer(questions[4],["uma"]));
});
test("tentativa concorrente, retomada, salvamento, entrega, limite e escopo",async()=>{
 const {db,call}=setup();
 try{
  assert.equal((await call("tentativa","GET",undefined,{id:"s2",igreja_id:"ig",perfil:"ALUNO"})).status,404);
  assert.equal((await call("tentativa","GET",undefined,{id:"prof",igreja_id:"ig",perfil:"PROFESSOR"})).status,403);
  const start=()=>call("iniciar","POST",{confirmacao:true,anterior_id:null});
  const [a,b]=await Promise.all([start(),start()]);
  assert.equal(a.data.tentativa.id,b.data.tentativa.id);
  const tid=a.data.tentativa.id;
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_tentativas").get().n,1);
  assert.equal((await call("finalizar","POST",{tentativa_id:tid,confirmacao:true})).status,409);
  const save=(q,resposta,seq)=>call("respostas","PUT",{tentativa_id:tid,questao_id:q,resposta,sequencia_cliente:seq,marcada_revisao:false});
  for(const [q,v] of [["q1","a"],["q2",["b","a"]],["q3","b"],["q4","texto"],["q5",["um","dois"]]])assert.equal((await save(q,v,2)).status,200);
  assert.equal((await save("q1","b",1)).status,409);
  assert.equal((await save("q1","a",2)).status,200);
  assert.deepEqual((await call("tentativa")).data.tentativa.questoes,a.data.tentativa.questoes);
  assert.equal((await call("tentativa")).data.tentativa.respostas.length,5);
  const finish=await call("finalizar","POST",{tentativa_id:tid,confirmacao:true});
  assert.equal(finish.data.tentativa.status,"ENVIADA");
  assert.equal(finish.data.tentativa.questoes,undefined);
  assert.equal((await save("q1","b",3)).status,409);
  assert.equal((await start()).status,409);
  const next=await call("iniciar","POST",{confirmacao:true,anterior_id:tid});
  assert.equal(next.data.tentativa.numero,2);
  assert.equal((await call("tentativa")).data.pode_iniciar,false);
  assert.equal(db.prepare("SELECT count(*) n FROM avaliacao_tentativas WHERE pontuacao_obtida IS NOT NULL").get().n,0);
 }finally{db.close();}
});
test("prazo do servidor, encerramento e cancelamento",async()=>{
 const {db,DB,call}=setup();
 try{
  const a=await call("iniciar","POST",{confirmacao:true,anterior_id:null}), tid=a.data.tentativa.id;
  db.prepare("UPDATE avaliacao_tentativas SET iniciada_em='2000-01-01',prazo_em='2000-01-02' WHERE id=?").run(tid);
  await syncAttempts({DB},"ig");
  assert.equal((await call("tentativa")).data.tentativa.status,"EXPIRADA");
  const b=await call("iniciar","POST",{confirmacao:true,anterior_id:tid});
  db.exec("UPDATE avaliacoes SET status='ENCERRADA',encerramento_modo='MANUAL'");
  assert.equal((await call("tentativa")).data.tentativa.status,"EM_ANDAMENTO");
  db.exec("UPDATE avaliacoes SET cancelada_em='2000-01-01'");
  await syncAttempts({DB},"ig");
  assert.equal(db.prepare("SELECT status FROM avaliacao_tentativas WHERE id=?").get(b.data.tentativa.id).status,"ANULADA");
  assert.equal((await call("tentativa")).status,404);
 }finally{db.close();}
});
test("sem voltar nem revisar: servidor não permite salto ou resposta anterior",async()=>{
 const {db,call}=setup({permite_voltar:0,permite_revisar:0});
 try{
  const a=await call("iniciar","POST",{confirmacao:true}), tid=a.data.tentativa.id;
  assert.equal(a.data.tentativa.questoes.length,1);
  const navigate=indice=>call("navegar","POST",{tentativa_id:tid,indice});
  assert.equal((await navigate(2)).status,409);
  assert.equal((await navigate(1)).status,409);
  const save=(q,marcada_revisao)=>call("respostas","PUT",{tentativa_id:tid,questao_id:q,resposta:"a",sequencia_cliente:1,marcada_revisao});
  assert.equal((await save("q1",true)).status,400);
  assert.equal((await save("q1",false)).status,200);
  assert.equal((await navigate(1)).data.tentativa.cursor,1);
  assert.equal((await navigate(0)).status,409);
  assert.equal((await save("q1",false)).status,409);
 }finally{db.close();}
});
test("agendamento e prazo global impedem início; entrega expirada não aceita edição",async()=>{
 const {db,call}=setup();
 try{
  db.exec("UPDATE avaliacoes SET status='AGENDADA',libera_em='2099-01-01T00:00:00.000Z'");
  assert.equal((await call("iniciar","POST",{confirmacao:true})).status,409);
  db.exec("UPDATE avaliacoes SET status='LIBERADA',libera_em=NULL,encerra_em='2000-01-01T00:00:00.000Z'");
  assert.equal((await call("iniciar","POST",{confirmacao:true})).status,409);
  db.exec("UPDATE avaliacoes SET encerra_em=NULL");
  const end=new Date(Date.now()+120000).toISOString();
  db.prepare("UPDATE avaliacoes SET encerra_em=?").run(end);
  const started=await call("iniciar","POST",{confirmacao:true});
  assert.equal(started.data.tentativa.prazo_em,end);
  const tid=started.data.tentativa.id;
  db.prepare("UPDATE avaliacao_tentativas SET iniciada_em='2000-01-01',prazo_em='2000-01-02' WHERE id=?").run(tid);
  assert.equal((await call("respostas","PUT",{tentativa_id:tid,questao_id:"q1",resposta:"a",sequencia_cliente:1,marcada_revisao:false})).status,409);
 }finally{db.close();}
});
test("exclusão individual e isolamento de igreja",async()=>{
 const {db,call}=setup();
 try{
  db.exec("INSERT INTO avaliacao_participantes(avaliacao_id,igreja_id,pessoa_id,tipo,created_at) VALUES ('av','ig','s','EXCLUIDO','x')");
  assert.equal((await call("iniciar","POST",{confirmacao:true})).status,404);
  assert.equal((await call("tentativa","GET",undefined,{id:"s",igreja_id:"other",perfil:"ALUNO"})).status,404);
 }finally{db.close();}
});
