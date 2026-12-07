import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { recoveryImport } from "../worker/recovery-import.mjs";

const origin = "https://ebd.nethanel.com.br";
const owner = "owner@example.test";
const sessionToken = "z".repeat(43);
const churchSource = "church-preview";
const churchTarget = "church-production";
const userSource = "user-preview";
const userTarget = "user-production";
const personSource = "person-preview";
const personTarget = "person-production";

function makeDb() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  db.exec(readFileSync(new URL("../d1/migrations/0001_core.sql", import.meta.url), "utf8"));
  db.exec(`CREATE TABLE usuarios(
    id TEXT PRIMARY KEY NOT NULL, google_id TEXT UNIQUE, email TEXT UNIQUE,
    nome TEXT NOT NULL, foto_url TEXT, ativo INTEGER NOT NULL DEFAULT 1,
    ultimo_acesso TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
  ); CREATE TABLE sessoes(
    token_hash TEXT NOT NULL, usuario_id TEXT NOT NULL REFERENCES usuarios(id),
    expira_em TEXT NOT NULL
  );`);
  for (const file of ["0004_lessons.sql", "0005_presentations.sql", "0008_attendance.sql"]) {
    db.exec(readFileSync(new URL("../d1/migrations/" + file, import.meta.url), "utf8"));
  }
  return db;
}
function adapter(db) {
  return {
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...values) { args = values; return stmt; },
        async first() { return db.prepare(sql).get(...args) || null; },
        async all() { return { results: db.prepare(sql).all(...args) }; },
        async run() { return { meta: { changes: Number(db.prepare(sql).run(...args).changes) } }; }
      };
      return stmt;
    },
    async batch(stmts) {
      db.exec("BEGIN");
      try {
        const result = [];
        for (const stmt of stmts) result.push(await stmt.run());
        db.exec("COMMIT");
        return result;
      } catch (err) { db.exec("ROLLBACK"); throw err; }
    }
  };
}
function r2(seed = {}) {
  const objects = new Map(Object.entries(seed).map(([key, value]) => [key, new Uint8Array(value)]));
  return {
    objects,
    async list() { return { objects: [...objects].map(([key, val]) => ({ key, size: val.length })), truncated: false }; },
    async head(key) { const b = objects.get(key); return b ? { size: b.length } : null; },
    async get(key) {
      const b = objects.get(key);
      return b ? { body: new Blob([b]).stream(), size: b.length, httpMetadata: { contentType: "application/pdf" }, customMetadata: {} } : null;
    },
    async put(key, body, opts) {
      if (opts?.onlyIf && objects.has(key)) return null;
      const bytes = new Uint8Array(await new Response(body).arrayBuffer());
      objects.set(key, bytes);
      return { key, size: bytes.length };
    }
  };
}
function seed(f) {
  const s=f.source,t=f.target;
  s.prepare("INSERT INTO igrejas(id,nome) VALUES (?,?)").run(churchSource,"ADVE");
  t.prepare("INSERT INTO igrejas(id,nome,logo_url) VALUES (?,?,?)").run(churchTarget,"ADVE","logo-production.png");
  const u=s.prepare("INSERT INTO usuarios(id,google_id,email,nome) VALUES (?,?,?,?)");
  u.run(userSource,"google-owner",owner,"Owner");
  t.prepare("INSERT INTO usuarios(id,google_id,email,nome) VALUES (?,?,?,?)").run(userTarget,"google-owner",owner,"Owner");
  s.prepare("INSERT INTO classes(id,igreja_id,nome,codigo_acesso) VALUES (?,?,?,?)").run("cls-1",churchSource,"Adultos","12345678");
  const p=s.prepare("INSERT INTO pessoas(id,user_id,igreja_id,classe_id,nome,email,perfil,status) VALUES (?,?,?,?,?,?,?,?)");
  p.run(personSource,userSource,churchSource,null,"Admin Preview",owner,"ADMIN","ATIVO");
  t.prepare("INSERT INTO pessoas(id,user_id,igreja_id,nome,email,perfil,status) VALUES (?,?,?,?,?,?,?)").run(personTarget,userTarget,churchTarget,"Admin Produção",owner,"PENDENTE","PENDENTE");
  for (let i=1;i<=4;i++) {
    u.run("user-student-"+i,"google-student-"+i,"student-"+i+"@example.test","Aluno "+i);
    p.run("person-student-"+i,"user-student-"+i,churchSource,"cls-1","Aluno "+i,"student-"+i+"@example.test","ALUNO","ATIVO");
  }
  s.prepare("INSERT INTO trimestres(id,igreja_id,numero,ano,tema) VALUES (?,?,?,?,?)").run("quarter-1",churchSource,4,2026,"Os Dons");
  s.prepare("INSERT INTO trimestres_classes(id,trimestre_id,classe_id,tema) VALUES (?,?,?,?)").run("tc-1","quarter-1","cls-1","Os Dons");
  const a=s.prepare("INSERT INTO aulas(id,trimestre_id,classe_id,numero,titulo,data,professor_id,imagem_path) VALUES (?,?,?,?,?,?,?,?)");
  for (let i=1;i<=6;i++) a.run("aula-"+i,"quarter-1","cls-1",i,"Aula "+i,"2026-12-"+String(i+1).padStart(2,"0"),personSource,"lesson-images/"+churchSource+"/aula-"+i+"/image.png");
  const pr=s.prepare("INSERT INTO apresentacoes_aula(id,aula_id,arquivo_path,arquivo_nome,enviado_por) VALUES (?,?,?,?,?)");
  for (let i=1;i<=2;i++) pr.run("pdf-"+i,"aula-"+i,"lesson-pdfs/"+churchSource+"/aula-"+i+"/material.pdf","material"+i+".pdf",personSource);
  s.prepare("INSERT INTO configuracoes_checkin(id,igreja_id,nome,latitude,longitude,raio_metros) VALUES (?,?,?,?,?,?)").run("checkin-1",churchSource,"ADVE",-23.6,-46.6,100);
  const pres=s.prepare("INSERT INTO presencas(id,igreja_id,pessoa_id,aula_id,data,tipo_registro,registrado_por) VALUES (?,?,?,?,?,?,?)");
  for(let i=1;i<=2;i++) pres.run("presence-"+i,churchSource,"person-student-"+i,"aula-"+i,"2026-12-"+String(i+1).padStart(2,"0"),"CHAMADA",personSource);
  const hash=createHash("sha256").update(sessionToken).digest("base64url");
  t.prepare("INSERT INTO sessoes(token_hash,usuario_id,expira_em) VALUES (?,?,?)").run(hash,userTarget,"2099-01-01T00:00:00.000Z");
}
function fixture() {
  const source=makeDb(),target=makeDb();
  const f={source,target};seed(f);
  const objects={};
  for(let i=1;i<=8;i++) objects["lesson-images/"+churchSource+"/aula-"+i+"/image.png"]=[i,2,3];
  const env={SOURCE_DB:adapter(source),DB:adapter(target),SOURCE_MEDIA:r2(objects),MEDIA:r2(),PLATFORM_OWNER_EMAIL:owner};
  const req=(method="GET",step,originHeader=origin)=>new Request(origin+"/api/recovery/import",{
    method,headers:{Cookie:"__Host-ebd_session="+sessionToken,Origin:originHeader,"X-Recovery-Action":"restore-preview-data","Content-Type":"application/json"},
    ...(method==="POST"?{body:JSON.stringify({step,confirmation:"RESTAURAR_PREVIEW"})}:{})
  });
  return {...f,env,req};
}
test("pré-voo não altera a produção e restauração preserva usuário, igreja, aulas e arquivos",async()=>{
  const f=fixture();
  try {
    const initial=await recoveryImport(f.req(),f.env);
    assert.equal(initial.status,200);
    const plan=await initial.json();assert.equal(plan.ready,true);
    assert.equal(plan.counts.find(x=>x.table==="aulas").source,6);
    assert.equal(f.target.prepare("SELECT count(*) AS n FROM aulas").get().n,0);
    const inserted=await recoveryImport(f.req("POST","data"),f.env);
    assert.equal(inserted.status,200,JSON.stringify(await inserted.clone().json()));
    const output=await inserted.json();assert.equal(output.result.counts.aulas,6);
    assert.equal(output.result.counts.usuarios,5);
    assert.equal(output.result.counts.pessoas,5);
    assert.equal(output.result.counts.apresentacoes_aula,2);
    assert.equal(output.result.counts.presencas,2);
    assert.equal(f.target.prepare("SELECT user_id FROM pessoas WHERE id=?").get(personTarget).user_id,userTarget);
    assert.equal(f.target.prepare("SELECT igreja_id FROM aulas a JOIN trimestres t ON t.id=a.trimestre_id LIMIT 1").get().igreja_id,churchTarget);
    assert.equal(f.target.prepare("SELECT logo_url FROM igrejas WHERE id=?").get(churchTarget).logo_url,"logo-production.png");
    assert.equal(f.target.prepare("SELECT registrado_por FROM presencas LIMIT 1").get().registrado_por,personTarget);
    assert.deepEqual(f.target.prepare("PRAGMA foreign_key_check").all(),[]);
    assert.equal((await recoveryImport(f.req("POST","data"),f.env)).status,200);
    const moved=await recoveryImport(f.req("POST","media"),f.env);
    assert.equal(moved.status,200,JSON.stringify(await moved.clone().json()));
    assert.equal((await moved.json()).result.copied,8);
    assert.equal((await recoveryImport(f.req("POST","media"),f.env)).status,200);
    assert.equal(f.env.MEDIA.objects.size,8);
  }finally{f.source.close();f.target.close();}
});
test("nega restauração com origem diferente e preserva produção",async()=>{
  const f=fixture();
  try{
    assert.equal((await recoveryImport(f.req("POST","data","https://invasor.invalid"),f.env)).status,403);
    assert.equal(f.target.prepare("SELECT count(*) AS n FROM aulas").get().n,0);
  }finally{f.source.close();f.target.close();}
});
