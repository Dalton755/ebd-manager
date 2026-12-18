-- SOMENTE HOMOLOGAÇÃO. Rode DEPOIS do primeiro login com Google, trocando SEU_EMAIL pelo e-mail usado no login.
-- Cria uma igreja de teste, duas classes, o trimestre atual e torna a sua conta ADMIN dessa igreja. Idempotente.
INSERT OR IGNORE INTO igrejas(id,nome) VALUES ('0000000000000000000000000000a001','Igreja Homologação');
INSERT OR IGNORE INTO classes(id,igreja_id,nome,codigo_acesso) VALUES
 ('0000000000000000000000000000c001','0000000000000000000000000000a001','Adultos','90000001'),
 ('0000000000000000000000000000c002','0000000000000000000000000000a001','Jovens','90000002');
INSERT OR IGNORE INTO trimestres(id,igreja_id,numero,ano,tema,ativo) VALUES
 ('0000000000000000000000000000d001','0000000000000000000000000000a001',4,2026,'Homologação',1);
INSERT OR IGNORE INTO pessoas(id,user_id,igreja_id,nome,email,perfil,status)
 SELECT lower(hex(randomblob(16))),u.id,'0000000000000000000000000000a001',u.nome,u.email,'ADMIN','ATIVO'
 FROM usuarios u WHERE u.email='SEU_EMAIL' COLLATE NOCASE;
