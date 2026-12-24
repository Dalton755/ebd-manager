export type Notificacao = {id:string;pessoa_id:string;tipo:string;titulo:string;mensagem:string;aula_id:string|null;url:string;lida:boolean;created_at:string;categoria?:string};
export type Inbox = {items:Notificacao[];nao_lidas:number;nao_lidas_por_categoria?:Record<string,number>;proximo?:string|null};
export type InboxFiltro = {categoria?:string;nao_lidas?:boolean;antes?:string|null;limite?:number};
async function call<T>(path="",body?:object):Promise<T>{
 const r=await fetch("/api/notifications"+path,{method:body?"POST":"GET",credentials:"same-origin",cache:"no-store",...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
 const data=await r.json();if(!r.ok)throw new Error(data.error||"Não foi possível carregar notificações.");return data as T;
}
export const NotificationRepository={
 buscarInbox:()=>call<Inbox>(),
 // Missão 08: central com filtros por categoria e paginação.
 buscar:(f:InboxFiltro={})=>{const q=new URLSearchParams();if(f.categoria)q.set("categoria",f.categoria);if(f.nao_lidas)q.set("nao_lidas","1");if(f.antes)q.set("antes",f.antes);if(f.limite)q.set("limite",String(f.limite));const s=q.toString();return call<Inbox>(s?"?"+s:"");},
 // Avisos de avaliações: o destino é conferido no servidor com as permissões atuais do destinatário.
 async destino(item:Notificacao):Promise<{url:string;permitido:boolean;aviso?:string}>{
  if(!item.tipo.startsWith("AV_"))return {url:item.url,permitido:true};
  const r=await fetch("/api/avaliacoes/notificacoes/destino?id="+encodeURIComponent(item.id),{credentials:"same-origin",cache:"no-store"});
  const data=await r.json().catch(()=>({}));if(!r.ok)return {url:"/notificacoes",permitido:false,aviso:data.error||"Notificação indisponível."};return data;
 },
 async listarPorPessoa(_pessoaId:string){return (await this.buscarInbox()).items;},
 async contarNaoLidas(_pessoaId:string){return (await this.buscarInbox()).nao_lidas;},
 async marcarComoLida(id:string){await call("/read",{id});},
 async marcarTodasComoLidas(){await call("/read",{all:true});},
};
