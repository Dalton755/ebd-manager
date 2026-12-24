# Roteiros E2E locais (Missões 04 e 07)

Executados contra o Worker local (`wrangler dev --local`) com o D1 local de testes. Nunca apontam para produção.

- `m04.local.mjs`: ciclo de vida da Missão 04. A verificação da avaliação "próxima" foi atualizada para o comportamento aprovado na Missão 05 (sem botão de início antes da liberação e com o aviso "Não há nova tentativa disponível no momento."), sem reduzir a cobertura.
- `seed-m07.local.mjs`: gera o SQL de alunos fictícios **somente para o D1 local** (`node seed-m07.local.mjs <igreja_id> [saida.sql]`, depois `wrangler d1 execute DB --local --file saida.sql`).
- `m07.local.mjs`: inteligência pedagógica em desktop (1366×900) e celular (390×844): indicadores iguais à API, filtros na URL, exportações PDF/XLSX, classes, perfil individual, questões, ranking, privacidade do aluno, escopo do professor e ausência de rolagem horizontal.

Variáveis: `E2E_BASE` (padrão `http://localhost:8787`), `E2E_OUT` (capturas), `CHROME_PATH` (navegador) e `PW_CORE` (módulo `playwright-core`).
