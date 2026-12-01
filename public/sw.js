self.addEventListener("install",()=>self.skipWaiting());
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("push",event=>{
 let p={};try{p=event.data?.json()||{};}catch{}
 const allowed=["/inicio?notificacoes=1","/administracao/aprovacoes","/aluno/checkin","/minhas-aulas","/aulas"];
 const url=allowed.includes(p.url)?p.url:"/inicio?notificacoes=1";
 event.waitUntil(self.registration.showNotification(typeof p.title==="string"?p.title:"EBD Manager",{
  body:typeof p.body==="string"?p.body:"Você recebeu uma nova notificação. Abra o aplicativo para consultar.",
  icon:"/logo-ebd-manager.png",
  tag:"ebd-inbox",
  data:{url}
 }));
});
self.addEventListener("notificationclick",event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const url=new URL(["/inicio?notificacoes=1","/administracao/aprovacoes","/aluno/checkin","/minhas-aulas","/aulas"].includes(event.notification.data?.url)?event.notification.data.url:"/inicio?notificacoes=1",self.location.origin).href;
  const windows=await self.clients.matchAll({type:"window",includeUncontrolled:true});
  const target=windows.find(c=>new URL(c.url).origin===self.location.origin);
  if(target){try{const navigated=await target.navigate(url);if(navigated){await navigated.focus();return;}}catch{}try{await target.focus();return;}catch{}}await self.clients.openWindow(url);
 })());
});
self.addEventListener("fetch",event=>{
 if(event.request.mode==="navigate"&&new URL(event.request.url).origin===self.location.origin)event.respondWith(fetch(event.request));
});
