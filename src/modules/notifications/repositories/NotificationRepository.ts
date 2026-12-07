export type Notificacao = {id:string;pessoa_id:string;tipo:string;titulo:string;mensagem:string;aula_id:string|null;url:string;lida:boolean;created_at:string};
export type Inbox = {items:Notificacao[];nao_lidas:number};
async function call<T>(path="",body?:object):Promise<T>{
 const r=await fetch("/api/notifications"+path,{method:body?"POST":"GET",credentials:"same-origin",cache:"no-store",...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
 const data=await r.json();if(!r.ok)throw new Error(data.error||"Não foi possível carregar notificações.");return data as T;
}
export const NotificationRepository={
 buscarInbox:()=>call<Inbox>(),
 async listarPorPessoa(_pessoaId:string){return (await this.buscarInbox()).items;},
 async contarNaoLidas(_pessoaId:string){return (await this.buscarInbox()).nao_lidas;},
 async marcarComoLida(id:string){await call("/read",{id});},
 async marcarTodasComoLidas(){await call("/read",{all:true});},
};
