import type { Classe } from "../types/Classe";

async function request<T>(path:string,method="GET",body?:Classe):Promise<T>{
 const response=await fetch(path,{method,credentials:"same-origin",cache:"no-store",...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
 const data=await response.json();
 if(!response.ok) throw new Error(data.error || "Não foi possível gerenciar classes.");
 return data as T;
}

export class ClassRepository {
 static listar(_igrejaId:string){return request<Classe[]>("/api/classes");}
 static criar(classe:Classe){return request<Classe>("/api/classes","POST",classe);}
 static editar(id:string,classe:Classe){return request<Classe>("/api/classes/"+encodeURIComponent(id),"PATCH",classe);}
 static inativar(id:string){return request<Classe>("/api/classes/"+encodeURIComponent(id),"DELETE");}
}
