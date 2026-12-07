import {contributionsApi,reconcileContributions} from "./contributions-preview.mjs";
import {campaignApi,dispatchCampaigns} from "./campaigns-preview.mjs";
import {dispatchReminders,reminderSettings} from "./reminders-preview.mjs";
import {pushApi,dispatchPush} from "./push-preview.mjs";
import {ensureNotificationSchema} from "./notification-migrations.mjs";
import { notifications } from "./notifications-preview.mjs";
import { dashboard } from "./dashboard-preview.mjs";
import { studentPortal } from "./student-portal-preview.mjs";
import { attendance } from "./attendance-preview.mjs";
import { bible } from "./bible-preview.mjs";
import { presentations } from "./presentations-preview.mjs";
import { lessonImages } from "./lesson-images-preview.mjs";
import { lessons } from "./lessons-preview.mjs";
import { people } from "./people-preview.mjs";
import { access } from "./access-preview.mjs";
import { classes } from "./classes-preview.mjs";
import { auth, getSession } from "./auth-preview.mjs";
const json = (data, status = 200) => Response.json(data, {
  status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
});

async function recoverPreview(request,env){
  const headers={"Cache-Control":"no-store","Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
  const user=await getSession(request,env);
  const owner=String(env.PLATFORM_OWNER_EMAIL||"").trim().toLowerCase();
  if(!user||!owner||String(user.email).toLowerCase()!==owner)return json({error:"forbidden"},403);
  if(request.method==="GET")return new Response('<meta name="viewport" content="width=device-width"><h1>Recuperar dados da ADVE</h1><p>Importar registros e arquivos do Preview sem alterar pagamentos.</p><form method="post"><button name="confirm" value="recover">Executar recuperação</button></form>',{headers});
  if(request.method!=="POST"||request.headers.get("Origin")!==new URL(request.url).origin)return json({error:"invalid_request"},403);
  if((await request.formData()).get("confirm")!=="recover")return json({error:"confirmation_required"},400);
  try{
    const source=env.SOURCE_DB,target=env.DB;
    const church="b14cd992-26c0-43ed-83c9-14c8ad000001";
    const rows=async(db,t)=>(await db.prepare("SELECT * FROM "+t).all()).results;
    const tables=["igrejas","congregacoes","classes","usuarios","pessoas","classe_alunos","trimestres","trimestres_classes","aulas","apresentacoes_aula","configuracoes_checkin","presencas"];
    const data={},dest={},statements=[],counts={};
    for(const t of tables){data[t]=await rows(source,t);dest[t]=await rows(target,t);counts[t]=0;}
    if(data.igrejas.length!==1||data.igrejas[0].id!==church||!dest.igrejas.some(x=>x.id===church))throw Error("church_mismatch");
    const uid=new Map(),pid=new Map();
    const insert=async(t,row)=>{
      const cols=(await target.prepare("PRAGMA table_info("+t+")").all()).results.map(x=>x.name);
      const keys=Object.keys(row).filter(k=>cols.includes(k));
      if(!keys.includes("id"))throw Error("missing_id");
      statements.push(target.prepare("INSERT INTO "+t+" ("+keys.join(",")+") VALUES ("+keys.map(()=>"?").join(",")+")").bind(...keys.map(k=>row[k])));
      counts[t]++;
    };
    const same=(a,b)=>String(a||"").toLowerCase()===String(b||"").toLowerCase();
    for(const u of data.usuarios){
      const matches=dest.usuarios.filter(x=>x.google_id===u.google_id||same(x.email,u.email)||x.id===u.id);
      if(matches.length){if(matches.length!==1||matches[0].google_id!==u.google_id||!same(matches[0].email,u.email))throw Error("user_conflict");uid.set(u.id,matches[0].id);}
      else{uid.set(u.id,u.id);await insert("usuarios",u);}
    }
    for(const t of ["congregacoes","classes"])for(const row of data[t]){if(row.igreja_id!==church)throw Error("church_scope");if(!dest[t].some(x=>x.id===row.id))await insert(t,row);}
    for(const p of data.pessoas){
      if(p.igreja_id!==church&&p.igreja_id!==null)throw Error("church_scope");
      const mapped=p.user_id?uid.get(p.user_id):null;
      if(p.user_id&&!mapped)throw Error("missing_user");
      const matches=dest.pessoas.filter(x=>x.id===p.id||same(x.email,p.email)||(mapped&&x.user_id===mapped));
      if(matches.length){const x=matches[0];if(matches.length!==1||!same(x.email,p.email)||x.user_id!==mapped||x.igreja_id!==p.igreja_id)throw Error("person_conflict");pid.set(p.id,x.id);}
      else{pid.set(p.id,p.id);await insert("pessoas",{...p,user_id:mapped});}
    }
    const personFields=["pessoa_id","professor_id","cancelada_por","enviado_por","publicada_por","registrado_por","validado_por"];
    for(const t of ["classe_alunos","trimestres","trimestres_classes","aulas","apresentacoes_aula","configuracoes_checkin","presencas"])for(const original of data[t]){
      const row={...original};
      if("igreja_id" in row&&row.igreja_id!==church)throw Error("church_scope");
      for(const k of personFields)if(row[k]){if(!pid.has(row[k]))throw Error("missing_person");row[k]=pid.get(row[k]);}
      const existing=dest[t].find(x=>x.id===row.id);
      if(existing){if(Object.keys(row).some(k=>k in existing&&existing[k]!==row[k]))throw Error("record_conflict_"+t);continue;}
      await insert(t,row);
    }
    let copied=0,skipped=0,cursor;
    do{const page=await env.SOURCE_MEDIA.list({limit:100,...(cursor?{cursor}:{})});
      for(const item of page.objects){const existing=await env.MEDIA.head(item.key);if(existing){if(existing.size!==item.size||existing.etag!==item.etag)throw Error("media_conflict");skipped++;continue;}const obj=await env.SOURCE_MEDIA.get(item.key);if(!obj)throw Error("media_missing");await env.MEDIA.put(item.key,obj.body,{httpMetadata:obj.httpMetadata,customMetadata:obj.customMetadata,onlyIf:{etagDoesNotMatch:"*"}});const check=await env.MEDIA.head(item.key);if(!check||check.size!==item.size||check.etag!==item.etag)throw Error("media_verification");copied++;}
      cursor=page.truncated?page.cursor:undefined;
    }while(cursor);
    if(statements.length)await target.batch(statements);
    return json({ok:true,inserted:counts,media:{copied,skipped},preserved_existing_church_and_users:true});
  }catch(e){console.error("recovery",e?.message);return json({error:"recovery_failed",detail:String(e?.message||"").match(/^(church_mismatch|church_scope|user_conflict|person_conflict|missing_user|missing_person|missing_id|record_conflict_[a-z_]+|media_conflict|media_missing|media_verification)$/)?.[0]||"database_or_storage_error"},409);}
}

async function recoveryReport(request,env){
  if(request.method!=="GET")return json({error:"method_not_allowed"},405);
  try {
    const user=await getSession(request,env);
    const owner=String(env.PLATFORM_OWNER_EMAIL||"").trim().toLowerCase();
    if(!user||!owner||String(user.email).toLowerCase()!==owner)return json({error:"forbidden"},403);
    if(!env.SOURCE_DB||!env.SOURCE_MEDIA||!env.MEDIA)return json({error:"missing_bindings"},503);
    const tables=["igrejas","congregacoes","classes","usuarios","pessoas","classe_alunos","trimestres","trimestres_classes","aulas","apresentacoes_aula","configuracoes_checkin","presencas"];
    const counts=[];
    for(const table of tables){
      const source=await env.SOURCE_DB.prepare("SELECT COUNT(*) AS n FROM "+table).first();
      const target=await env.DB.prepare("SELECT COUNT(*) AS n FROM "+table).first();
      counts.push({table,source:source.n,target:target.n});
    }
    const media=async bucket=>{let count=0,cursor;do{const page=await bucket.list({limit:1000,...(cursor?{cursor}:{})});count+=page.objects.length;cursor=page.truncated?page.cursor:undefined;}while(cursor);return count;};
    const sourceOwner=await env.SOURCE_DB.prepare("SELECT id FROM usuarios WHERE email=? COLLATE NOCASE").bind(user.email).first();
    return json({mode:"read_only",counts,media:{source:await media(env.SOURCE_MEDIA),target:await media(env.MEDIA)},owner_exists_in_source:!!sourceOwner});
  }catch(e){console.error("recovery report",e?.name);return json({error:"report_failed"},500);}
}

async function pushSetup(request,env){
 const headers={"Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer","Content-Security-Policy":"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
 const html=(body,status=200)=>new Response(body,{status,headers});
 if(request.method!=="GET")return html("Método inválido.",405);
 try{
  const user=await getSession(request,env);
  if(!user)return html('<meta charset="utf-8"><h1>Entre na conta administrativa</h1><p><a href="/login">Entrar no EBD Manager</a></p><p>Depois, abra novamente o link de configuração.</p>',401);
  const admin=await env.DB.prepare("SELECT p.id FROM pessoas p JOIN igrejas i ON i.id=p.igreja_id WHERE p.user_id=? AND p.perfil='ADMIN' AND p.status='ATIVO' AND p.ativo=1 AND i.ativa=1").bind(user.id).first();
  if(!admin)return html('<meta charset="utf-8"><h1>Acesso restrito ao administrador</h1>',403);
  if(env.PUSH_VAPID_JWK)return html('<meta charset="utf-8"><h1>Chave Push já configurada</h1><p>Não gere outra chave. Volte ao aplicativo e teste os avisos pelo sino.</p><a href="/">Voltar ao EBD Manager</a>');
  return html("<!doctype html><html lang=\"pt-BR\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Configuração local de avisos</title><style>body{font:16px system-ui;background:#f8fafc;color:#0f172a;max-width:640px;margin:30px auto;padding:20px}button{padding:14px;border:0;border-radius:10px;background:#1d4ed8;color:white;font-size:16px;margin:8px 0}textarea{width:100%;height:180px;font:13px monospace;box-sizing:border-box}p{line-height:1.6}</style><h1>Chave privada de avisos</h1><p>Gere uma chave apenas para este ambiente de homologação. A geração acontece neste navegador, sem enviar a chave a nenhum servidor.</p><p>Copie o JSON para o Secret <strong>PUSH_VAPID_JWK</strong> do Worker Cloudflare. Não compartilhe nem publique esta chave. Não gere outra após configurar, pois isso invalida os dispositivos anteriores.</p><button id=\"generate\">Gerar chave local</button><textarea id=\"key\" readonly hidden autocomplete=\"off\" spellcheck=\"false\"></textarea><button id=\"copy\" hidden>Copiar chave privada</button><p id=\"status\" role=\"status\"></p><script>const g=document.getElementById(\"generate\"),k=document.getElementById(\"key\"),c=document.getElementById(\"copy\"),s=document.getElementById(\"status\");g.onclick=async()=>{try{const pair=await crypto.subtle.generateKey({name:\"ECDSA\",namedCurve:\"P-256\"},true,[\"sign\",\"verify\"]);const j=await crypto.subtle.exportKey(\"jwk\",pair.privateKey);k.value=JSON.stringify(j);k.hidden=false;c.hidden=false;g.disabled=true;s.textContent=\"Chave gerada localmente.\"}catch{s.textContent=\"Não foi possível gerar a chave neste navegador.\"}};c.onclick=async()=>{try{await navigator.clipboard.writeText(k.value);s.textContent=\"Copiado. Cole diretamente no Secret da Cloudflare.\"}catch{k.focus();k.select();s.textContent=\"Selecione e copie manualmente.\"}};</script></html>");
 }catch{return html('<meta charset="utf-8"><h1>Não foi possível verificar a sessão administrativa.</h1><p>Abra novamente o aplicativo e tente outra vez.</p>',503);}
}

export default {
  async scheduled(_event,env,ctx){
    ctx.waitUntil(reconcileContributions(env).catch(e=>console.error("contributions",e?.name)));
    ctx.waitUntil((async()=>{
      try{await ensureNotificationSchema(env);}
      catch(e){console.error("notification_schema",e?.message);return;}
      try{await dispatchReminders(env);}
      catch(e){console.error("reminders",e?.message);}
      try{await dispatchCampaigns(env);}
      catch(e){console.error("campaigns",e?.name);}
      try{await dispatchPush(env);}
      catch(e){console.error("push_dispatch",e?.message);}
    })());
  },
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/health") {
      if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
      if (!env.DB) return json({ environment: "production", revision: "d1-production-v1", bible_api_configured: !!env.BIBLE_API_KEY, r2_binding_present: !!env.MEDIA, binding_present: false, d1_connected: false, migration_complete: false }, 503);
      try {
        const result = await env.DB.prepare("SELECT 1 AS ok").first();
        const connected = result?.ok === 1;
        const financeCols=await env.DB.prepare("PRAGMA table_info(platform_contributions)").all();
        const financeReady=financeCols.results.some(c=>c.name==="creation_state");
        const expected = ["0001_core.sql","0002_join_rate_limit.sql","0003_access_approvals.sql","0004_lessons.sql","0005_presentations.sql","0006_bible_cache.sql","0007_bible_metrics.sql","0008_attendance.sql","0009_notifications.sql","0010_push.sql","0011_contributions.sql","0012_contribution_operations.sql"];
        const migrations = await env.DB.prepare("SELECT name FROM d1_migrations").all();
        const applied = new Set(migrations.results.map(row=>row.name));
        const authTables = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('usuarios','sessoes')").all();
        const migrationComplete = connected && financeReady && expected.every(name=>applied.has(name)) && authTables.results.length===2;
        return json({ environment: "production", revision: "d1-production-v1", bible_api_configured: !!env.BIBLE_API_KEY, r2_binding_present: !!env.MEDIA, binding_present: true, d1_connected: connected, migration_complete: migrationComplete, contributions_schema_ready: financeReady, asaas_api_configured: !!env.ASAAS_API_KEY, asaas_webhook_configured: !!env.ASAAS_WEBHOOK_TOKEN, finance_owner_configured: !!(env.PLATFORM_OWNER_EMAIL||env.BIBLE_METRICS_ADMIN_EMAIL) }, connected ? 200 : 503);
      } catch {
        return json({ environment: "production", revision: "d1-production-v1", bible_api_configured: !!env.BIBLE_API_KEY, r2_binding_present: !!env.MEDIA, binding_present: true, d1_connected: false, migration_complete: false }, 503);
      }
    }
    if (pathname === "/api/recovery/run") return recoverPreview(request,env);
    if (pathname === "/api/recovery/report") return recoveryReport(request,env);
    if (pathname === "/api/contributions" || pathname.startsWith("/api/contributions/")) return contributionsApi(request,env);
    if (pathname === "/api/push/setup") return pushSetup(request,env);
    if (pathname.startsWith("/api/push/")) return pushApi(request,env);
    if (pathname.startsWith("/api/auth/")) return auth(request, env);
    if (pathname === "/api/class-access/join") return json({error:"Solicite autorização à sua igreja."},410);
    if (pathname.startsWith("/api/access/")) return access(request, env);
    if (pathname === "/api/bible/passage" || pathname === "/api/bible/status" || pathname === "/api/bible/metrics") return bible(request, env, ctx);
    if (pathname === "/api/reminder-settings") return reminderSettings(request,env);
    if (pathname === "/api/notification-campaigns") return campaignApi(request,env);
    if (pathname === "/api/notifications" || pathname.startsWith("/api/notifications/")) return notifications(request, env);
    if (pathname === "/api/dashboard/overview") return dashboard(request, env);
    if (pathname === "/api/student/overview") return studentPortal(request, env);
    if (pathname.startsWith("/api/attendance/")) return attendance(request, env);
    if (pathname.startsWith("/api/presentations/")) return presentations(request, env);
    if (pathname.startsWith("/api/lesson-images/")) return lessonImages(request, env);
    if (pathname.startsWith("/api/lessons/")) return lessons(request, env);
    if (pathname === "/api/people" || pathname.startsWith("/api/people/")) return people(request, env);
    if (pathname === "/api/classes" || pathname.startsWith("/api/classes/")) return classes(request, env);
    if (pathname === "/api" || pathname.startsWith("/api/")) return json({ error: "api_not_migrated" }, 404);
    return env.ASSETS.fetch(request);
  }
};
