const DEFAULT_ORIGIN = "https://ebd-manager-d1-preview.rochadalton00.workers.dev";
// A homologação na conta Preview informa o próprio endereço em APP_ORIGIN (variável do wrangler, não secreta).
export const originOf = env => typeof env?.APP_ORIGIN === "string" && /^https:\/\/[a-z0-9.-]+$/.test(env.APP_ORIGIN) ? env.APP_ORIGIN : DEFAULT_ORIGIN;
const SESSION = "__Host-ebd_session";
const OAUTH = "__Host-ebd_oauth";
const DAY = 86400;
const json = (body, status = 200, headers = {}) => Response.json(body, {status, headers: {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff", ...headers}});
const cookie = (name, value, age) => name+"="+value+"; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age="+age;
const readCookie = (req,name) => (req.headers.get("Cookie") || "").split(";").map(s=>s.trim()).find(s=>s.startsWith(name+"="))?.slice(name.length+1) || "";
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const random = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const digest = async str => b64url(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(str))));
const redirect = (location,cookies=[]) => {const headers=new Headers({"Location":location,"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}); for(const c of cookies) headers.append("Set-Cookie",c); return new Response(null,{status:303,headers});};
export async function getSession(req,env) {
  const token=readCookie(req,SESSION);
  if(!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return env.DB.prepare("SELECT u.id,u.email,u.nome,u.foto_url,u.created_at FROM sessoes s JOIN usuarios u ON u.id=s.usuario_id WHERE s.token_hash=? AND s.expira_em>? AND u.ativo=1").bind(await digest(token),new Date().toISOString()).first();
}
const AUTH_COLUMNS={usuarios:["id","google_id","email","nome","foto_url","ativo","ultimo_acesso"],sessoes:["id","usuario_id","token_hash","expira_em"],pessoas:["id","user_id","igreja_id","classe_id","nome","email","telefone","perfil","status","ativo","senha_temporaria","criado_em"]};
// Diagnóstico do esquema e da configuração de login, sem valores de secrets nem dados pessoais.
export async function authDiagnostics(req,env){
  const ORIGIN=originOf(env);
  const out={oauth_origin:ORIGIN,request_origin_matches:new URL(req.url).origin===ORIGIN,google_client_id_configured:!!env.GOOGLE_CLIENT_ID,google_client_secret_configured:!!env.GOOGLE_CLIENT_SECRET,tables:{},missing_columns:{},google_id_unique:false,schema_ready:false};
  for(const [table,cols] of Object.entries(AUTH_COLUMNS)){
    const info=(await env.DB.prepare("PRAGMA table_info("+table+")").all()).results;
    out.tables[table]=info.length>0;
    const names=new Set(info.map(c=>c.name));
    const missing=cols.filter(c=>!names.has(c));
    if(info.length&&missing.length)out.missing_columns[table]=missing;
    const required=info.filter(c=>c.notnull&&c.dflt_value===null&&!c.pk&&!cols.includes(c.name)).map(c=>c.name);
    if(required.length)out.missing_columns[table+"_required_extra"]=required;
  }
  if(out.tables.usuarios){
    const idx=(await env.DB.prepare("PRAGMA index_list(usuarios)").all()).results.filter(i=>i.unique);
    for(const i of idx){const c=(await env.DB.prepare("PRAGMA index_info("+JSON.stringify(i.name)+")").all()).results;if(c.length===1&&c[0].name==="google_id")out.google_id_unique=true;}
  }
  out.schema_ready=Object.values(out.tables).every(Boolean)&&!Object.keys(out.missing_columns).length&&out.google_id_unique;
  return out;
}
// Classifica a falha para diagnóstico sem expor dados: apenas nomes de tabela/coluna do esquema, nunca valores.
export function authFailureReason(e){
  const m=String(e?.message??"");
  const table=m.match(/no such table:\s*([A-Za-z0-9_]+)/i);if(table)return "missing_table:"+table[1];
  const column=m.match(/no such column:\s*([A-Za-z0-9_.]+)/i);if(column)return "missing_column:"+column[1];
  if(/ON CONFLICT clause does not match/i.test(m))return "missing_unique_index";
  if(/NOT NULL constraint failed:\s*([A-Za-z0-9_.]+)/i.test(m))return "not_null:"+m.match(/NOT NULL constraint failed:\s*([A-Za-z0-9_.]+)/i)[1];
  if(/UNIQUE constraint failed/i.test(m))return "unique_constraint";
  if(/FOREIGN KEY|foreign key mismatch/i.test(m))return "foreign_key";
  if(/D1_|SQLITE|database/i.test(m))return "d1_error";
  if(e?.name==="TypeError"&&/fetch|network|connect/i.test(m))return "network";
  return "unexpected";
}
export async function auth(req,env) {
  const ORIGIN=originOf(env), CALLBACK=ORIGIN+"/api/auth/google-callback";
  const url=new URL(req.url);
  if(url.origin!==ORIGIN) return json({error:"invalid_origin"},403);
  if(!env.DB) return json({error:"database_unavailable"},503);
  let stage="route";
  try {
    if(url.pathname==="/api/auth/session" && req.method==="GET") {
      stage="session_lookup";
      const user=await getSession(req,env);
      return json({authenticated:!!user,user:user||null});
    }
    if(url.pathname==="/api/auth/profile" && req.method==="GET") {
      stage="session_lookup";
      const user=await getSession(req,env);
      if(!user) return json({error:"not_authenticated"},401);
      stage="profile_lookup";
      const pessoa=await env.DB.prepare("SELECT id,igreja_id,classe_id,nome,email,telefone,perfil,status,ativo,senha_temporaria,criado_em FROM pessoas WHERE user_id=?").bind(user.id).first();
      const igreja=pessoa?.igreja_id ? await env.DB.prepare("SELECT id,nome,logo_url,modo_demo,demo_expira_em,ativa FROM igrejas WHERE id=?").bind(pessoa.igreja_id).first() : null;
      if(pessoa && (pessoa.ativo!==1 || (pessoa.igreja_id && igreja?.ativa!==1))) pessoa.status="BLOQUEADO";
      return json({user,pessoa:pessoa?{...pessoa,ativo:pessoa.ativo===1,senha_temporaria:pessoa.senha_temporaria===1}:null,igreja:igreja?{...igreja,modo_demo:igreja.modo_demo===1}:null});
    }
    if(url.pathname==="/api/auth/logout" && req.method==="POST") {
      if(req.headers.get("Origin")!==ORIGIN) return json({error:"invalid_origin"},403);
      const token=readCookie(req,SESSION);
      if(/^[A-Za-z0-9_-]{43}$/.test(token)) await env.DB.prepare("DELETE FROM sessoes WHERE token_hash=?").bind(await digest(token)).run();
      return json({success:true},200,{"Set-Cookie":cookie(SESSION,"",0)});
    }
    if(req.method!=="GET") return json({error:"method_not_allowed"},405);
    if(url.pathname!=="/api/auth/google" && url.pathname!=="/api/auth/google-callback") return json({error:"not_found"},404);
    if(!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return json({error:"google_not_configured"},503);
    if(url.pathname==="/api/auth/google") {
      const state=random(), verifier=random();
      const params=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:CALLBACK,response_type:"code",scope:"openid email profile",state,code_challenge:await digest(verifier),code_challenge_method:"S256",prompt:"select_account"});
      return redirect("https://accounts.google.com/o/oauth2/v2/auth?"+params,[cookie(OAUTH,state+"."+verifier,600)]);
    }
    const fail=(error,status=400)=>json({error},status,{"Set-Cookie":cookie(OAUTH,"",0)});
    const [state,verifier]=readCookie(req,OAUTH).split(".");
    if(!state || !verifier || url.searchParams.get("state")!==state) return fail("invalid_oauth_state");
    const code=url.searchParams.get("code");
    if(!code || url.searchParams.has("error")) return fail("google_login_cancelled");
    stage="google_token_exchange";
    const exchange=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({code,client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,redirect_uri:CALLBACK,grant_type:"authorization_code",code_verifier:verifier})});
    if(!exchange.ok) {
      const detail=await exchange.json().catch(()=>({}));
      const allowed=["invalid_client","invalid_grant","invalid_request","unauthorized_client","redirect_uri_mismatch","unsupported_grant_type","access_denied","temporarily_unavailable"];
      const reason=allowed.includes(detail?.error)?detail.error:"unknown";
      console.warn("Google OAuth token exchange failed",{status:exchange.status,reason});
      return json({error:"google_token_exchange_failed",reason,provider_status:exchange.status},502,{"Set-Cookie":cookie(OAUTH,"",0)});
    }
    const tokens=await exchange.json();
    if(typeof tokens.access_token!=="string") return fail("google_token_missing",502);
    stage="google_userinfo";
    const info=await fetch("https://openidconnect.googleapis.com/v1/userinfo",{headers:{Authorization:"Bearer "+tokens.access_token}});
    if(!info.ok) return fail("google_userinfo_failed",502);
    const profile=await info.json();
    if(typeof profile.sub!=="string" || typeof profile.email!=="string" || profile.email_verified!==true) return fail("google_email_not_verified",403);
    const email=profile.email.trim().toLowerCase();
    stage="user_lookup";
    let user=await env.DB.prepare("SELECT id,ativo FROM usuarios WHERE google_id=?").bind(profile.sub).first();
    if(!user) {
      const existing=await env.DB.prepare("SELECT id FROM usuarios WHERE email=?").bind(email).first();
      if(existing) return fail("account_requires_manual_link",409);
      stage="user_create";
      const id=crypto.randomUUID();
      await env.DB.prepare("INSERT INTO usuarios (id,google_id,email,nome,foto_url,ativo,ultimo_acesso) VALUES (?,?,?,?,?,1,?) ON CONFLICT(google_id) DO NOTHING").bind(id,profile.sub,email,String(profile.name||email).slice(0,200),typeof profile.picture==="string"?profile.picture:null,new Date().toISOString()).run();
      user=await env.DB.prepare("SELECT id,ativo FROM usuarios WHERE google_id=?").bind(profile.sub).first();
    }
    if(!user || user.ativo!==1) return fail("account_disabled",403);
    stage="session_create";
    const now=new Date().toISOString(), expires=new Date(Date.now()+DAY*1000*7).toISOString();
    const token=random();
    const ops=[env.DB.prepare("UPDATE usuarios SET ultimo_acesso=? WHERE id=?").bind(now,user.id),env.DB.prepare("INSERT INTO sessoes (id,usuario_id,token_hash,expira_em) VALUES (?,?,?,?)").bind(crypto.randomUUID(),user.id,await digest(token),expires)];
    const previous=readCookie(req,SESSION);
    if(/^[A-Za-z0-9_-]{43}$/.test(previous)) ops.push(env.DB.prepare("DELETE FROM sessoes WHERE token_hash=?").bind(await digest(previous)));
    await env.DB.batch(ops);
    return redirect(ORIGIN+"/login",[cookie(OAUTH,"",0),cookie(SESSION,token,DAY*7)]);
  } catch(e) {
    // Diagnóstico seguro: etapa e categoria do erro, sem tokens, e-mails ou valores de secrets.
    const reason=authFailureReason(e);
    console.error("auth_unavailable",JSON.stringify({stage,reason,name:e?.name??"Error"}));
    return json({error:"auth_unavailable",stage,reason},503);
  }
}
