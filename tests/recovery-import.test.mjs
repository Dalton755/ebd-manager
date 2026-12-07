import test from "node:test";
import assert from "node:assert/strict";
import {reconcile,copyRecord} from "../worker/recovery-import.mjs";

const tables=["igrejas","congregacoes","classes","usuarios","pessoas","classe_alunos","trimestres","trimestres_classes","aulas","apresentacoes_aula","configuracoes_checkin","presencas"];

function data(){
 const source=Object.fromEntries(tables.map(x=>[x,[]])),target=Object.fromEntries(tables.map(x=>[x,[]]));
 source.igrejas=[{id:"church-preview",nome:"ADVE - Vila Élida"}];
 target.igrejas=[{id:"church-prod",nome:"ADVE - Vila Élida"}];
 source.usuarios=[{id:"user-preview",email:"owner@example.test",google_id:"123"},{id:"student-preview",email:"student@example.test",google_id:"456"}];
 target.usuarios=[{id:"user-prod",email:"owner@example.test",google_id:"123"}];
 source.pessoas=[{id:"person-preview",email:"owner@example.test",user_id:"user-preview",igreja_id:"church-preview"},{id:"person-student",email:"student@example.test",user_id:"student-preview",igreja_id:"church-preview"}];
 target.pessoas=[{id:"person-prod",email:"owner@example.test",user_id:"user-prod",igreja_id:"church-prod"}];
 source.classes=[{id:"class",igreja_id:"church-preview"}];
 source.trimestres=[{id:"term",igreja_id:"church-preview"}];
 source.aulas=[{id:"lesson",trimestre_id:"term",classe_id:"class",numero:1,professor_id:"person-preview",cancelada_por:null}];
 source.presencas=[{id:"attendance",igreja_id:"church-preview",pessoa_id:"person-student",registrado_por:"person-preview",validado_por:null}];
 return {source,target};
}

test("mantém identidade do proprietário, igreja e referências das presenças",()=>{
 const bundle=data(),plan=reconcile(bundle,"owner@example.test");
 assert.equal(plan.ids.igrejas.get("church-preview"),"church-prod");
 assert.equal(plan.ids.usuarios.get("user-preview"),"user-prod");
 assert.equal(plan.ids.pessoas.get("person-preview"),"person-prod");
 const attendance=copyRecord("presencas",bundle.source.presencas[0],plan.ids);
 assert.equal(attendance.igreja_id,"church-prod");
 assert.equal(attendance.pessoa_id,"person-student");
 assert.equal(attendance.registrado_por,"person-prod");
 const lesson=copyRecord("aulas",bundle.source.aulas[0],plan.ids);
 assert.equal(lesson.professor_id,"person-prod");
 assert.equal(bundle.source.aulas[0].professor_id,"person-preview");
});

test("recusa mesclar igrejas diferentes",()=>{
 const bundle=data();bundle.target.igrejas[0].nome="Outra instituição";
 assert.throws(()=>reconcile(bundle,"owner@example.test"),/igrejas_com_nomes_diferentes/);
});

test("recusa modificar banco que contém outra classe",()=>{
 const bundle=data();bundle.target.classes=[{id:"other-class",igreja_id:"church-prod"}];
 assert.throws(()=>reconcile(bundle,"owner@example.test"),/destino_ja_tem_dados_diferentes_classes/);
});

test("recusa divergência entre os logins Google",()=>{
 const bundle=data();bundle.target.usuarios[0].google_id="outro-google";
 assert.throws(()=>reconcile(bundle,"owner@example.test"),/identidade_google_divergente/);
});

test("recusa alteração do vínculo de usuário já existente",()=>{
 const bundle=data();bundle.target.pessoas[0].user_id="other-production-user";
 assert.throws(()=>reconcile(bundle,"owner@example.test"),/vinculo_de_login_divergente/);
});

test("reconhece proprietário na origem por user_id quando emails da pessoa diferem",()=>{
 const bundle=data();bundle.source.pessoas[0].email="outro-email@exemplo.test";
 const plan=reconcile(bundle,"owner@example.test");
 assert.equal(plan.ids.usuarios.get("user-preview"),"user-prod");
 assert.equal(plan.ids.pessoas.get("person-preview"),"person-prod");
});
