import { createClient } from "@supabase/supabase-js";

// Temporary type-compatible boundary for modules not yet migrated.
// No requests to Supabase or any external host are allowed.
export const supabase = createClient(window.location.origin, "migration-preview-disabled", {
  db: { schema: "ebd" },
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "ebd-d1-legacy-disabled" },
  global: { fetch: async () => new Response(JSON.stringify({message:"Funcionalidade ainda em migração para Cloudflare D1.",code:"NOT_MIGRATED"}), {status:503,headers:{"Content-Type":"application/json"}}) },
});
