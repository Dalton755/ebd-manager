async function call<T>(action:string,endpoint?:string,keys?:{p256dh:string;auth:string}):Promise<T>{
 const r=await fetch("/api/push/"+action,{method:endpoint?"POST":"GET",credentials:"same-origin",cache:"no-store",...(endpoint?{headers:{"Content-Type":"application/json"},body:JSON.stringify({endpoint,...keys})}:{})});
 const data=await r.json();if(!r.ok)throw new Error(data.error||"Não foi possível configurar avisos.");return data as T;
}
function supported(){return "Notification" in window&&"serviceWorker" in navigator&&"PushManager" in window;}
async function registration(){const reg=await navigator.serviceWorker.getRegistration("/");if(!reg?.active)throw new Error("Atualize o aplicativo e tente novamente.");return reg;}
function keyBytes(s:string):ArrayBuffer{const bytes=Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));return bytes.buffer as ArrayBuffer;}
const flag="ebd_push_enabled";
export class PushDeniedError extends Error{constructor(){super("As notificações estão bloqueadas neste navegador. Para recebê-las, libere a permissão nas configurações do site e tente novamente.");this.name="PushDeniedError";}}
async function sync(sub:PushSubscription){const keys=sub.toJSON().keys;if(!keys?.p256dh||!keys?.auth)throw new Error("Inscrição Push sem chaves.");await call("subscribe",sub.endpoint,{p256dh:keys.p256dh,auth:keys.auth});}
export const PushNotificationService={
 supported,
 permissao():NotificationPermission|"indisponivel"{return supported()?Notification.permission:"indisponivel";},
 async registrarDispositivo(_pessoaId:string):Promise<boolean>{
  if(!supported())throw new Error("Este navegador não oferece suporte a avisos Push.");
  // Missão 08: não pede a permissão de novo quando o usuário já recusou; orienta a liberar nas configurações do navegador.
  if(Notification.permission==="denied")throw new PushDeniedError();
  const permission=Notification.permission==="granted"?"granted":await Notification.requestPermission();if(permission==="denied")throw new PushDeniedError();if(permission!=="granted")throw new Error("Permissão de notificações não concedida.");
  const config=await call<{configured:boolean;publicKey:string|null}>("config");if(!config.publicKey)throw new Error("Avisos ainda não configurados.");
  const reg=await registration(),key=keyBytes(config.publicKey);
  let sub=await reg.pushManager.getSubscription();
  if(sub){const old=sub.options.applicationServerKey;if(!old||String(new Uint8Array(old))!==String(new Uint8Array(key))){await sub.unsubscribe();sub=null;}}
  sub??=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
  await sync(sub);localStorage.setItem(flag,_pessoaId);return true;
 },
 async ativo(pessoaId:string){if(!supported()||localStorage.getItem(flag)!==pessoaId||Notification.permission!=="granted")return false;return !!(await (await registration()).pushManager.getSubscription());},
 async desativar(){localStorage.removeItem(flag);if(!supported())return;const reg=await navigator.serviceWorker.getRegistration("/");const sub=await reg?.pushManager.getSubscription();if(sub){try{await call("remove",sub.endpoint);}finally{await sub.unsubscribe();}}},
 async teste(){const sub=await (await registration()).pushManager.getSubscription();if(!sub)throw new Error("Ative os avisos primeiro.");await sync(sub);await call("test",sub.endpoint);},
};
