import {createD1} from "./d1-sqlite.mjs";
import {attemptRoutes} from "../../worker/assessment-attempts.mjs";
export const questions=[
 {id:"q1",tipo:"MULTIPLA_UMA",enunciado:"Escolha",obrigatoria:1,pontuacao:20,alternativas:[{id:"a",texto:"A",correta:1},{id:"b",texto:"B",correta:0}],explicacao:"segredo"},
 {id:"q2",tipo:"MULTIPLA_VARIAS",enunciado:"Escolha várias",obrigatoria:0,pontuacao:20,alternativas:[{id:"a",texto:"A",correta:1},{id:"b",texto:"B",correta:1}]},
 {id:"q3",tipo:"VERDADEIRO_FALSO",enunciado:"Afirmação",obrigatoria:0,pontuacao:20,alternativas:[{id:"a",texto:"Verdadeiro",correta:1},{id:"b",texto:"Falso",correta:0}]},
 {id:"q4",tipo:"DISCURSIVA",enunciado:"Explique",obrigatoria:0,pontuacao:20,alternativas:[],resposta_esperada:"segredo"},
 {id:"q5",tipo:"LACUNAS",enunciado:"___ e ___",obrigatoria:0,pontuacao:20,alternativas:[],lacunas:{respostas:[["segredo"],["segredo"]]}}
];
export function setup(cfg={}){
 const fixture=createD1(["0001_core.sql","0004_lessons.sql","0008_attendance.sql","0015_avaliacoes.sql","0016_avaliacoes_questoes.sql","0017_avaliacoes_importacoes.sql","0018_avaliacoes_ciclo.sql","0019_avaliacoes_correcao.sql","0020_avaliacoes_analises.sql","0021_avaliacoes_notificacoes.sql"]);
 const {db,DB}=fixture;
 db.exec("INSERT INTO igrejas(id,nome) VALUES ('ig','Igreja'),('other','Outra'); INSERT INTO classes(id,igreja_id,nome,codigo_acesso) VALUES ('c','ig','Classe','11111111'),('d','ig','Outra','22222222'); INSERT INTO pessoas(id,igreja_id,classe_id,nome,email,perfil,status) VALUES ('prof','ig','c','Prof','p@x','PROFESSOR','ATIVO'),('s','ig','c','Aluno','s@x','ALUNO','ATIVO'),('s2','ig','d','Aluno 2','s2@x','ALUNO','ATIVO'); INSERT INTO avaliacoes(id,igreja_id,titulo,status,criado_por,atualizado_por,created_at,updated_at,tentativas_max,versao_publicada_id) VALUES ('av','ig','Prova','LIBERADA','prof','prof','x','x',2,'v'); INSERT INTO avaliacao_classes(avaliacao_id,igreja_id,classe_id,created_at) VALUES ('av','ig','c','x');");
 const config={duracao_minutos:30,permite_voltar:1,permite_revisar:1,permite_biblia:1,...cfg};
 db.prepare("INSERT INTO avaliacao_versoes(id,igreja_id,avaliacao_id,numero,configuracao_json,questoes_json,total_questoes,pontuacao_total,hash,publicada_por,created_at) VALUES ('v','ig','av',1,?,?,5,100,?,'prof','x')").run(JSON.stringify(config),JSON.stringify(questions),"a".repeat(64));
 for(const q of questions)db.prepare("INSERT INTO avaliacao_questoes(id,igreja_id,avaliacao_id,tipo,enunciado,criado_por,created_at,updated_at) VALUES (?,'ig','av',?,?,'prof','x','x')").run(q.id,q.tipo,q.enunciado);
 const call=async(action,method="GET",body,actor={id:"s",igreja_id:"ig",perfil:"ALUNO"})=>{
  const r=await attemptRoutes({DB},actor,"av",action,method,new Request("https://local.test",{method,body:body===undefined?undefined:JSON.stringify(body)}));
  return {status:r.status,data:await r.json()};
 };
 return {...fixture,call};
}
