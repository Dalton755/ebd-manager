import {contributionsApi,reconcileContributions} from "./contributions-preview.mjs";
import {campaignApi,dispatchCampaigns} from "./campaigns-preview.mjs";
import {dispatchReminders,reminderSettings} from "./reminders-preview.mjs";
import {pushApi,dispatchPush} from "./push-preview.mjs";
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
import { recoveryImport } from "./recovery-import.mjs";
const json = (data, status = 200) => Response.json(data, {
  status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
});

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
  async scheduled(_event,env,ctx){ctx.waitUntil(reconcileContributions(env).catch(e=>console.error("contributions",e?.name)));ctx.waitUntil((async()=>{try{await dispatchReminders(env);}catch(e){console.error("reminders",e?.message);}try{await dispatchCampaigns(env);}catch(e){console.error("campaigns",e?.name);}await dispatchPush(env);})());},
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
    if (pathname === "/api/recovery/report") return recoveryReport(request,env);
    if (pathname === "/api/recovery/import" || pathname === "/api/recovery/restore") return recoveryImport(request,env);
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
