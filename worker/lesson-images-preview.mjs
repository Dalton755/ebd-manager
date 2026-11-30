import {getSession} from "./auth-preview.mjs";
const reply=(data,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const err=(error,status)=>reply({error},status);
const max=10*1024*1024;
const valid=s=>typeof s==="string"&&/^[0-9a-f-]{36}$/i.test(s);
const select="SELECT a.*,t.igreja_id,t.ativo AS trimestre_ativo FROM aulas a JOIN trimestres t ON t.id=a.trimestre_id JOIN classes c ON c.id=a.classe_id AND c.igreja_id=t.igreja_id ";
const view=r=>({...r,cancelada:r.cancelada===1});
const imageType=b=>b[0]===255&&b[1]===216&&b[2]===255?["image/jpeg","jpg"]:b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71&&b[4]===13&&b[5]===10&&b[6]===26&&b[7]===10?["image/png","png"]:String.fromCharCode(...b.slice(0,4))==="RIFF"&&String.fromCharCode(...b.slice(8,12))==="WEBP"?["image/webp","webp"]:null;
const adjustment=(x,y,z)=>[x,y,z].every(v=>typeof v==="number"&&Number.isFinite(v))&&x>=0&&x<=100&&y>=0&&y<=100&&z>=1&&z<=2?[Math.round(x),Math.round(y),Math.round(z*100)/100]:null;
export async function lessonImages(req,env){
 try{
  const u=new URL(req.url),m=req.method,parts=u.pathname.split("/").filter(Boolean);
  if(m!=="GET"&&req.headers.get("Origin")!==u.origin)return err("Origem inválida.",403);
  const user=await getSession(req,env);
  if(!user)return err("Sessão inválida.",401);
  const actor=await env.DB.prepare("SELECT p.igreja_id,p.perfil,p.classe_id FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.status='ATIVO' AND p.ativo=1 AND i.ativa=1").bind(user.id).first();
  if(!actor)return err("Acesso não permitido.",403);
  const manage=["ADMIN","SUPERINTENDENTE"].includes(actor.perfil);
  if(parts[2]==="status"&&m==="GET")return reply({ready:!!env.MEDIA});
  if(!env.MEDIA)return err("Armazenamento R2 ainda não conectado. Os dados da aula podem ser salvos sem imagem.",503);
  if(m==="GET"&&parts[2]==="file"){
   const key=u.searchParams.get("key");
   if(!key||key.length>500)return err("Imagem não encontrada.",404);
   const a=await env.DB.prepare(select+"WHERE t.igreja_id=? AND a.imagem_path=?").bind(actor.igreja_id,key).first();
   if(!a||(actor.perfil==="ALUNO"&&(a.classe_id!==actor.classe_id||a.trimestre_ativo!==1)))return err("Imagem não encontrada.",404);
   const object=await env.MEDIA.get(key);
   if(!object)return err("Imagem não encontrada.",404);
   const mime=object.httpMetadata?.contentType;
   if(!["image/jpeg","image/png","image/webp"].includes(mime))return err("Formato inválido.",415);
   return new Response(object.body,{headers:{"Content-Type":mime,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
  }
  if(!manage)return err("Sem permissão para alterar imagens.",403);
  const id=parts[2];
  if(!valid(id)||parts.length!==3)return err("Aula inválida.",400);
  const a=await env.DB.prepare(select+"WHERE t.igreja_id=? AND a.id=?").bind(actor.igreja_id,id).first();
  if(!a)return err("Aula não encontrada.",404);
  const now=new Date().toISOString();
  const update=(key,name,adj)=>env.DB.prepare("UPDATE aulas SET imagem_path=?,imagem_nome=?,imagem_posicao_x=?,imagem_posicao_y=?,imagem_zoom=?,updated_at=? WHERE id=? AND imagem_path IS ? AND trimestre_id IN (SELECT id FROM trimestres WHERE igreja_id=?) RETURNING *").bind(key,name,...adj,now,id,a.imagem_path,actor.igreja_id).first();
  if(m==="POST"){
   const length=Number(req.headers.get("Content-Length")||0);
   if(length>max+65536)return err("A imagem pode ter no máximo 10 MB.",413);
   const form=await req.formData().catch(()=>null),file=form?.get("arquivo");
   if(!(file instanceof File)||file.size<12||file.size>max)return err("Selecione uma imagem de até 10 MB.",400);
   const type=imageType(new Uint8Array(await file.slice(0,12).arrayBuffer()));
   if(!type)return err("Use uma imagem JPG, PNG ou WEBP válida.",415);
   const adj=adjustment(Number(form.get("x")),Number(form.get("y")),Number(form.get("zoom")));
   if(!adj)return err("Ajuste de imagem inválido.",400);
   const name=file.name.replace(/[^a-zA-Z0-9._-]/g,"-").slice(0,120)||"imagem."+type[1];
   const key="lesson-images/"+actor.igreja_id+"/"+id+"/"+crypto.randomUUID()+"."+type[1];
   await env.MEDIA.put(key,file.stream(),{httpMetadata:{contentType:type[0]}});
   let row;try{row=await update(key,name,adj);}catch(e){throw e;}
   if(!row){await env.MEDIA.delete(key).catch(()=>{});return err("A imagem foi alterada por outro usuário. Atualize a aula.",409);}
   if(a.imagem_path?.startsWith("lesson-images/"+actor.igreja_id+"/"+id+"/"))await env.MEDIA.delete(a.imagem_path).catch(()=>{});
   return reply(view(row));
  }
  if(m==="PATCH"){
   const b=await req.json().catch(()=>null),adj=adjustment(b?.posicaoX,b?.posicaoY,b?.zoom);
   if(!adj||!a.imagem_path)return err("Ajuste inválido ou imagem inexistente.",400);
   const row=await update(a.imagem_path,a.imagem_nome,adj);
   return row?reply(view(row)):err("A imagem foi alterada por outro usuário.",409);
  }
  if(m==="DELETE"){
   const row=await update(null,null,[50,50,1]);
   if(!row)return err("A imagem foi alterada por outro usuário.",409);
   if(a.imagem_path?.startsWith("lesson-images/"+actor.igreja_id+"/"+id+"/"))await env.MEDIA.delete(a.imagem_path).catch(()=>{});
   return reply(view(row));
  }
  return err("Operação indisponível.",405);
 }catch(e){console.error("lesson_images_preview",e?.message);return err("Não foi possível processar a imagem da aula.",503);}
}
