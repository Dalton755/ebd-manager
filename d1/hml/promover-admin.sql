-- SOMENTE HOMOLOGAÇÃO. O workflow troca SEU_EMAIL (secret EBD_HML_ADMIN_EMAIL) e IGREJA_ALVO antes de executar.
-- Vincula a conta Google indicada como ADMIN ativo da igreja alvo. Idempotente; não altera outras contas.
-- 1) Conta já tem pessoa: ajusta somente o próprio registro.
UPDATE pessoas SET igreja_id='IGREJA_ALVO', classe_id=NULL, perfil='ADMIN', status='ATIVO', ativo=1
 WHERE user_id IN (SELECT id FROM usuarios WHERE email='SEU_EMAIL' COLLATE NOCASE)
   AND EXISTS (SELECT 1 FROM igrejas WHERE id='IGREJA_ALVO' AND ativa=1);
-- 2) Conta ainda sem pessoa: cria o vínculo.
INSERT OR IGNORE INTO pessoas(id,user_id,igreja_id,nome,email,perfil,status)
 SELECT (SELECT substr(h,1,8)||'-'||substr(h,9,4)||'-4'||substr(h,14,3)||'-8'||substr(h,18,3)||'-'||substr(h,21,12) FROM (SELECT lower(hex(randomblob(16))) AS h)),
        u.id,'IGREJA_ALVO',u.nome,u.email,'ADMIN','ATIVO'
 FROM usuarios u WHERE u.email='SEU_EMAIL' COLLATE NOCASE
  AND EXISTS (SELECT 1 FROM igrejas WHERE id='IGREJA_ALVO' AND ativa=1)
  AND NOT EXISTS (SELECT 1 FROM pessoas p WHERE p.user_id=u.id);
-- 3) Pedidos de acesso pendentes dessa conta passam a aprovados (registro preservado).
UPDATE autorizacoes_acesso SET status='APROVADO', decidido_em=strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE status='PENDENTE' AND usuario_id IN (SELECT id FROM usuarios WHERE email='SEU_EMAIL' COLLATE NOCASE);
