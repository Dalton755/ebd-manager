import test from "node:test";
import assert from "node:assert/strict";
import {createHash,randomBytes} from "node:crypto";
import {createD1} from "./helpers/d1-sqlite.mjs";
import {access} from "../worker/access-preview.mjs";

test("homologação: busca, solicitação e autorização da igreja com ID legado", async()=>{
 const {db,DB}=createD1(["0001_core.sql"]);
 try{
  db.exec(`CREATE TABLE autorizacoes_acesso(id TEXT PRIMARY KEY,usuario_id TEXT NOT NULL REFERENCES usuarios(id),igreja_id TEXT NOT NULL REFERENCES igrejas(id),status TEXT NOT NULL,solicitado_em TEXT NOT NULL,decidido_em TEXT,decidido_por TEXT);
   CREATE UNIQUE INDEX one_pending ON autorizacoes_acesso(usuario_id) WHERE status='PENDENTE';
   CREATE TABLE notificacoes(id TEXT PRIMARY KEY,igreja_id TEXT,pessoa_id TEXT,tipo TEXT,titulo TEXT,mensagem TEXT,aula_id TEXT,url TEXT,lida INTEGER,created_at TEXT);
   INSERT INTO igrejas(id,nome,sigla) VALUES ('igreja-hml-adve','Igreja ADVE — homologação','ADVE-HML'),('outra-igreja','Outra','OUTRA'),('00000000-0000-4000-8000-00000000abcd','Igreja UUID','UUID');
   INSERT INTO classes(id,igreja_id,nome,codigo_acesso) VALUES ('classe-hml-adve','igreja-hml-adve','Adultos','12345678'),('outra-classe','outra-igreja','Jovens','12345679');
   INSERT INTO usuarios(id,email,nome) VALUES ('u-aluno','aluno@exemplo.invalid','Aluno'),('u-admin','admin@exemplo.invalid','Admin'),('u-outro','outro@exemplo.invalid','Outro');
   INSERT INTO pessoas(id,user_id,igreja_id,nome,email,perfil,status) VALUES ('p-admin','u-admin','igreja-hml-adve','Admin','admin@exemplo.invalid','ADMIN','ATIVO'),('p-outro','u-outro','outra-igreja','Outro','outro@exemplo.invalid','ADMIN','ATIVO');`);
  const tokens={};
  for(const who of ["aluno","admin","outro"]){
   const token=randomBytes(32).toString("base64url");tokens[who]=token;
   db.prepare("INSERT INTO sessoes(id,usuario_id,token_hash,expira_em) VALUES (?,?,?,?)").run(who,"u-"+who,createHash("sha256").update(token).digest("base64url"),new Date(Date.now()+60000).toISOString());
  }
  const origin="https://local.test";
  const call=async(who,path,body,environment="hml")=>{
   const r=await access(new Request(origin+"/api/access/"+path,{method:body===undefined?"GET":"POST",headers:{Cookie:"__Host-ebd_session="+(tokens[who]||""),Origin:origin,"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)}),{DB,ENVIRONMENT:environment});
   return {status:r.status,data:await r.json()};
  };
  const found=await call("aluno","churches?q=adve");
  assert.equal(found.data[0].id,"igreja-hml-adve");
  assert.equal((await call("aluno","request",{igreja_id:"igreja-hml-adve"},"production")).status,400);
  assert.equal((await call("aluno","request",{igreja_id:"nao-existe"})).status,409);
  assert.equal((await call("sem-sessao","request",{igreja_id:"igreja-hml-adve"})).status,401);
  const requested=await call("aluno","request",{igreja_id:"igreja-hml-adve"});
  assert.equal(requested.status,201);
  const id=requested.data.solicitacao.id;
  assert.equal((await call("aluno","request",{igreja_id:"igreja-hml-adve"})).status,409);
  assert.equal((await call("aluno","admin/"+id,{decisao:"APROVADO",classe_id:"classe-hml-adve"})).status,403);
  assert.equal((await call("outro","admin/"+id,{decisao:"APROVADO",classe_id:"outra-classe"})).status,409);
  assert.equal((await call("admin","admin/"+id,{decisao:"APROVADO",classe_id:"outra-classe"})).status,400);
  const approved=await call("admin","admin/"+id,{decisao:"APROVADO",classe_id:"classe-hml-adve"});
  assert.equal(approved.status,200);
  const p=db.prepare("SELECT perfil,status,igreja_id,classe_id FROM pessoas WHERE user_id='u-aluno'").get();
  assert.equal(p.perfil,"ALUNO");assert.equal(p.status,"ATIVO");assert.equal(p.igreja_id,"igreja-hml-adve");assert.equal(p.classe_id,"classe-hml-adve");
  assert.equal((await call("aluno","status")).data.solicitacao.status,"APROVADO");
 }finally{db.close();}
});
