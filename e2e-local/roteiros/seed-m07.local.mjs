// Alunos fictícios SOMENTE no D1 local de testes (wrangler --local), com sessões para responder pela API.
import { writeFileSync } from "node:fs";
const tok = n => (n + "T".repeat(43)).slice(0, 43);
const b64url = b => Buffer.from(b).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const digest = async s => b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));
const IG = process.argv[2];
const C1 = "00000000-0000-4000-8000-000000000011", C2 = "00000000-0000-4000-8000-000000000012";
const names = [["Ana Beatriz", C1], ["Bruno Costa", C1], ["Carla Dias", C1], ["Daniel Lima", C1], ["Elisa Rocha", C2], ["Felipe Souza", C2], ["Gabriela Melo", C2], ["Heitor Nunes", C2]];
let sql = "";
for (let i = 0; i < names.length; i++) {
  const key = "e2e7a" + i, uid = "u-" + key, pid = "00000000-0000-4000-8000-0000007a000" + i;
  sql += `INSERT OR IGNORE INTO usuarios(id,email,nome,ativo) VALUES ('${uid}','${key}@exemplo.test','${names[i][0]}',1);\n`;
  sql += `INSERT OR IGNORE INTO sessoes(id,usuario_id,token_hash,expira_em) VALUES ('s-${key}','${uid}','${await digest(tok(key))}','2999-01-01T00:00:00.000Z');\n`;
  sql += `INSERT OR IGNORE INTO pessoas(id,user_id,igreja_id,classe_id,nome,email,perfil,status) VALUES ('${pid}','${uid}','${IG}','${names[i][1]}','${names[i][0]}','${key}@exemplo.test','ALUNO','ATIVO');\n`;
}
writeFileSync(process.argv[3] ?? "/tmp/e2e/m07/seed.sql", sql);
console.log("ok", names.length);
