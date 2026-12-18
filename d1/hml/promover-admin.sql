-- SOMENTE HOMOLOGAÇÃO. Rode depois do primeiro login com Google; o workflow troca SEU_EMAIL pelo e-mail informado.
-- Torna a conta ADMIN da Igreja Homologação, se ainda não tiver vínculo. Idempotente.
INSERT OR IGNORE INTO pessoas(id,user_id,igreja_id,nome,email,perfil,status)
 SELECT (SELECT substr(h,1,8)||'-'||substr(h,9,4)||'-4'||substr(h,14,3)||'-8'||substr(h,18,3)||'-'||substr(h,21,12) FROM (SELECT lower(hex(randomblob(16))) AS h)),u.id,'00000000-0000-4000-8000-00000000a001',u.nome,u.email,'ADMIN','ATIVO'
 FROM usuarios u WHERE u.email='SEU_EMAIL' COLLATE NOCASE
 AND NOT EXISTS (SELECT 1 FROM pessoas p WHERE p.user_id=u.id);
