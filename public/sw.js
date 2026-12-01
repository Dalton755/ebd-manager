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
  data:{url:new URL(url,self.location.origin).href}
 }));
});
self.addEventListener("notificationclick",event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  const allowed=["/inicio?notificacoes=1","/administracao/aprovacoes","/aluno/checkin","/minhas-aulas","/aulas"];
  let destination=new URL("/inicio?notificacoes=1",self.location.origin);
  try{const candidate=new URL(event.notification.data?.url||destination.href,self.location.origin);if(candidate.origin===self.location.origin&&allowed.includes(candidate.pathname+candidate.search))destination=candidate;}catch{}
  const url=destination.href;
  // Try opening immediately, while the notification click grants activation.
  try{const opened=await self.clients.openWindow(url);if(opened){try{await opened.focus();}catch{}return;}}catch{}
  const windows=await self.clients.matchAll({type:"window",includeUncontrolled:true});
  for(const target of windows){
   if(new URL(target.url).origin!==self.location.origin)continue;
   try{const navigated=await target.navigate(url);if(navigated){await navigated.focus();return;}}catch{}
   if(target.url===url){try{await target.focus();return;}catch{}}
  }
 })());
});
self.addEventListener("fetch",event=>{
 if(event.request.mode==="navigate"&&new URL(event.request.url).origin===self.location.origin)event.respondWith(fetch(event.request));
});
