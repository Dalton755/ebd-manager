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
import { auth } from "./auth-preview.mjs";
const json = (data, status = 200) => Response.json(data, {
  status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }
});

export default {
  async scheduled(_event,env,ctx){ctx.waitUntil(dispatchPush(env));},
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/health") {
      if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
      if (!env.DB) return json({ environment: "preview", revision: "push-d1-v15", bible_api_configured: !!env.BIBLE_API_KEY, r2_binding_present: !!env.MEDIA, binding_present: false, d1_connected: false, migration_complete: false }, 503);
      try {
        const result = await env.DB.prepare("SELECT 1 AS ok").first();
        const connected = result?.ok === 1;
        return json({ environment: "preview", revision: "push-d1-v15", bible_api_configured: !!env.BIBLE_API_KEY, r2_binding_present: !!env.MEDIA, binding_present: true, d1_connected: connected, migration_complete: false }, connected ? 200 : 503);
      } catch {
        return json({ environment: "preview", revision: "push-d1-v15", bible_api_configured: !!env.BIBLE_API_KEY, r2_binding_present: !!env.MEDIA, binding_present: true, d1_connected: false, migration_complete: false }, 503);
      }
    }
    if (pathname.startsWith("/api/push/")) return pushApi(request,env);
    if (pathname.startsWith("/api/auth/")) return auth(request, env);
    if (pathname === "/api/class-access/join") return json({error:"Solicite autorização à sua igreja."},410);
    if (pathname.startsWith("/api/access/")) return access(request, env);
    if (pathname === "/api/bible/passage" || pathname === "/api/bible/status" || pathname === "/api/bible/metrics") return bible(request, env, ctx);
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
