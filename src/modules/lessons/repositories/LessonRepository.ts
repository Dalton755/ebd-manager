import type { Aula } from "../types/Aula";
import type { Trimestre } from "../types/Trimestre";
import type { TrimestreClasse } from "../types/TrimestreClasse";
type QuarterInput=Pick<Trimestre,"numero"|"ano"|"tema"|"ativo">;
type LessonInput=Omit<Aula,"id"|"created_at"|"updated_at">;
const root="/api/lessons/";
const enc=encodeURIComponent;
async function req<T>(path:string,method="GET",body?:object):Promise<T>{
 const r=await fetch(root+path,{method,credentials:"same-origin",cache:"no-store",...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
 const data=await r.json();if(!r.ok)throw new Error(data.error||"Não foi possível consultar aulas.");return data as T;
}
export const LessonRepository={
 listarTrimestres(_igrejaId:string){return req<Trimestre[]>("trimestres");},
 async buscarTrimestreAtivo(igrejaId:string){return (await this.listarTrimestres(igrejaId)).find(t=>t.ativo)??null;},
 criarTrimestre(_igrejaId:string,trimestre:QuarterInput){return req<Trimestre>("trimestres","POST",trimestre);},
 atualizarTrimestre(_igrejaId:string,id:string,dados:Partial<QuarterInput>){return req<Trimestre>("trimestres/"+enc(id),"PATCH",dados);},
 listarAulasPorTrimestre(id:string){return req<Aula[]>("aulas?trimestre_id="+enc(id));},
 criarAula(aula:LessonInput){return req<Aula>("aulas","POST",aula);},
 buscarAulaPorId(id:string){return req<Aula|null>("aulas/"+enc(id));},
 async buscarIgrejaIdDaAula(id:string):Promise<string|null>{
  const aula=await this.buscarAulaPorId(id);if(!aula)return null;
  const profile=await fetch("/api/auth/profile",{credentials:"same-origin",cache:"no-store"});
  if(!profile.ok)return null;const data=await profile.json();return data.igreja?.id??null;
 },
 atualizarAula(id:string,dados:Partial<LessonInput>){return req<Aula>("aulas/"+enc(id),"PATCH",dados);},
 cancelarAula(id:string,_pessoaId:string,motivo?:string|null){return this.atualizarAula(id,{cancelada:true,motivo_cancelamento:motivo});},
 listarTrimestresClasses(_igrejaId:string){return req<TrimestreClasse[]>("temas");},
 async listarResumoAulasPorIgreja(_igrejaId:string){return (await req<Aula[]>("aulas")).map(({id,trimestre_id,classe_id})=>({id,trimestre_id,classe_id}));},
 listarAulasPorTrimestreEClasse(t:string,c:string){return req<Aula[]>("aulas?trimestre_id="+enc(t)+"&classe_id="+enc(c));},
 salvarTemaClasseTrimestre(trimestre_id:string,classe_id:string,tema:string){return req<TrimestreClasse>("temas","POST",{trimestre_id,classe_id,tema});}
};
