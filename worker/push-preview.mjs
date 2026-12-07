import {encryptPush,validateSubscription} from "./push-encryption.mjs";
import {getSession} from "./auth-preview.mjs";
import {ensureNotificationSchema} from "./notification-migrations.mjs";
const json=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
const hosts=new Set(["fcm.googleapis.com","updates.push.services.mozilla.com","web.push.apple.com"]);
const encode=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
const decode=s=>Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")+"=".repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
const text=s=>encode(new TextEncoder().encode(s));
export function allowedEndpoint(value){
 if(typeof value!=="string"||value.length>2048)return false;
 try{const u=new URL(value);return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&!u.hash&&hosts.has(u.hostname)&&u.pathname.length>1;}catch{return false;}
}
async function keys(env){
 if(!env.PUSH_VAPID_JWK)return null;
 const jwk=JSON.parse(env.PUSH_VAPID_JWK);
 if(jwk.kty!=="EC"||jwk.crv!=="P-256"||![jwk.x,jwk.y,jwk.d].every(s=>typeof s==="string"&&/^[A-Za-z0-9_-]{43}$/.test(s)))throw Error("invalid VAPID key");
 const key=await crypto.subtle.importKey("jwk",jwk,{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
 const raw=new Uint8Array(65);raw[0]=4;raw.set(decode(jwk.x),1);raw.set(decode(jwk.y),33);
 return {key,publicKey:encode(raw)};
}
async function send(env,k,endpoint,device,payload){
 if(!allowedEndpoint(endpoint))return 410;
 const aud=new URL(endpoint).origin;
 const unsigned=text(JSON.stringify({typ:"JWT",alg:"ES256"}))+"."+text(JSON.stringify({aud,exp:Math.floor(Date.now()/1000)+3600,sub:"https://nethanel.com.br"}));
 const sig=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},k.key,new TextEncoder().encode(unsigned));
 const body=device?.p256dh&&device?.auth?await encryptPush(device.p256dh,device.auth,payload):undefined;
 const r=await fetch(endpoint,{method:"POST",body,headers:{...(body?{"Content-Encoding":"aes128gcm","Content-Type":"application/octet-stream"}:{}),Authorization:"vapid t="+unsigned+"."+encode(sig)+", k="+k.publicKey,TTL:"3600",Urgency:"normal",Topic:"ebd-manager"},redirect:"manual",signal:AbortSignal.timeout(8000)});
 return r.status;
}
export async function pushApi(req,env){
 try{
  const user=await getSession(req,env);if(!user)return json({error:"Sessão inválida."},401);
  const actor=await env.DB.prepare("SELECT p.id,p.igreja_id FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.ativo=1 AND p.status='ATIVO' AND i.ativa=1").bind(user.id).first();
  if(!actor)return json({error:"Acesso não permitido."},403);
  // Autoriza primeiro; só então prepara o esquema faltante no D1.
  await ensureNotificationSchema(env);
  const u=new URL(req.url),action=u.pathname.split("/")[3];
  if(action==="preferences"){
   const categories=["AULAS","LEMBRETES","HORARIOS","CHECKIN","COMUNICADOS","PROFESSORES"];
   if(req.method==="GET"){const {results}=await env.DB.prepare("SELECT tipo,ativo FROM notificacoes_preferencias WHERE igreja_id=? AND pessoa_id=?").bind(actor.igreja_id,actor.id).all();return json({items:categories.map(tipo=>({tipo,ativo:results.find(r=>r.tipo===tipo)?.ativo??1}))});}
   if(req.method!=="POST"||req.headers.get("Origin")!==u.origin)return json({error:"Operação inválida."},403);
   const b=await req.json().catch(()=>null);if(!categories.includes(b?.tipo)||![0,1].includes(b?.ativo))return json({error:"Preferência inválida."},400);
   await env.DB.prepare("INSERT INTO notificacoes_preferencias(igreja_id,pessoa_id,tipo,ativo,atualizado_em) VALUES(?,?,?,?,?) ON CONFLICT(igreja_id,pessoa_id,tipo) DO UPDATE SET ativo=excluded.ativo,atualizado_em=excluded.atualizado_em").bind(actor.igreja_id,actor.id,b.tipo,b.ativo,new Date().toISOString()).run();return json({ok:true});
  }
  if(req.method==="GET"&&action==="config"){const k=await keys(env);return json({configured:!!k,publicKey:k?.publicKey??null});}
  if(req.method!=="POST"||req.headers.get("Origin")!==u.origin)return json({error:"Operação inválida."},403);
  const b=await req.json().catch(()=>null);
  if(!allowedEndpoint(b?.endpoint))return json({error:"Serviço de notificações não suportado."},400);
  const ep=b.endpoint,scope=[actor.igreja_id,actor.id],now=new Date().toISOString();
  if(action==="remove"){
   await env.DB.prepare("DELETE FROM push_dispositivos WHERE endpoint=? AND igreja_id=? AND pessoa_id=?").bind(ep,...scope).run();
   return json({ok:true});
  }
  const k=await keys(env);if(!k)return json({error:"Push ainda não configurado."},503);
  if(action==="subscribe"){
   if(!await validateSubscription(b.p256dh,b.auth))return json({error:"Atualize o aplicativo para registrar as chaves Push."},400);
   await env.DB.prepare("INSERT INTO push_dispositivos(endpoint,igreja_id,pessoa_id,criado_em,ultimo_aviso_em,tentar_apos,p256dh,auth) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET igreja_id=excluded.igreja_id,pessoa_id=excluded.pessoa_id,p256dh=excluded.p256dh,auth=excluded.auth,ultimo_aviso_em=CASE WHEN push_dispositivos.pessoa_id=excluded.pessoa_id AND push_dispositivos.igreja_id=excluded.igreja_id THEN push_dispositivos.ultimo_aviso_em ELSE excluded.ultimo_aviso_em END").bind(ep,...scope,now,now,now,b.p256dh,b.auth).run();
   return json({ok:true});
  }
  if(action==="test"){
   const row=await env.DB.prepare("SELECT endpoint,p256dh,auth FROM push_dispositivos WHERE endpoint=? AND igreja_id=? AND pessoa_id=?").bind(ep,...scope).first();
   if(!row)return json({error:"Ative os avisos neste dispositivo."},404);
   // Rate limit shared with the normal dispatcher; cannot send arbitrary text.
   const next=new Date(Date.now()+30000).toISOString();
   const locked=await env.DB.prepare("UPDATE push_dispositivos SET tentar_apos=? WHERE endpoint=? AND igreja_id=? AND pessoa_id=? AND tentar_apos<=? RETURNING endpoint").bind(next,ep,...scope,now).first();
   if(!locked)return json({error:"Aguarde 30 segundos entre tentativas."},429);
   const status=await send(env,k,ep,row,{title:"Teste de notificações",body:"Os avisos personalizados estão ativos.",url:"/inicio?notificacoes=1"});
   if(status===404||status===410)await env.DB.prepare("DELETE FROM push_dispositivos WHERE endpoint=? AND igreja_id=? AND pessoa_id=?").bind(ep,...scope).run();
   return status>=200&&status<300?json({ok:true,accepted:true}):json({error:"O serviço de notificações recusou o envio.",status},502);
  }
  return json({error:"Operação indisponível."},404);
 }catch(e){
  console.error("push_api",e?.name,e?.message);
  const database=String(e?.message||"").toLowerCase();
  if(database.includes("no such table")||database.includes("no such column")||database.includes("push base"))
   return json({error:"Estrutura de notificações indisponível no banco D1."},503);
  return json({error:"Não foi possível configurar ou enviar o aviso."},503);
 }
}
export async function dispatchPush(env){
 try{
  const k=await keys(env);if(!k)return;
  const now=new Date().toISOString(),cutoff=new Date(Date.now()-86400000).toISOString();
  await env.DB.prepare("INSERT OR IGNORE INTO notificacoes_push_envios(id,igreja_id,pessoa_id,notificacao_id,campanha_id,status,criado_em) SELECT 'pref-'||n.id,n.igreja_id,n.pessoa_id,n.id,cd.campanha_id,'IGNORADO_PREFERENCIA',? FROM notificacoes n LEFT JOIN notificacoes_campanha_destinatarios cd ON cd.notificacao_id=n.id WHERE n.created_at>=? AND n.lida=0 AND EXISTS(SELECT 1 FROM push_dispositivos d WHERE d.igreja_id=n.igreja_id AND d.pessoa_id=n.pessoa_id AND n.created_at>d.ultimo_aviso_em) AND NOT EXISTS(SELECT 1 FROM notificacoes_push_envios e WHERE e.id='pref-'||n.id) AND EXISTS(SELECT 1 FROM notificacoes_preferencias pref WHERE pref.igreja_id=n.igreja_id AND pref.pessoa_id=n.pessoa_id AND pref.ativo=0 AND pref.tipo=CASE WHEN n.tipo IN ('NOVA_AULA','NOVA_AULA_PROFESSOR','NOVA_AULA_SEM_PROFESSOR') THEN 'AULAS' WHEN n.tipo IN ('LEMBRETE_AULA_24H','INICIO_AULA') THEN 'LEMBRETES' WHEN n.tipo IN ('AULA_REAGENDADA','AULA_REAGENDADA_PROFESSOR','AULA_CANCELADA','AULA_CANCELADA_PROFESSOR') THEN 'HORARIOS' WHEN n.tipo IN ('CHECKIN_ABERTO') THEN 'CHECKIN' WHEN n.tipo IN ('CAMPANHA') THEN 'COMUNICADOS' WHEN n.tipo IN ('LEMBRETE_PROFESSOR','CHAMADA_PENDENTE','SEM_PROFESSOR') THEN 'PROFESSORES' ELSE 'OUTROS' END) LIMIT 100").bind(now,cutoff).run();
  const {results}=await env.DB.prepare("SELECT d.endpoint,d.igreja_id,d.pessoa_id,d.p256dh,d.auth,(SELECT MAX(n.created_at) FROM notificacoes n WHERE n.igreja_id=d.igreja_id AND n.pessoa_id=d.pessoa_id AND n.lida=0 AND n.created_at>d.ultimo_aviso_em AND n.created_at>=? AND NOT EXISTS(SELECT 1 FROM notificacoes_preferencias pref WHERE pref.igreja_id=n.igreja_id AND pref.pessoa_id=n.pessoa_id AND pref.ativo=0 AND pref.tipo=CASE WHEN n.tipo IN ('NOVA_AULA','NOVA_AULA_PROFESSOR','NOVA_AULA_SEM_PROFESSOR') THEN 'AULAS' WHEN n.tipo IN ('LEMBRETE_AULA_24H','INICIO_AULA') THEN 'LEMBRETES' WHEN n.tipo IN ('AULA_REAGENDADA','AULA_REAGENDADA_PROFESSOR','AULA_CANCELADA','AULA_CANCELADA_PROFESSOR') THEN 'HORARIOS' WHEN n.tipo IN ('CHECKIN_ABERTO') THEN 'CHECKIN' WHEN n.tipo IN ('CAMPANHA') THEN 'COMUNICADOS' WHEN n.tipo IN ('LEMBRETE_PROFESSOR','CHAMADA_PENDENTE','SEM_PROFESSOR') THEN 'PROFESSORES' ELSE 'OUTROS' END)) AS latest FROM push_dispositivos d JOIN pessoas p ON p.id=d.pessoa_id AND p.igreja_id=d.igreja_id JOIN igrejas i ON i.id=d.igreja_id WHERE p.ativo=1 AND p.status='ATIVO' AND i.ativa=1 AND d.tentar_apos<=? AND EXISTS(SELECT 1 FROM notificacoes n WHERE n.igreja_id=d.igreja_id AND n.pessoa_id=d.pessoa_id AND n.lida=0 AND n.created_at>d.ultimo_aviso_em AND n.created_at>=? AND NOT EXISTS(SELECT 1 FROM notificacoes_preferencias pref WHERE pref.igreja_id=n.igreja_id AND pref.pessoa_id=n.pessoa_id AND pref.ativo=0 AND pref.tipo=CASE WHEN n.tipo IN ('NOVA_AULA','NOVA_AULA_PROFESSOR','NOVA_AULA_SEM_PROFESSOR') THEN 'AULAS' WHEN n.tipo IN ('LEMBRETE_AULA_24H','INICIO_AULA') THEN 'LEMBRETES' WHEN n.tipo IN ('AULA_REAGENDADA','AULA_REAGENDADA_PROFESSOR','AULA_CANCELADA','AULA_CANCELADA_PROFESSOR') THEN 'HORARIOS' WHEN n.tipo IN ('CHECKIN_ABERTO') THEN 'CHECKIN' WHEN n.tipo IN ('CAMPANHA') THEN 'COMUNICADOS' WHEN n.tipo IN ('LEMBRETE_PROFESSOR','CHAMADA_PENDENTE','SEM_PROFESSOR') THEN 'PROFESSORES' ELSE 'OUTROS' END)) ORDER BY d.tentar_apos LIMIT 30").bind(cutoff,now,cutoff).all();
  for(let i=0;i<results.length;i+=5)await Promise.allSettled(results.slice(i,i+5).map(async d=>{
   const scope=[d.endpoint,d.igreja_id,d.pessoa_id],next=new Date(Date.now()+120000).toISOString();
   const lock=await env.DB.prepare("UPDATE push_dispositivos SET tentar_apos=? WHERE endpoint=? AND igreja_id=? AND pessoa_id=? AND tentar_apos<=? RETURNING endpoint").bind(next,...scope,now).first();
   if(!lock)return;
   let status=0,notificationId=null;try{const n=await env.DB.prepare("SELECT id,tipo,titulo,mensagem FROM notificacoes n WHERE igreja_id=? AND pessoa_id=? AND created_at=? AND lida=0 AND NOT EXISTS(SELECT 1 FROM notificacoes_preferencias pref WHERE pref.igreja_id=n.igreja_id AND pref.pessoa_id=n.pessoa_id AND pref.ativo=0 AND pref.tipo=CASE WHEN n.tipo IN ('NOVA_AULA','NOVA_AULA_PROFESSOR','NOVA_AULA_SEM_PROFESSOR') THEN 'AULAS' WHEN n.tipo IN ('LEMBRETE_AULA_24H','INICIO_AULA') THEN 'LEMBRETES' WHEN n.tipo IN ('AULA_REAGENDADA','AULA_REAGENDADA_PROFESSOR','AULA_CANCELADA','AULA_CANCELADA_PROFESSOR') THEN 'HORARIOS' WHEN n.tipo IN ('CHECKIN_ABERTO') THEN 'CHECKIN' WHEN n.tipo IN ('CAMPANHA') THEN 'COMUNICADOS' WHEN n.tipo IN ('LEMBRETE_PROFESSOR','CHAMADA_PENDENTE','SEM_PROFESSOR') THEN 'PROFESSORES' ELSE 'OUTROS' END) ORDER BY id DESC LIMIT 1").bind(d.igreja_id,d.pessoa_id,d.latest).first();
 if(!n)return;notificationId=n.id;
 const messages={LEMBRETE_AULA_24H:["Próxima aula","Sua próxima aula será amanhã.","/minhas-aulas"],INICIO_AULA:["Sua aula começa em breve","Confira a programação.","/minhas-aulas"],CHECKIN_ABERTO:["Check-in disponível","Registre sua presença no aplicativo.","/aluno/checkin"],LEMBRETE_PROFESSOR:["Lembrete de escala","Confira sua próxima aula.","/aulas"],SEM_PROFESSOR:["Aula sem professor","Confira a programação.","/aulas"],CHAMADA_PENDENTE:["Chamada pendente","Confira o registro de presença.","/aulas"],SOLICITACAO_ACESSO:["Nova autorização pendente","Uma pessoa solicitou acesso à EBD.","/administracao/aprovacoes"],NOVA_AULA:["Nova aula cadastrada","Confira a programação da sua classe.","/minhas-aulas"],NOVA_AULA_PROFESSOR:["Nova aula atribuída","Confira sua escala de aulas.","/aulas"],NOVA_AULA_SEM_PROFESSOR:["Nova aula disponível","Confira a programação.","/aulas"],AULA_REAGENDADA:["Programação atualizada","Confira sua próxima aula.","/minhas-aulas"],AULA_REAGENDADA_PROFESSOR:["Programação atualizada","Confira sua escala.","/aulas"],AULA_CANCELADA:["Aula cancelada","Confira a programação.","/minhas-aulas"],AULA_CANCELADA_PROFESSOR:["Aula cancelada","Confira sua escala.","/aulas"]};
 const [title,body,url]=(n?.tipo==="CAMPANHA"||["LEMBRETE_AULA_24H","INICIO_AULA","CHECKIN_ABERTO","LEMBRETE_PROFESSOR","SEM_PROFESSOR","CHAMADA_PENDENTE"].includes(n?.tipo))?[Array.from(n.titulo).slice(0,100).join(""),Array.from(n.mensagem).slice(0,500).join(""),messages[n.tipo]?.[2]||"/inicio?notificacoes=1"]:messages[n?.tipo]??["EBD Manager","Você recebeu uma nova notificação.","/inicio?notificacoes=1"];
 status=await send(env,k,d.endpoint,d,{title,body,url});}catch{}
   if(notificationId){try{const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(d.endpoint)))).map(x=>x.toString(16).padStart(2,"0")).join("");await env.DB.prepare("INSERT INTO notificacoes_push_envios(id,igreja_id,pessoa_id,notificacao_id,campanha_id,dispositivo_hash,status,codigo_http,criado_em) VALUES(?,?,?,?,(SELECT campanha_id FROM notificacoes_campanha_destinatarios WHERE notificacao_id=?),?,?,?,?)").bind(crypto.randomUUID(),d.igreja_id,d.pessoa_id,notificationId,notificationId,hash,status>=200&&status<300?"ACEITO":"FALHA",status||null,new Date().toISOString()).run();}catch(e){console.error("push_metrics",e?.name);}}
   if(status===404||status===410){await env.DB.prepare("DELETE FROM push_dispositivos WHERE endpoint=? AND igreja_id=? AND pessoa_id=?").bind(...scope).run();return;}
   if(status>=200&&status<300){await env.DB.prepare("UPDATE push_dispositivos SET ultimo_aviso_em=?,falhas=0 WHERE endpoint=? AND igreja_id=? AND pessoa_id=?").bind(d.latest,...scope).run();return;}
   await env.DB.prepare("UPDATE push_dispositivos SET falhas=falhas+1,tentar_apos=? WHERE endpoint=? AND igreja_id=? AND pessoa_id=?").bind(new Date(Date.now()+900000).toISOString(),...scope).run();
  }));
 }catch(e){console.error("push_dispatch",e?.name);}
}
