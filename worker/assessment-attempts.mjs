// Mission 05: student attempts. Only the immutable published version supplies questions.
import {questionStudentView, countBlanks} from "./assessment-questions-core.mjs";
const clock = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";
const reply = (data, status=200) => Response.json(data, {status, headers: {"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
const fail = (error,status=409) => reply({error},status);
const flag = v => v === true || v === 1;
const shuffle = a => {
 const out = [...a];
 for (let i=out.length-1;i>0;i--) {
  const max=i+1, limit=2**32-(2**32%max);
  let r; do {r=crypto.getRandomValues(new Uint32Array(1))[0];} while(r>=limit);
  const j=r%max; [out[i],out[j]]=[out[j],out[i]];
 }
 return out;
};
export function makeOrder(questions,cfg) {
 const qs=flag(cfg.embaralhar_questoes)?shuffle(questions):questions;
 return {cursor:0,items:qs.map(q=>({id:q.id,alternativas:(flag(cfg.embaralhar_alternativas)&&q.tipo!=="VERDADEIRO_FALSO"?shuffle(q.alternativas):q.alternativas).map(a=>a.id)}))};
}
export function normalizeAnswer(q,value) {
 if(value===null) return null;
 if(q.tipo==="DISCURSIVA") {
  if(typeof value!=="string"||value.length>10000) throw Error("Resposta discursiva inválida.");
  return value.trim() ? value : null;
 }
 if(q.tipo==="LACUNAS") {
  if(!Array.isArray(value)||value.length!==countBlanks(q.enunciado)||value.some(v=>typeof v!=="string"||v.length>200)) throw Error("Lacunas inválidas.");
  return value.some(v=>v.trim())?value:null;
 }
 const allowed=new Set(q.alternativas.map(a=>a.id));
 if(q.tipo==="MULTIPLA_VARIAS") {
  if(!Array.isArray(value)||value.length>allowed.size||new Set(value).size!==value.length||value.some(v=>!allowed.has(v))) throw Error("Alternativas inválidas.");
  return value.length?[...value].sort():null;
 }
 if(!allowed.has(value)) throw Error("Alternativa inválida.");
 return value;
}
export function complete(q,value) {
 if(value===null||value===undefined) return false;
 if(q.tipo==="LACUNAS") return Array.isArray(value)&&value.length===countBlanks(q.enunciado)&&value.every(v=>typeof v==="string"&&v.trim());
 return true;
}
export function studentQuestions(questions,order) {
 const map=new Map(questions.map(q=>[q.id,q]));
 return order.items.map(o=>{
  const q=map.get(o.id), clean=questionStudentView(q);
  const alts=new Map(clean.alternativas.map(a=>[a.id,a]));
  return {...clean,alternativas:o.alternativas.map(id=>alts.get(id))};
 });
}
// The same eligibility conditions as the lifecycle, rechecked inside mutations.
const eligible = "a.cancelada_em IS NULL AND EXISTS (SELECT 1 FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.id=? AND p.igreja_id=a.igreja_id AND p.perfil='ALUNO' AND p.ativo=1 AND p.status='ATIVO' AND i.ativa=1 AND EXISTS (SELECT 1 FROM avaliacao_classes ac WHERE ac.avaliacao_id=a.id AND ac.igreja_id=a.igreja_id AND ac.classe_id=p.classe_id) AND (a.publico_modo<>'ALUNOS' OR EXISTS (SELECT 1 FROM avaliacao_participantes ap WHERE ap.avaliacao_id=a.id AND ap.igreja_id=a.igreja_id AND ap.pessoa_id=p.id AND ap.tipo='INCLUIDO')) AND NOT EXISTS (SELECT 1 FROM avaliacao_participantes ap WHERE ap.avaliacao_id=a.id AND ap.igreja_id=a.igreja_id AND ap.pessoa_id=p.id AND ap.tipo='EXCLUIDO'))";
export async function syncAttempts(env,church) {
 const r = await env.DB.prepare("UPDATE avaliacao_tentativas SET status=CASE WHEN EXISTS(SELECT 1 FROM avaliacoes a WHERE a.id=avaliacao_id AND a.igreja_id=avaliacao_tentativas.igreja_id AND a.cancelada_em IS NOT NULL) THEN 'ANULADA' ELSE 'EXPIRADA' END, finalizada_em="+clock+", finalizacao='AUTOMATICA', updated_at="+clock+", versao=versao+1 WHERE igreja_id=? AND status='EM_ANDAMENTO' AND ((prazo_em IS NOT NULL AND prazo_em<="+clock+") OR EXISTS(SELECT 1 FROM avaliacoes a WHERE a.id=avaliacao_id AND a.igreja_id=avaliacao_tentativas.igreja_id AND a.cancelada_em IS NOT NULL))").bind(church).run();
 return r?.meta?.changes ?? 0;
}
const activeGuard = "status='EM_ANDAMENTO' AND (prazo_em IS NULL OR prazo_em>"+clock+") AND EXISTS(SELECT 1 FROM avaliacoes a WHERE a.id=avaliacao_tentativas.avaliacao_id AND a.igreja_id=avaliacao_tentativas.igreja_id AND "+eligible+")";
export async function attemptRoutes(env,actor,id,action,method,req) {
 if(actor.perfil!=="ALUNO") return fail("Operação exclusiva do aluno.",403);
 const db=env.DB, church=actor.igreja_id, person=actor.id;
 await syncAttempts(env,church);
 const assessment=await db.prepare("SELECT a.* FROM avaliacoes a WHERE a.id=? AND a.igreja_id=? AND a.status IN ('AGENDADA','LIBERADA','ENCERRADA','ARQUIVADA') AND "+eligible).bind(id,church,person).first();
 if(!assessment) return fail("Avaliação não encontrada.",404);
 const latest=()=>db.prepare("SELECT * FROM avaliacao_tentativas WHERE igreja_id=? AND avaliacao_id=? AND pessoa_id=? ORDER BY numero DESC LIMIT 1").bind(church,id,person).first();
 const snapshot=vid=>db.prepare("SELECT * FROM avaliacao_versoes WHERE igreja_id=? AND avaliacao_id=? AND id=?").bind(church,id,vid).first();
 const readResponses=tid=>db.prepare("SELECT questao_id,resposta_json,marcada_revisao,sequencia_cliente FROM avaliacao_respostas WHERE igreja_id=? AND tentativa_id=?").bind(church,tid).all();
 const count=async()=>Number((await db.prepare("SELECT count(*) n FROM avaliacao_tentativas WHERE igreja_id=? AND avaliacao_id=? AND pessoa_id=? AND status<>'ANULADA'").bind(church,id,person).first()).n);
 const view=async(t)=>{
  const now=new Date().toISOString(), used=await count();
  const result={agora:now,pode_iniciar:assessment.status==="LIBERADA"&&(!assessment.encerra_em||assessment.encerra_em>now)&&used<assessment.tentativas_max&&t?.status!=="EM_ANDAMENTO",tentativas_usadas:used,tentativa:null};
  if(!t)return result;
  result.tentativa={id:t.id,numero:t.numero,status:t.status,iniciada_em:t.iniciada_em,prazo_em:t.prazo_em,finalizada_em:t.finalizada_em};
  if(t.status!=="EM_ANDAMENTO")return result;
  const snap=await snapshot(t.versao_publicada_id);
  if(!snap)throw Error("Versão publicada ausente");
  const cfg=JSON.parse(snap.configuracao_json), qs=JSON.parse(snap.questoes_json), order=JSON.parse(t.ordem_questoes_json);
  const questions=studentQuestions(qs,order);
  result.tentativa.configuracao=Object.fromEntries(["permite_biblia","permite_voltar","permite_revisar","exigir_todas"].map(k=>[k,flag(cfg[k])]));
  result.tentativa.cursor=order.cursor;
  result.tentativa.total=questions.length;
  result.tentativa.questoes=flag(cfg.permite_voltar)?questions:[questions[order.cursor]];
  result.tentativa.respostas=(await readResponses(t.id)).results.map(r=>({questao_id:r.questao_id,resposta:JSON.parse(r.resposta_json),marcada_revisao:!!r.marcada_revisao,sequencia_cliente:r.sequencia_cliente}));
  return result;
 };
 let t=await latest();
 if(action==="tentativa"&&method==="GET")return reply(await view(t));
 let body; try{body=await req.json();}catch{return fail("Dados inválidos.",400);}
 if(!body||typeof body!=="object"||Array.isArray(body))return fail("Dados inválidos.",400);
 if(action==="iniciar"&&method==="POST"){
  if(body.confirmacao!==true)return fail("Confirme o início.",400);
  if(t?.status==="EM_ANDAMENTO")return reply(await view(t));
  if((body.anterior_id??null)!==(t?.id??null))return fail("Atualize a avaliação antes de iniciar.");
  const snap=await snapshot(assessment.versao_publicada_id??"");
  if(!snap||assessment.status!=="LIBERADA")return fail("Avaliação indisponível.");
  const cfg=JSON.parse(snap.configuracao_json), qs=JSON.parse(snap.questoes_json);
  const order=makeOrder(qs,cfg), tid=crypto.randomUUID(), now=new Date().toISOString();
  const duration=cfg.duracao_minutos?new Date(Date.parse(now)+cfg.duracao_minutos*60000).toISOString():null;
  const end=assessment.encerra_em;
  const deadline=duration&&end?(duration<end?duration:end):duration||end||null;
  if(deadline&&deadline<=now)return fail("Prazo encerrado.");
  const inserted=await db.prepare("INSERT OR IGNORE INTO avaliacao_tentativas(id,igreja_id,avaliacao_id,pessoa_id,numero,status,iniciada_em,prazo_em,ordem_questoes_json,versao_publicada_id,created_at,updated_at,classe_id,classe_origem) SELECT ?,a.igreja_id,a.id,?,COALESCE((SELECT max(numero) FROM avaliacao_tentativas WHERE avaliacao_id=a.id AND pessoa_id=?),0)+1,'EM_ANDAMENTO',?,?,?,?,?,?,(SELECT pc.classe_id FROM pessoas pc WHERE pc.id=?2 AND pc.igreja_id=a.igreja_id),'REGISTRADA' FROM avaliacoes a WHERE a.id=? AND a.igreja_id=? AND a.status='LIBERADA' AND a.versao=? AND a.versao_publicada_id=? AND (a.encerra_em IS NULL OR a.encerra_em>"+clock+") AND "+eligible+" AND (SELECT count(*) FROM avaliacao_tentativas WHERE avaliacao_id=a.id AND pessoa_id=? AND status<>'ANULADA')<a.tentativas_max AND COALESCE((SELECT id FROM avaliacao_tentativas WHERE avaliacao_id=a.id AND pessoa_id=? ORDER BY numero DESC LIMIT 1),'')=?").bind(tid,person,person,now,deadline,JSON.stringify(order),snap.id,now,now,id,church,assessment.versao,snap.id,person,person,person,t?.id??"").run();
  t=await latest();
  if(!t||t.status!=="EM_ANDAMENTO")return fail("Não há tentativa disponível.");
  return reply(await view(t),inserted.meta.changes?201:200);
 }
 if(!t||body.tentativa_id!==t.id)return fail("Tentativa não encontrada.",404);
 if(action==="finalizar"&&method==="POST"&&t.status!=="EM_ANDAMENTO")return reply(await view(t));
 if(t.status!=="EM_ANDAMENTO")return fail("Tentativa encerrada.");
 const snap=await snapshot(t.versao_publicada_id), cfg=JSON.parse(snap.configuracao_json), qs=JSON.parse(snap.questoes_json), order=JSON.parse(t.ordem_questoes_json);
 if(action==="respostas"&&method==="PUT"){
  const q=qs.find(q=>q.id===body.questao_id), seq=body.sequencia_cliente;
  if(!q||!Number.isSafeInteger(seq)||seq<1||typeof body.marcada_revisao!=="boolean")return fail("Resposta inválida.",400);
  if(!flag(cfg.permite_voltar)&&order.items[order.cursor].id!==q.id)return fail("Não é permitido voltar.");
  if(body.marcada_revisao&&!flag(cfg.permite_revisar))return fail("Revisão desabilitada.",400);
  let value; try{value=normalizeAnswer(q,body.resposta);}catch(e){return fail(e.message,400);}
  const json=JSON.stringify(value);
  const r=await db.prepare("INSERT INTO avaliacao_respostas(id,igreja_id,tentativa_id,questao_id,resposta_json,marcada_revisao,sequencia_cliente,salva_em) SELECT ?,igreja_id,id,?,?,?,?,"+clock+" FROM avaliacao_tentativas WHERE id=? AND igreja_id=? AND pessoa_id=? AND "+activeGuard+" AND "+(flag(cfg.permite_voltar)?"1=1":"json_extract(ordem_questoes_json,'$.cursor')="+order.cursor)+" ON CONFLICT(tentativa_id,questao_id) DO UPDATE SET resposta_json=excluded.resposta_json,marcada_revisao=excluded.marcada_revisao,sequencia_cliente=excluded.sequencia_cliente,salva_em=excluded.salva_em WHERE excluded.sequencia_cliente>avaliacao_respostas.sequencia_cliente").bind(crypto.randomUUID(),q.id,json,+body.marcada_revisao,seq,t.id,church,person,person).run();
  const saved=await db.prepare("SELECT resposta_json,marcada_revisao,sequencia_cliente FROM avaliacao_respostas WHERE tentativa_id=? AND questao_id=? AND igreja_id=?").bind(t.id,q.id,church).first();
  if(!r.meta.changes&&!(saved?.sequencia_cliente===seq&&saved.resposta_json===json&&saved.marcada_revisao===+body.marcada_revisao))return fail("Resposta desatualizada ou prazo encerrado. Recarregue.");
  return reply({ok:true,sequencia_cliente:seq});
 }
 if(action==="navegar"&&method==="POST"){
  const n=body.indice;
  if(!Number.isInteger(n)||n<0||n>=order.items.length)return fail("Questão inválida.",400);
  if(!flag(cfg.permite_voltar)&&(n<order.cursor||n>order.cursor+1))return fail("Navegação não permitida.");
  if(!flag(cfg.permite_voltar)&&n>order.cursor){
   const q=qs.find(q=>q.id===order.items[order.cursor].id), rows=(await readResponses(t.id)).results;
   if((flag(cfg.exigir_todas)||flag(q.obrigatoria))&&!complete(q,JSON.parse(rows.find(r=>r.questao_id===q.id)?.resposta_json??"null")))return fail("Responda à questão obrigatória antes de avançar.");
  }
  const r=await db.prepare("UPDATE avaliacao_tentativas SET ordem_questoes_json=json_set(ordem_questoes_json,'$.cursor',?),updated_at="+clock+",versao=versao+1 WHERE id=? AND igreja_id=? AND pessoa_id=? AND "+activeGuard+" AND json_extract(ordem_questoes_json,'$.cursor')=?").bind(n,t.id,church,person,person,order.cursor).run();
  if(!r.meta.changes)return fail("Navegação desatualizada.");
  return reply(await view(await latest()));
 }
 if(action==="finalizar"&&method==="POST"){
  if(body.confirmacao!==true)return fail("Confirme o envio.",400);
  // Compare the exact saved sequences in the UPDATE, preventing concurrent edits between validation and submission.
  const rows=(await readResponses(t.id)).results, map=new Map(rows.map(r=>[r.questao_id,r]));
  if(qs.some(q=>(flag(cfg.exigir_todas)||flag(q.obrigatoria))&&!complete(q,JSON.parse(map.get(q.id)?.resposta_json??"null"))))return fail("Responda todas as questões obrigatórias.");
  const versions=JSON.stringify(rows.map(r=>[r.questao_id,r.sequencia_cliente]));
  const r=await db.prepare("UPDATE avaliacao_tentativas SET status='ENVIADA',finalizada_em="+clock+",finalizacao='ALUNO',updated_at="+clock+",versao=versao+1 WHERE id=? AND igreja_id=? AND pessoa_id=? AND "+activeGuard+" AND (SELECT count(*) FROM avaliacao_respostas WHERE tentativa_id=avaliacao_tentativas.id)=json_array_length(?) AND NOT EXISTS(SELECT 1 FROM avaliacao_respostas ar WHERE ar.tentativa_id=avaliacao_tentativas.id AND NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE json_extract(j.value,'$[0]')=ar.questao_id AND json_extract(j.value,'$[1]')=ar.sequencia_cliente))").bind(t.id,church,person,person,versions,versions).run();
  if(!r.meta.changes){await syncAttempts(env,church);const current=await latest();if(current.status!=="EM_ANDAMENTO")return reply(await view(current));return fail("Respostas alteradas. Confira antes de enviar.");}
  return reply(await view(await latest()));
 }
 return fail("Operação indisponível.",404);
}
