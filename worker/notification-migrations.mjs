// Verificação idempotente e não destrutiva do esquema de notificações.
// O banco original (0010_push.sql) não incluía p256dh/auth, embora a API já os utilize.
// Adições via Worker permitem recuperar instalações já publicadas sem uma etapa manual de SQL.
const definitions = [
`CREATE TABLE IF NOT EXISTS notificacoes_preferencias (
 igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
 tipo TEXT NOT NULL, ativo INTEGER NOT NULL DEFAULT 1 CHECK(ativo IN (0,1)),
 atualizado_em TEXT NOT NULL, PRIMARY KEY (igreja_id,pessoa_id,tipo))`,
`CREATE TABLE IF NOT EXISTS notificacoes_configuracoes (
 igreja_id TEXT NOT NULL REFERENCES igrejas(id), tipo TEXT NOT NULL,
 ativo INTEGER NOT NULL DEFAULT 1 CHECK(ativo IN (0,1)),
 antecedencia_minutos INTEGER NOT NULL DEFAULT 30, titulo TEXT,
 mensagem TEXT, atualizado_em TEXT NOT NULL, PRIMARY KEY (igreja_id,tipo))`,
`CREATE TABLE IF NOT EXISTS notificacoes_automaticas (
 id TEXT PRIMARY KEY NOT NULL, igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 aula_id TEXT NOT NULL REFERENCES aulas(id), pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
 tipo TEXT NOT NULL, evento_em TEXT NOT NULL)`,
`CREATE TABLE IF NOT EXISTS notificacoes_campanhas (
 id TEXT PRIMARY KEY NOT NULL, igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 criado_por TEXT NOT NULL REFERENCES pessoas(id), titulo TEXT NOT NULL,
 mensagem TEXT NOT NULL, publico_tipo TEXT NOT NULL, publico_filtro TEXT,
 agendado_em TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'AGENDADA',
 total_destinatarios INTEGER NOT NULL DEFAULT 0, criado_em TEXT NOT NULL, enviado_em TEXT)`,
`CREATE TABLE IF NOT EXISTS notificacoes_campanha_destinatarios (
 campanha_id TEXT NOT NULL REFERENCES notificacoes_campanhas(id),
 pessoa_id TEXT NOT NULL REFERENCES pessoas(id), notificacao_id TEXT NOT NULL UNIQUE,
 PRIMARY KEY (campanha_id,pessoa_id))`,
`CREATE TABLE IF NOT EXISTS notificacoes_push_envios (
 id TEXT PRIMARY KEY NOT NULL, igreja_id TEXT NOT NULL REFERENCES igrejas(id),
 pessoa_id TEXT NOT NULL REFERENCES pessoas(id),
 notificacao_id TEXT NOT NULL, campanha_id TEXT, dispositivo_hash TEXT,
 status TEXT NOT NULL, codigo_http INTEGER, criado_em TEXT NOT NULL)`,
`CREATE INDEX IF NOT EXISTS idx_notificacoes_preferencias_pessoa
 ON notificacoes_preferencias(igreja_id,pessoa_id)`,
`CREATE INDEX IF NOT EXISTS idx_notificacoes_automaticas_evento
 ON notificacoes_automaticas(igreja_id,aula_id,pessoa_id,tipo)`,
`CREATE INDEX IF NOT EXISTS idx_notificacoes_campanhas_pendentes
 ON notificacoes_campanhas(status,agendado_em)`,
`CREATE INDEX IF NOT EXISTS idx_notificacoes_push_envios_resultado
 ON notificacoes_push_envios(igreja_id,status,criado_em)`
];

async function migrate(db) {
 const cols=await db.prepare("PRAGMA table_info(push_dispositivos)").all();
 if(!cols.results?.length)throw new Error("Push base não instalado: migração 0010 ausente");
 const found=new Set(cols.results.map(row=>row.name));
 for(const name of ["p256dh","auth"]){
  if(found.has(name))continue;
  try{await db.prepare("ALTER TABLE push_dispositivos ADD COLUMN "+name+" TEXT").run();}
  catch(e){
   // Dois Workers podem tentar atualizar simultaneamente.
   // Uma coluna criada pelo outro Worker significa sucesso.
   const verify=await db.prepare("PRAGMA table_info(push_dispositivos)").all();
   if(!verify.results.some(row=>row.name===name))throw e;
  }
 }
 for(const statement of definitions)await db.prepare(statement).run();
}

const ready=new WeakMap();
export function ensureNotificationSchema(env){
 if(!env.DB)throw new Error("DB indisponível");
 let promise=ready.get(env.DB);
 if(!promise){
  promise=migrate(env.DB).catch(error=>{
   ready.delete(env.DB);
   console.error("notification_schema_migration",error?.name,error?.message);
   throw error;
  });
  ready.set(env.DB,promise);
 }
 return promise;
}
