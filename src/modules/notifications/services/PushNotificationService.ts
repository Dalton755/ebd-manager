async function call<T>(action:string,endpoint?:string,keys?:{p256dh:string;auth:string}):Promise<T>{
 const r=await fetch("/api/push/"+action,{method:endpoint?"POST":"GET",credentials:"same-origin",cache:"no-store",...(endpoint?{headers:{"Content-Type":"application/json"},body:JSON.stringify({endpoint,...keys})}:{})});
 const data=await r.json();if(!r.ok)throw new Error(data.error||"Não foi possível configurar avisos.");return data as T;
}
function supported(){return "Notification" in window&&"serviceWorker" in navigator&&"PushManager" in window;}
async function registration(){
 let reg=await navigator.serviceWorker.getRegistration("/");
 // O registro feito no evento load pode ainda não estar pronto quando o
 // usuário habilita os avisos. Registre-o sob demanda, se necessário.
 if(!reg)reg=await navigator.serviceWorker.register("/sw.js",{scope:"/"});
 if(reg.active)return reg;
 const ready=await Promise.race([
  navigator.serviceWorker.ready,
  new Promise<never>((_,reject)=>setTimeout(()=>reject(new Error("O serviço de notificações não iniciou. Feche e abra o aplicativo.")),12000))
 ]);
 if(!ready.active)throw new Error("O serviço de notificações não está ativo neste navegador.");
 return ready;
}
function keyBytes(s:string):ArrayBuffer{const bytes=Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));return bytes.buffer as ArrayBuffer;}
const flag="ebd_push_enabled";
async function sync(sub:PushSubscription){const keys=sub.toJSON().keys;if(!keys?.p256dh||!keys?.auth)throw new Error("Inscrição Push sem chaves.");await call("subscribe",sub.endpoint,{p256dh:keys.p256dh,auth:keys.auth});}
export const PushNotificationService={
 supported,
 async registrarDispositivo(_pessoaId:string):Promise<boolean>{
  if(!supported())throw new Error("Este navegador não oferece suporte a avisos Push.");
  // Antes de pedir permissão no Android, verificar se o Worker possui
  // a chave VAPID necessária para concluir a inscrição.
  const config=await call<{configured:boolean;publicKey:string|null}>("config");
  if(!config.configured||!config.publicKey)
   throw new Error("Avisos indisponíveis no servidor: configure PUSH_VAPID_JWK no Worker de produção.");
  const permission=await Notification.requestPermission();
  if(permission!=="granted")throw new Error("Permissão de notificações não concedida.");
  let reg:ServiceWorkerRegistration;
  try{reg=await registration();}
  catch(e){throw new Error(e instanceof Error?e.message:"Falha ao iniciar o serviço de notificações.");}
  const key=keyBytes(config.publicKey);
  let sub=await reg.pushManager.getSubscription();
  if(sub){
   const old=sub.options.applicationServerKey;
   if(!old||String(new Uint8Array(old))!==String(new Uint8Array(key))){
    await sub.unsubscribe();sub=null;
   }
  }
  if(!sub){
   try{sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});}
   catch(e){
    const reason=e instanceof Error?e.name:"";
    if(reason==="NotAllowedError")throw new Error("Permita as notificações nas configurações do navegador.");
    throw new Error("Falha ao registrar o navegador para Push ("+(reason||"desconhecida")+").");
   }
  }
  try{await sync(sub);}
  catch(e){throw new Error("Permissão concedida, mas o servidor não registrou este celular: "+(e instanceof Error?e.message:"falha desconhecida"));}
  localStorage.setItem(flag,_pessoaId);
  return true;
 },
 async ativo(pessoaId:string){
  if(!supported()||localStorage.getItem(flag)!==pessoaId||Notification.permission!=="granted")return false;
  // A migração do banco D1 pode ter removido o cadastro no servidor,
  // mesmo que a inscrição do navegador e o indicador local continuem ativos.
  // Ao abrir o sino, restauramos o vínculo de forma silenciosa e segura.
  const reg=await registration();
  const sub=await reg.pushManager.getSubscription();
  if(!sub)return false;
  const config=await call<{configured:boolean;publicKey:string|null}>("config");
  if(!config.configured||!config.publicKey)return false;
  const oldKey=sub.options.applicationServerKey;
  if(!oldKey||String(new Uint8Array(oldKey))!==String(new Uint8Array(keyBytes(config.publicKey))))return false;
  await sync(sub);
  return true;
 },
 async desativar(){localStorage.removeItem(flag);if(!supported())return;const reg=await navigator.serviceWorker.getRegistration("/");const sub=await reg?.pushManager.getSubscription();if(sub){try{await call("remove",sub.endpoint);}finally{await sub.unsubscribe();}}},
 async teste(){const sub=await (await registration()).pushManager.getSubscription();if(!sub)throw new Error("Ative os avisos primeiro.");await sync(sub);await call("test",sub.endpoint);},
};
