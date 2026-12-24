import {test,expect} from "@playwright/test";
import {setup} from "../tests/helpers/assessment-attempt-fixture.mjs";
import {menuFor,capabilities} from "../worker/assessment-core.mjs";
const origin="http://127.0.0.1:4175",path="/avaliacoes/av";
const detail={
 id:"av",titulo:"Prova local Missão 05",descricao:"",instrucoes:"Avaliação fictícia",
 status:"LIBERADA",situacao:"DISPONIVEL",libera_em:null,encerra_em:null,duracao_minutos:30,
 tentativas_max:2,tentativas_usadas:0,pontuacao_maxima:100,nota_minima:70,permite_biblia:true,
 professor:"Prof",classe:"Classe",total_questoes:5,permite_voltar:true,permite_revisar:true,exigir_todas:false
};
async function attach(page,fixture){
 await page.addInitScript(()=>localStorage.setItem("ebd_install_dismiss_until_v1",String(Date.now()+86400000)));
 // Abort every external request, including OAuth, telemetry and remote databases.
 await page.route("**/*",async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==origin){await route.abort();return;}
  if(!u.pathname.startsWith("/api/")){await route.continue();return;}
  const send=(json,status=200)=>route.fulfill({json,status});
  if(u.pathname==="/api/auth/profile")return send({
   user:{id:"u",email:"local@example.invalid",nome:"Aluno E2E",foto_url:null,created_at:"2026-01-01"},
   pessoa:{id:"s",nome:"Aluno E2E",email:"local@example.invalid",igreja_id:"ig",classe_id:"c",perfil:"ALUNO",ativo:true,status:"ATIVO"},
   igreja:{id:"ig",nome:"Igreja fictícia",logo_url:null,modo_demo:false,demo_expira_em:null}
  });
  if(u.pathname==="/api/avaliacoes/escopo")return send({capacidades:capabilities("ALUNO"),menu:menuFor("ALUNO"),classes:[{id:"c",nome:"Classe"}],fuso_horario:"America/Sao_Paulo",agora:new Date().toISOString()});
  if(u.pathname==="/api/avaliacoes"){
   const active=fixture.db.prepare("SELECT count(*) n FROM avaliacao_tentativas WHERE pessoa_id='s' AND status='EM_ANDAMENTO'").get().n;
   return send({items:u.searchParams.has("andamento")&&!active?[]:[detail]});
  }
  if(u.pathname==="/api/avaliacoes/av")return send({...detail,tentativas_usadas:fixture.db.prepare("SELECT count(*) n FROM avaliacao_tentativas WHERE pessoa_id='s'").get().n});
  if(u.pathname.startsWith("/api/avaliacoes/av/")){
   const method=route.request().method();
   const body=method==="GET"?undefined:route.request().postDataJSON();
   const result=await fixture.call(u.pathname.split("/").at(-1),method,body);
   return send(result.data,result.status);
  }
  // Unrelated dashboard/notification APIs have no role in this local scenario.
  return send({data:[],items:[],configured:false});
 });
}
test("aluno inicia, responde cinco tipos, retoma e entrega",async({page})=>{
 const f=setup();
 try{
  await attach(page,f);
  await page.goto(path);
  const panel=page.getByRole("region",{name:"Realização da avaliação"});
  await expect(panel.getByRole("button",{name:"Iniciar avaliação",exact:true})).toBeVisible();
  await panel.getByRole("button",{name:"Iniciar avaliação",exact:true}).click();
  await panel.getByRole("button",{name:"Confirmar início"}).click();
  await expect(panel.getByText("Questão 1 de 5",{exact:false})).toBeVisible();
  await panel.getByRole("radio",{name:"A",exact:true}).check();
  await panel.getByRole("checkbox",{name:"Marcar para revisão"}).check();
  await expect(panel.getByText("Respostas sincronizadas")).toBeVisible();
  const first=f.db.prepare("SELECT id,prazo_em FROM avaliacao_tentativas WHERE pessoa_id='s'").get();
  await page.reload();
  await expect(panel.getByRole("radio",{name:"A",exact:true})).toBeChecked();
  await expect(panel.getByRole("checkbox",{name:"Marcar para revisão"})).toBeChecked();
  expect(f.db.prepare("SELECT id,prazo_em FROM avaliacao_tentativas WHERE pessoa_id='s'").get()).toEqual(first);
  await panel.getByRole("button",{name:"Próxima"}).click();
  await panel.getByRole("checkbox",{name:"A",exact:true}).check();
  await panel.getByRole("checkbox",{name:"B",exact:true}).check();
  await panel.getByRole("button",{name:"Próxima"}).click();
  await panel.getByRole("radio",{name:"Falso",exact:true}).check();
  await panel.getByRole("button",{name:"Próxima"}).click();
  await panel.getByRole("textbox",{name:"Resposta discursiva"}).fill("Minha resposta");
  await panel.getByRole("button",{name:"Próxima"}).click();
  await panel.getByRole("textbox",{name:"Lacuna 1"}).fill("um");
  await panel.getByRole("textbox",{name:"Lacuna 2"}).fill("dois");
  await panel.getByRole("button",{name:"Finalizar avaliação"}).click();
  await panel.getByRole("button",{name:"Enviar respostas"}).click();
  await expect(panel.getByRole("heading",{name:"Avaliação enviada"})).toBeVisible();
  expect(f.db.prepare("SELECT status FROM avaliacao_tentativas WHERE id=?").get(first.id).status).toBe("ENVIADA");
  expect(f.db.prepare("SELECT count(*) n FROM avaliacao_respostas WHERE tentativa_id=?").get(first.id).n).toBe(5);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);
 }finally{f.db.close();}
});
test("tentativa aberta aparece em andamento e expiracao preserva respostas",async({page})=>{
 const f=setup();
 try{
  const start=await f.call("iniciar","POST",{confirmacao:true});
  const tid=start.data.tentativa.id;
  await f.call("respostas","PUT",{tentativa_id:tid,questao_id:"q1",resposta:"a",sequencia_cliente:1,marcada_revisao:false});
  await attach(page,f);
  await page.goto("/avaliacoes/lista/andamento");
  await expect(page.getByRole("heading",{name:"Avaliações em andamento"})).toBeVisible();
  await page.getByRole("link",{name:/Prova local Missão 05/}).click();
  const panel=page.getByRole("region",{name:"Realização da avaliação"});
  await expect(panel.getByRole("radio",{name:"A",exact:true})).toBeChecked();
  f.db.prepare("UPDATE avaliacao_tentativas SET iniciada_em='2000-01-01',prazo_em='2000-01-02' WHERE id=?").run(tid);
  await page.reload();
  await expect(panel.getByRole("heading",{name:"Tempo encerrado"})).toBeVisible();
  expect(f.db.prepare("SELECT status FROM avaliacao_tentativas WHERE id=?").get(tid).status).toBe("EXPIRADA");
  expect(f.db.prepare("SELECT count(*) n FROM avaliacao_respostas WHERE tentativa_id=?").get(tid).n).toBe(1);
 }finally{f.db.close();}
});
