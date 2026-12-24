import {contributionsApi,reconcileContributions} from "./contributions-preview.mjs";
import {campaignApi,dispatchCampaigns} from "./campaigns-preview.mjs";
import {dispatchReminders,reminderSettings} from "./reminders-preview.mjs";
import {pushApi,dispatchPush} from "./push-preview.mjs";
import { notifications } from "./notifications-preview.mjs";
import { assessments } from "./assessments-preview.mjs";
import { runAutomations } from "./assessment-automation.mjs";
import { maxBytes as importMaxBytes } from "./assessment-imports.mjs";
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
import { auth, getSession, authDiagnostics, authFailureReason } from "./auth-preview.mjs";
const json = (data, status = 200) => Response.json(data, {
  status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
});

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
    // Missão 08: motor de automações das avaliações, ligado somente onde AVALIACOES_AUTOMACOES="1" (homologação de avaliações).
    const automations=env.AVALIACOES_AUTOMACOES==="1";
    if(automations)ctx.waitUntil(runAutomations(env,{origem:"CRON",agendadaPara:new Date(_event.scheduledTime).toISOString()}).catch(e=>console.error("automacoes",e?.message)));
    // Homologação: continua sem lembretes de aulas, campanhas e cobranças (como antes da Missão 08).
    if(env.ENVIRONMENT==="hml")return;
    if(env.KERYGMA_REMINDERS&&new Date(_event.scheduledTime).getUTCMinutes()%5===0)ctx.waitUntil(env.KERYGMA_REMINDERS.run().then(stats=>console.log('kerygma reminders',JSON.stringify({sent:stats.sent,errors:stats.errors.length}))).catch(e=>console.error('kerygma scheduler',e?.name)));ctx.waitUntil(reconcileContributions(env).catch(e=>console.error("contributions",e?.name)));ctx.waitUntil((async()=>{try{await dispatchReminders(env);}catch(e){console.error("reminders",e?.message);}try{await dispatchCampaigns(env);}catch(e){console.error("campaigns",e?.name);}await dispatchPush(env);})());
  },
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/health") {
      if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
      if (!env.DB) return json({ environment: "preview", revision: "avaliacoes-m08", bible_api_configured: !!env.BIBLE_API_KEY, r2_binding_present: !!env.MEDIA, binding_present: false, d1_connected: false, migration_complete: false }, 503);
      try {
        const result = await env.DB.prepare("SELECT 1 AS ok").first();
        const connected = result?.ok === 1;
        const financeCols=await env.DB.prepare("PRAGMA table_info(platform_contributions)").all();
        const financeReady=financeCols.results.some(c=>c.name==="creation_state");
        let authStatus, assessmentTables;
        try { authStatus = await authDiagnostics(request, env); } catch (e) { authStatus = { error: e?.name ?? "Error" }; }
        try { assessmentTables = (await env.DB.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name LIKE 'avaliac%'").first())?.n ?? 0; } catch { assessmentTables = null; }
        let automations = null;
        try { const last = await env.DB.prepare("SELECT iniciada_em,status,duracao_ms,atraso_ms FROM automacao_execucoes WHERE status<>'IGNORADA' ORDER BY iniciada_em DESC LIMIT 1").first(); automations = { habilitadas: env.AVALIACOES_AUTOMACOES === "1", push_configurado: !!env.PUSH_VAPID_JWK, ultima_execucao: last ?? null }; } catch { automations = { habilitadas: env.AVALIACOES_AUTOMACOES === "1", push_configurado: !!env.PUSH_VAPID_JWK, ultima_execucao: null }; }
        return json({ environment: "preview", revision: "avaliacoes-m08", auth: authStatus, assessment_tables: assessmentTables, automacoes: automations, bible_api_configured: !!env.BIBLE_API_KEY, r2_binding_present: !!env.MEDIA, import_max_bytes: importMaxBytes(env), binding_present: true, d1_connected: connected, migration_complete: false, contributions_schema_ready: financeReady, asaas_api_configured: !!env.ASAAS_API_KEY, asaas_webhook_configured: !!env.ASAAS_WEBHOOK_TOKEN, finance_owner_configured: !!(env.PLATFORM_OWNER_EMAIL||env.BIBLE_METRICS_ADMIN_EMAIL) }, connected ? 200 : 503);
      } catch (e) {
        return json({ environment: "preview", revision: "avaliacoes-m08", bible_api_configured: !!env.BIBLE_API_KEY, r2_binding_present: !!env.MEDIA, binding_present: true, d1_connected: false, d1_error: authFailureReason(e), migration_complete: false }, 503);
      }
    }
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
    if (pathname === "/api/avaliacoes" || pathname.startsWith("/api/avaliacoes/")) return assessments(request, env);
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
