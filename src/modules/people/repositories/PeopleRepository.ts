import type { Pessoa } from "../types/Pessoa";
async function request<T>(path:string,method="GET",body?:Partial<Pessoa>):Promise<T>{
 const r=await fetch(path,{method,credentials:"same-origin",cache:"no-store",...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
 const data=await r.json();if(!r.ok)throw new Error(data.error||"Não foi possível gerenciar pessoas.");return data as T;
}
export class PeopleRepository {
 static listar(_igrejaId:string){return request<Pessoa[]>("/api/people");}
 static async criar(_pessoa:Pessoa):Promise<Pessoa>{throw new Error("Novos usuários devem solicitar acesso pelo Google e ser aprovados em Autorização.");}
 static editar(id:string,pessoa:Partial<Pessoa>){return request<Pessoa>("/api/people/"+encodeURIComponent(id),"PATCH",pessoa);}
 static async inativar(id:string){await request<Pessoa>("/api/people/"+encodeURIComponent(id),"DELETE");}
 static atualizarPerfil(id:string,perfil:Pessoa["perfil"]){return this.editar(id,{perfil});}
}
