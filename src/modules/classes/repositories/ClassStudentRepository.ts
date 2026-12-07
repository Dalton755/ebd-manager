import type { Pessoa } from "@/modules/people/types/Pessoa";
async function request<T>(path:string,options?:RequestInit):Promise<T>{
 const r=await fetch(path,{credentials:"same-origin",cache:"no-store",...options});
 const data=await r.json();if(!r.ok)throw new Error(data.error||"Não foi possível gerenciar alunos.");return data as T;
}
export class ClassStudentRepository {
 static listarAlunosDaClasse(classeId:string){return request<Pessoa[]>("/api/people/students?classe_id="+encodeURIComponent(classeId));}
 static listarAlunosDisponiveis(){return request<Pessoa[]>("/api/people/students");}
 static vincularAluno(pessoaId:string,classeId:string){return this.update(pessoaId,classeId);}
 static removerAluno(pessoaId:string){return this.update(pessoaId,null);}
 private static update(id:string,classe_id:string|null){return request<Pessoa>("/api/people/"+encodeURIComponent(id)+"/class",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({classe_id})});}
 static async contarAlunos(classeId:string){const data=await request<{count:number}>("/api/classes/"+encodeURIComponent(classeId)+"/student-count");return Number(data.count);}
}
