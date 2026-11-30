import type { ApresentacaoAula } from "@/modules/lessons/types/ApresentacaoAula";
const root="/api/presentations/";
async function request<T>(path:string,options?:RequestInit):Promise<T>{
 const r=await fetch(root+path,{credentials:"same-origin",cache:"no-store",...options});
 const data=await r.json();if(!r.ok)throw new Error(data.error||"Não foi possível consultar a apresentação.");return data as T;
}
export class PresentationRepository {
 static buscarPorAula(aulaId:string){return request<ApresentacaoAula|null>(encodeURIComponent(aulaId));}
 static importarPdf(arquivo:File,aulaId:string){
  const form=new FormData();form.append("arquivo",arquivo);
  return request<ApresentacaoAula>(encodeURIComponent(aulaId),{method:"POST",body:form});
 }
 static async gerarUrl(caminho:string){return root+"file?key="+encodeURIComponent(caminho);}
 static async enviarImagemEditor(_arquivo:File,_igrejaId:string,_aulaId:string):Promise<{path:string;nome:string;tipo:string}>{throw new Error("O editor de apresentações ainda está em migração.");}
 static async gerarUrlImagemEditor(caminho:string){return this.gerarUrl(caminho);}
}
