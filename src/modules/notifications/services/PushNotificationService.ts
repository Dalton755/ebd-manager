async function call<T>(action:string,endpoint?:string,keys?:{p256dh:string;auth:string}):Promise<T>{
 const r=await fetch("/api/push/"+action,{method:endpoint?"POST":"GET",credentials:"same-origin",cache:"no-store",...(endpoint?{headers:{"Content-Type":"application/json"},body:JSON.stringify({endpoint,...keys})}:{})});
 const data=await r.json();if(!r.ok)throw new Error(data.error||"Não foi possível configurar avisos.");return data as T;
}
function supported(){return "Notification" in window&&"serviceWorker" in navigator&&"PushManager" in window;}
async function registration(){const reg=await navigator.serviceWorker.getRegistration("/");if(!reg?.active)throw new Error("Atualize o aplicativo e tente novamente.");return reg;}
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
  const reg=await registration(),key=keyBytes(config.publicKey);
  let sub=await reg.pushManager.getSubscription();
  if(sub){const old=sub.options.applicationServerKey;if(!old||String(new Uint8Array(old))!==String(new Uint8Array(key))){await sub.unsubscribe();sub=null;}}
  sub??=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
  await sync(sub);localStorage.setItem(flag,_pessoaId);return true;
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
