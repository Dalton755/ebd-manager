-- SOMENTE HOMOLOGAÇÃO (Missão 08.2.1 da Igreja ADVE): dados 100% sintéticos, sem nenhum dado de produção.
-- Idempotente (INSERT OR IGNORE). As datas das aulas são relativas ao dia da carga.
-- Duas igrejas: a da ADVE (ADVE_IGREJA_ID=igreja-hml-adve) e outra, para provar o bloqueio entre igrejas.
INSERT OR IGNORE INTO igrejas (id, nome, sigla, ativa) VALUES
  ('igreja-hml-adve', 'Igreja ADVE — homologação', 'ADVE-HML', 1),
  ('igreja-hml-outra', 'Outra Igreja — homologação', 'OUT-HML', 1);

INSERT OR IGNORE INTO classes (id, igreja_id, nome, descricao, codigo_acesso, ativa) VALUES
  ('classe-hml-jovens', 'igreja-hml-adve', 'Jovens (sintética)', 'Classe fictícia de homologação', '90000001', 1),
  ('classe-hml-adultos', 'igreja-hml-adve', 'Adultos (sintética)', 'Classe fictícia de homologação', '90000002', 1),
  ('classe-hml-outra', 'igreja-hml-outra', 'Classe da outra igreja', 'Não pode aparecer para a ADVE', '90000003', 1);

INSERT OR IGNORE INTO pessoas (id, user_id, igreja_id, classe_id, nome, email, perfil, status) VALUES
  ('pessoa-hml-prof-1', NULL, 'igreja-hml-adve', NULL, 'Professora Fictícia Lima', 'professora.ficticia@exemplo.invalid', 'PROFESSOR', 'ATIVO'),
  ('pessoa-hml-prof-2', NULL, 'igreja-hml-adve', NULL, 'Professor Inventado Souza', 'professor.inventado@exemplo.invalid', 'PROFESSOR', 'ATIVO'),
  ('pessoa-hml-aluno-1', NULL, 'igreja-hml-adve', 'classe-hml-jovens', 'Aluno Sintético Um', 'aluno1@exemplo.invalid', 'ALUNO', 'ATIVO'),
  ('pessoa-hml-aluno-2', NULL, 'igreja-hml-adve', 'classe-hml-jovens', 'Aluna Sintética Dois', 'aluno2@exemplo.invalid', 'ALUNO', 'ATIVO'),
  ('pessoa-hml-aluno-3', NULL, 'igreja-hml-adve', 'classe-hml-adultos', 'Aluno Sintético Três', 'aluno3@exemplo.invalid', 'ALUNO', 'ATIVO'),
  ('pessoa-hml-outra-1', NULL, 'igreja-hml-outra', 'classe-hml-outra', 'Pessoa da Outra Igreja', 'outra@exemplo.invalid', 'ALUNO', 'ATIVO');

INSERT OR IGNORE INTO classe_alunos (id, igreja_id, classe_id, pessoa_id) VALUES
  ('ca-hml-1', 'igreja-hml-adve', 'classe-hml-jovens', 'pessoa-hml-aluno-1'),
  ('ca-hml-2', 'igreja-hml-adve', 'classe-hml-jovens', 'pessoa-hml-aluno-2'),
  ('ca-hml-3', 'igreja-hml-adve', 'classe-hml-adultos', 'pessoa-hml-aluno-3'),
  ('ca-hml-4', 'igreja-hml-outra', 'classe-hml-outra', 'pessoa-hml-outra-1');

INSERT OR IGNORE INTO trimestres (id, igreja_id, numero, ano, tema, ativo) VALUES
  ('tri-hml-adve', 'igreja-hml-adve', 4, 2026, 'Fé que permanece (sintético)', 1),
  ('tri-hml-outra', 'igreja-hml-outra', 4, 2026, 'Tema da outra igreja', 1);
INSERT OR IGNORE INTO trimestres_classes (id, trimestre_id, classe_id, tema) VALUES
  ('tc-hml-jovens', 'tri-hml-adve', 'classe-hml-jovens', 'Jovens firmes na fé (sintético)');

INSERT OR IGNORE INTO aulas (id, trimestre_id, classe_id, numero, titulo, data, hora_inicio, hora_fim, professor_id, link_drive) VALUES
  ('aula-hml-j1', 'tri-hml-adve', 'classe-hml-jovens', 1, 'A fé que salva (sintética)', date('now', '-14 days'), '09:00', '10:00', 'pessoa-hml-prof-1', 'https://exemplo.invalid/material/aula-1'),
  ('aula-hml-j2', 'tri-hml-adve', 'classe-hml-jovens', 2, 'A fé que obedece (sintética)', date('now', '-7 days'), '09:00', '10:00', 'pessoa-hml-prof-1', NULL),
  ('aula-hml-j3', 'tri-hml-adve', 'classe-hml-jovens', 3, 'A fé que persevera (sintética)', date('now', '+3 days'), '09:00', '10:00', 'pessoa-hml-prof-1', 'https://exemplo.invalid/material/aula-3'),
  ('aula-hml-a1', 'tri-hml-adve', 'classe-hml-adultos', 1, 'Família e fé (sintética)', date('now', '-7 days'), '09:00', '10:15', 'pessoa-hml-prof-2', NULL),
  ('aula-hml-a2', 'tri-hml-adve', 'classe-hml-adultos', 2, 'Trabalho e fé (sintética)', date('now', '+3 days'), '09:00', '10:15', 'pessoa-hml-prof-2', NULL),
  ('aula-hml-o1', 'tri-hml-outra', 'classe-hml-outra', 1, 'Aula da outra igreja', date('now', '+3 days'), '09:00', '10:00', NULL, NULL);

INSERT OR IGNORE INTO presencas (id, igreja_id, pessoa_id, aula_id, data, tipo_registro, status_validacao) VALUES
  ('pr-hml-1', 'igreja-hml-adve', 'pessoa-hml-aluno-1', 'aula-hml-j1', date('now', '-14 days'), 'CHAMADA', 'VALIDADO'),
  ('pr-hml-2', 'igreja-hml-adve', 'pessoa-hml-aluno-2', 'aula-hml-j1', date('now', '-14 days'), 'CHAMADA', 'VALIDADO'),
  ('pr-hml-3', 'igreja-hml-adve', 'pessoa-hml-aluno-2', 'aula-hml-j2', date('now', '-7 days'), 'CHAMADA', 'VALIDADO'),
  ('pr-hml-4', 'igreja-hml-adve', 'pessoa-hml-aluno-3', 'aula-hml-a1', date('now', '-7 days'), 'CHAMADA', 'VALIDADO');
