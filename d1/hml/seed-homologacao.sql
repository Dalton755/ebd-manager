-- SOMENTE HOMOLOGAÇÃO. Dados 100% fictícios: uma igreja de teste, outra igreja (para provar o isolamento),
-- duas classes e o trimestre atual. Idempotente. A promoção da sua conta a ADMIN fica em promover-admin.sql.
INSERT OR IGNORE INTO igrejas(id,nome) VALUES ('00000000-0000-4000-8000-00000000a001','Igreja Homologação'),('00000000-0000-4000-8000-00000000a002','Outra Igreja (isolamento)');
INSERT OR IGNORE INTO classes(id,igreja_id,nome,codigo_acesso) VALUES
 ('00000000-0000-4000-8000-00000000c001','00000000-0000-4000-8000-00000000a001','Adultos','73100001'),
 ('00000000-0000-4000-8000-00000000c002','00000000-0000-4000-8000-00000000a001','Jovens','73100002'),
 ('00000000-0000-4000-8000-00000000c003','00000000-0000-4000-8000-00000000a002','Classe da outra igreja','73100003');
INSERT OR IGNORE INTO trimestres(id,igreja_id,numero,ano,tema,ativo) VALUES
 ('00000000-0000-4000-8000-00000000d001','00000000-0000-4000-8000-00000000a001',4,2026,'Homologação',1);
