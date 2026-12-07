import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {ensureNotificationSchema} from "../worker/notification-migrations.mjs";

function fixture(){
 const db=new DatabaseSync(":memory:");
 db.exec("PRAGMA foreign_keys=ON");
 db.exec("CREATE TABLE igrejas(id TEXT PRIMARY KEY);CREATE TABLE pessoas(id TEXT PRIMARY KEY);CREATE TABLE aulas(id TEXT PRIMARY KEY)");
 db.exec(readFileSync(new URL("../d1/migrations/0010_push.sql",import.meta.url),"utf8"));
 const adapter={prepare(sql){return {
   async all(){return {results:db.prepare(sql).all()};},
   async run(){db.prepare(sql).run();return {success:true};}
 }}};
 return {db,env:{DB:adapter}};
}

test("autocorrige as colunas de inscrição e cria preferências sem apagar registros",async()=>{
 const {db,env}=fixture();
 try{
  db.prepare("INSERT INTO igrejas(id) VALUES ('ig')").run();
  db.prepare("INSERT INTO pessoas(id) VALUES ('p')").run();
  db.prepare("INSERT INTO push_dispositivos(endpoint,igreja_id,pessoa_id,criado_em,ultimo_aviso_em,tentar_apos) VALUES ('https://fcm.googleapis.com/fcm/send/existing','ig','p','2026-01-01','2026-01-01','2026-01-01')").run();
  await ensureNotificationSchema(env);
  const cols=new Set(db.prepare("PRAGMA table_info(push_dispositivos)").all().map(x=>x.name));
  assert.equal(cols.has("p256dh"),true);
  assert.equal(cols.has("auth"),true);
  assert.equal(db.prepare("SELECT count(*) n FROM push_dispositivos").get().n,1);
  db.prepare("INSERT INTO notificacoes_preferencias(igreja_id,pessoa_id,tipo,ativo,atualizado_em) VALUES ('ig','p','AULAS',1,'2026-12-07')").run();
  assert.equal(db.prepare("SELECT ativo FROM notificacoes_preferencias WHERE pessoa_id='p'").get().ativo,1);
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
  await ensureNotificationSchema(env);
  assert.equal(db.prepare("SELECT count(*) n FROM push_dispositivos").get().n,1);
 }finally{db.close();}
});

test("migracao versionada pode rodar mesmo após autoatualização",async()=>{
 const {db,env}=fixture();
 try{
  await ensureNotificationSchema(env);
  db.exec(readFileSync(new URL("../d1/migrations/0013_notification_delivery.sql",import.meta.url),"utf8"));
  assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(),[]);
  for(const name of ["notificacoes_preferencias","notificacoes_configuracoes","notificacoes_automaticas","notificacoes_campanhas","notificacoes_campanha_destinatarios","notificacoes_push_envios"]){
   assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name=?").get(name).n,1);
  }
 }finally{db.close();}
});

test("com esquema SQL já aplicado, verifica e completa apenas colunas ausentes",async()=>{
 const {db,env}=fixture();
 try{
  db.exec(readFileSync(new URL("../d1/migrations/0013_notification_delivery.sql",import.meta.url),"utf8"));
  await ensureNotificationSchema(env);
  assert.equal(db.prepare("PRAGMA table_info(push_dispositivos)").all().some(c=>c.name==="p256dh"),true);
  assert.equal(db.prepare("PRAGMA table_info(push_dispositivos)").all().some(c=>c.name==="auth"),true);
 }finally{db.close();}
});
