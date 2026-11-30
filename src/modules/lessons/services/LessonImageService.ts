import type { Aula } from "../types/Aula";
export type AjusteImagemAula={posicaoX:number;posicaoY:number;zoom:number};
const root="/api/lesson-images/";
async function request<T>(path:string,options?:RequestInit):Promise<T>{
 const r=await fetch(root+path,{credentials:"same-origin",cache:"no-store",...options});
 const data=await r.json();if(!r.ok)throw new Error(data.error||"Não foi possível processar a imagem.");return data as T;
}
export class LessonImageService {
 static validarArquivo(arquivo:File){
  if(!/\.(jpe?g|png|webp)$/i.test(arquivo.name)&&!["image/jpeg","image/png","image/webp"].includes(arquivo.type))throw new Error("Use uma imagem JPG, PNG ou WEBP.");
  if(arquivo.size<=0||arquivo.size>10*1024*1024)throw new Error("A imagem deve ter até 10 MB.");
 }
 static async verificarArmazenamento(){const status=await request<{ready:boolean}>("status");if(!status.ready)throw new Error("Armazenamento R2 ainda não conectado. Remova a imagem do formulário para salvar apenas os dados da aula, ou conecte o R2.");}
 static async gerarUrl(caminho:string|null|undefined){return caminho?root+"file?key="+encodeURIComponent(caminho):null;}
 static async salvarImagem({aula,arquivo,ajuste}:{aula:Aula;igrejaId:string;arquivo:File;ajuste:AjusteImagemAula}){
  this.validarArquivo(arquivo);
  const form=new FormData();form.append("arquivo",arquivo);form.append("x",String(ajuste.posicaoX));form.append("y",String(ajuste.posicaoY));form.append("zoom",String(ajuste.zoom));
  return request<Aula>(encodeURIComponent(aula.id),{method:"POST",body:form});
 }
 static atualizarAjuste(id:string,ajuste:AjusteImagemAula){return request<Aula>(encodeURIComponent(id),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(ajuste)});}
 static removerImagem(aula:Aula){return request<Aula>(encodeURIComponent(aula.id),{method:"DELETE"});}
 static async baixarImagem(aula:Pick<Aula,"numero"|"titulo"|"imagem_path"|"imagem_nome">){
  const url=await this.gerarUrl(aula.imagem_path);if(!url)throw new Error("Esta aula não possui imagem.");
  const r=await fetch(url,{credentials:"same-origin",cache:"no-store"});if(!r.ok)throw new Error("Não foi possível baixar a imagem.");
  const blob=URL.createObjectURL(await r.blob());const a=document.createElement("a");a.href=blob;a.download=aula.imagem_nome||"aula-"+aula.numero+".jpg";document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(blob),1000);
 }
}
