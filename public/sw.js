self.addEventListener("install",()=>self.skipWaiting());
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
const allowed=["/inicio?notificacoes=1","/administracao/aprovacoes","/aluno/checkin","/minhas-aulas","/aulas"];
// Missão 08: avisos de avaliações abrem somente caminhos internos conhecidos (a página confere as permissões atuais).
const assessmentPath=/^\/(avaliacoes(\/[A-Za-z0-9_-]+){0,3}|notificacoes(\/preferencias)?)$/;
const isAllowed=path=>allowed.includes(path)||assessmentPath.test(path);
const isId=v=>typeof v==="string"&&/^[a-f0-9]{32}$/.test(v);
// Confirmação de recebimento no dispositivo (diferente do aceite pelo serviço Push). Falhas são ignoradas.
const confirm=(id,evento)=>isId(id)?fetch("/api/avaliacoes/notificacoes/recebida",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,evento})}).catch(()=>{}):Promise.resolve();
self.addEventListener("push",event=>{
 let p={};try{p=event.data?.json()||{};}catch{}
 let url="/inicio?notificacoes=1";
 try{const c=new URL(typeof p.url==="string"?p.url:url,self.location.origin);if(c.origin===self.location.origin&&isAllowed(c.pathname+c.search))url=c.pathname+c.search;}catch{}
 const tag=typeof p.tag==="string"&&/^[A-Za-z0-9_-]{1,64}$/.test(p.tag)?p.tag:"ebd-inbox";
 event.waitUntil(Promise.all([self.registration.showNotification(typeof p.title==="string"?p.title:"EBD Manager",{
  body:typeof p.body==="string"?p.body:"Você recebeu uma nova notificação. Abra o aplicativo para consultar.",
  icon:"/logo-ebd-manager.png",
  tag,
  data:{url:new URL(url,self.location.origin).href,id:isId(p.id)?p.id:null}
 }),confirm(p.id,"recebida")]));
});
self.addEventListener("notificationclick",event=>{
 event.notification.close();
 event.waitUntil((async()=>{
  void confirm(event.notification.data?.id,"aberta");
  let destination=new URL("/inicio?notificacoes=1",self.location.origin);
  try{const candidate=new URL(event.notification.data?.url||destination.href,self.location.origin);if(candidate.origin===self.location.origin&&isAllowed(candidate.pathname+candidate.search))destination=candidate;}catch{}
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
