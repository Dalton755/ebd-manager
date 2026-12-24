# Relatório da Missão 06: motor de correção, notas e resultados

Branch: `feat/avaliacoes-missao-06` (criada a partir de `feat/avaliacoes-missao-05`, commit `89b8c87`).
Publicação: somente na homologação de avaliações (`ebd-manager-avaliacoes-hml`). Nada foi alterado em `main`, no Worker ou banco de produção, nas credenciais, nas integrações da ADVE ou em registros históricos. A Missão 07 não foi iniciada.

## 1. Funcionalidades entregues

**Correção automática (servidor)**
- Corrige escolha única, múltipla escolha (integral ou proporcional), verdadeiro ou falso e lacunas.
- Usa exclusivamente o gabarito do snapshot imutável publicado (`avaliacao_versoes`).
- Roda logo após a entrega, na expiração automática e, como rede de segurança, a cada requisição (como os agendamentos da Missão 04). Também vale para tentativas entregues antes desta missão.
- É idempotente: cada par (tentativa, questão) é único, e as gravações usam `INSERT OR IGNORE`. Requisições simultâneas não duplicam itens nem histórico.
- Discursivas nunca recebem correção automática. Discursivas respondidas ficam "aguardando correção"; em branco recebem zero.

**Central de correção** (PROFESSOR, ADMIN e SUPERINTENDENTE)
- Indicadores: entregues, correções pendentes, corrigidas, resultados divulgados, aprovados, abaixo da nota mínima e média de aproveitamento.
- Filtros: avaliação, classe, aluno, período e situação.
- A tela de correção mostra:
  - avaliação, classe e aluno;
  - enunciado e resposta apresentada (com as alternativas corretas marcadas);
  - resposta esperada, critérios e explicação;
  - referências bíblicas clicáveis (leitor bíblico existente);
  - pontuação máxima e atribuída, e feedback individual.
- Navegação: chips por questão, questão anterior e próxima, aluno anterior e próximo, e "Próximo pendente", tudo sem voltar à tela inicial.
- Correção parcial: cada questão é salva separadamente (inclusive só o feedback), então dá para parar e continuar depois. Alterações não salvas aparecem marcadas no chip da questão.

**Motor de notas**
- Calcula: pontuação máxima, pontuação obtida, aproveitamento (%), nota final, acertos, erros, não respondidas, parcialmente corretas, pendentes, anuladas e situação de aprovação.
- Respeita a nota mínima.
- Com questão pendente, a nota é "provisória": não aparece ao aluno, não define aprovação e o resultado fica `PARCIAL`.
- Múltiplas tentativas: todas ficam preservadas, cada uma com seus totais.
- Nova política de nota `politica_nota` (maior nota, padrão; última tentativa; média), configurável no formulário quando há mais de uma tentativa.

**Divulgação**
- Três modos:
  - automática após a correção completa;
  - manual ("Divulgar agora" e "Ocultar resultados");
  - agendada (data e hora no fuso da igreja, ou o encerramento, se nenhum horário for informado).
- Avaliações antigas herdam o modo da "forma de exibição" já configurada: Imediata vira automática, Manual continua manual e Após o encerramento vira agendada no encerramento.
- Controles independentes de exibição: nota e desempenho por questão, respostas do aluno, gabarito, feedback, explicações, referências bíblicas e situação de aprovação.
- Proteção do gabarito:
  - a visibilidade é decidida no servidor a cada requisição, então nenhum dado é enviado antes da divulgação, nem por acesso direto à API;
  - gabarito e explicações só aparecem depois do encerramento da avaliação, mesmo com divulgação automática, para não favorecer quem ainda fará a prova.

**Área de resultados do aluno**
- Lista "Meus resultados" e página da avaliação.
- Quando autorizado, mostra: nota, aproveitamento, situação, desempenho por questão, corretas e incorretas, feedback, explicações, referências e histórico de tentativas.
- Linguagem pedagógica e respeitosa.
- Antes da divulgação, mostra apenas "Em correção" ou "Aguardando divulgação" (com a data prevista, quando agendada).
- O aluno só acessa os próprios dados.

**Revisão e anulação**
- Revisão de qualquer correção concluída. Alterar a nota exige justificativa (10 a 1000 caracteres).
- Anulação com duas políticas: pontuação integral para todos os participantes, ou desconsiderar a questão com recálculo proporcional.
- Antes de confirmar, uma simulação mostra média antes e depois, aprovados antes e depois, quem muda de situação e o impacto por aluno.
- Confirmar exige justificativa e confirmação explícita.
- A anulação é registrada à parte (tabela imutável). O gabarito publicado, as respostas originais e as correções anteriores (histórico) permanecem intactos.

**Interface**
- Novas telas: Central de correção, Correção da tentativa, Resultados e divulgação, e Meus resultados (lista e detalhe).
- Atalhos na página da avaliação: "Corrigir entregas" e "Resultados e divulgação".
- Link "Acompanhar resultado" depois da entrega.
- Novas opções no formulário: política de nota e os novos controles de exibição.
- Início do módulo: `DELIVERED_MISSION = 6`, e os itens Correções e Resultados ficaram ativos. O Ranking continua para a próxima etapa.

## 2. Arquivos criados e alterados

**Criados**
- `worker/assessment-grading-core.mjs`: regras puras (correção, normalização, notas, políticas, divulgação, simulação).
- `worker/assessment-grading.mjs`: correção automática, recálculo, central de correção, resultados, divulgação, anulação e área do aluno.
- `d1/migrations/0019_avaliacoes_correcao.sql` e o gerador `scripts/gerar-migracao-avaliacoes-correcao.mjs`.
- Frontend:
  - `src/modules/assessments/grading.ts`;
  - `components/grading.tsx`;
  - `pages/GradingDashboardPage.tsx`;
  - `pages/GradingAttemptPage.tsx`;
  - `pages/AssessmentResultsPage.tsx`;
  - `pages/StudentResultsPages.tsx`.
- Testes: `tests/assessment-grading-core.test.mjs` (8) e `tests/assessment-grading-api.test.mjs` (7).

**Alterados**
- `worker/assessment-schema.mjs`: colunas M06, `ASSESSMENT_GRADING_SCHEMA` e autoatualização.
- `worker/assessments-preview.mjs`: `syncGrading`, correção logo após a entrega e novas rotas.
- `worker/assessment-core.mjs`: política de nota e novos campos de exibição; menu "Resultados" passou para a etapa 6.
- `worker/assessment-lifecycle.mjs`: duplicação copia os novos campos.
- `worker/d1-preview.mjs`: revisão `avaliacoes-m06`.
- `d1/hml/bootstrap-homologacao.sql`: regenerado.
- `scripts/hml-smoke-permissoes.mjs`: bloco da Missão 06 com 8 verificações.
- Frontend: `src/app/router/index.tsx`, `AssessmentDetailPage`, `AssessmentFormPage`, `AssessmentsHomePage`, `StudentAttempt` (somente o link "Acompanhar resultado") e `types.ts`.
- Testes: `tests/assessment-schema.test.mjs` (novo teste da 0019) e `tests/auth-diagnostics.test.mjs` (18 tabelas).

## 3. Migration 0019 (incremental e não destrutiva)

A migration contém somente `ALTER TABLE ... ADD COLUMN` (nulas ou com valor padrão) e `CREATE TABLE/INDEX/TRIGGER IF NOT EXISTS`. Não há `DROP`, `DELETE`, `UPDATE`, `INSERT` nem `RENAME`. O mesmo esquema é aplicado sob demanda pelo Worker, e os testes comprovam a equivalência.

**Colunas novas**
- `avaliacoes`: `politica_nota` (padrão MAIOR), `divulgacao_modo`, `divulgacao_em`, `resultado_publicado_por`, `exibir_respostas_aluno`, `exibir_explicacoes`, `exibir_referencias`, `exibir_situacao`.
- `avaliacao_tentativas`: `correcao_status`, `corrigida_em`, `pontuacao_maxima`, `percentual`, `acertos`, `erros`, `nao_respondidas`, `parciais`, `pendentes`, `anuladas`.
- `avaliacao_resultados`: `pontuacao_maxima`, `percentual`, `politica_nota`, `tentativas`.

**Tabelas novas**
- `avaliacao_correcao_itens`: correção por questão de cada tentativa, em centésimos, com CHECK de 0 ≤ pontuação ≤ máximo, versão e operação.
- `avaliacao_correcao_historico`: imutável por gatilhos; registra correção automática, manual, revisão, feedback e anulação.
- `avaliacao_anulacoes`: imutável por gatilhos; única por avaliação, versão e questão.

**Gatilhos e índice**
- Gatilhos tornam imutáveis as respostas de tentativas entregues: `INSERT`, `UPDATE` e `DELETE` são bloqueados quando a tentativa não está em andamento.
- Índice novo: `idx_avaliacao_tentativas_correcao`.
- O status das tentativas (ENVIADA ou EXPIRADA) não muda; a correção usa a coluna própria `correcao_status`. Assim, nada que a Missão 05 já gravou é reescrito.

## 4. Regras de correção

**Escolha única e V/F**
- Pontuação total se a alternativa marcada for a correta do snapshot; caso contrário, zero.

**Múltipla escolha**
- INTEGRAL: total somente com o conjunto exato.
- PROPORCIONAL: fração = max(0, (corretas marcadas − incorretas marcadas) ÷ total de corretas).

**Lacunas**
- Cada lacuna é comparada com todas as respostas alternativas cadastradas.
- Espaços (início, fim e repetidos) são sempre normalizados.
- Maiúsculas e acentos são ignorados, a menos que a questão marque "diferenciar".
- A forma de correção segue a questão. Hoje o editor grava INTEGRAL para lacunas (todas precisam estar corretas); PROPORCIONAL (por lacuna) já é suportado.

**Discursiva**
- Respondida fica pendente para correção humana; em branco recebe zero.

**Limites**
- Resposta em branco sempre vale zero.
- Pontuação sempre limitada a [0, máximo], com no máximo duas casas decimais (validado no servidor e por CHECK no banco).

**Revisão**
- Alterar a nota de item já corrigido (automático ou manual) exige justificativa. Alterar apenas o feedback não exige.

**Anulação**
- Questão anulada não aceita nova correção.
- Tentativas entregues depois da anulação já recebem a anulação na mesma transação da correção.

## 5. Fórmulas

Os valores são calculados em centésimos inteiros. O arredondamento é meio para cima, igual no JavaScript e no SQL.

- Pontuação obtida da questão = round(máximo × fração).
- Pontuação máxima da tentativa = soma do máximo das questões consideradas (questões desconsideradas saem do total).
- Pontuação obtida da tentativa = soma das pontuações das questões consideradas (anulada com pontuação integral entra com o máximo).
- Nota = round(obtida × escala ÷ máxima), em que escala = pontuação máxima da avaliação, tirada do snapshot.
- Aproveitamento (%) = round(obtida × 10000 ÷ máxima) ÷ 100.
- Aprovado = (sem pendências) e (nota ≥ nota mínima); com pendência, fica indefinido.
- Política entre tentativas:
  - MAIOR: maior nota (empate: a primeira);
  - ÚLTIMA: a última tentativa entregue;
  - MÉDIA: média arredondada das notas.
- Resultado FINAL somente se as tentativas relevantes estão com correção concluída.
- Exemplo verificado: com 5 questões de 2 pontos, a soma 2 + 1,33 + 2 + 2 + 1,5 dá nota 8,83 e aproveitamento de 88,3%. Desconsiderar uma questão de 2 pontos com 5,83 obtidos dá 5,83 ÷ 8 × 10 = 7,29.

## 6. Endpoints (todos validados no servidor)

| Método | Caminho | Quem | Função |
|---|---|---|---|
| GET | `/api/avaliacoes/correcoes?avaliacao_id&classe_id&aluno_id&de&ate&situacao` | responsáveis | painel, indicadores e opções de filtro (no escopo) |
| GET | `/api/avaliacoes/correcoes/:tentativaId` | responsáveis | correção completa da tentativa, histórico e navegação |
| PUT | `/api/avaliacoes/correcoes/:tentativaId/questoes/:questaoId` | responsáveis | salvar nota e/ou feedback (`versao`, `justificativa` em revisões) |
| GET | `/api/avaliacoes/:id/resultados` | responsáveis | resultados por aluno, indicadores, divulgação e anulações |
| PUT | `/api/avaliacoes/:id/divulgacao` | quem edita a avaliação | modo, data e controles de exibição |
| POST | `/api/avaliacoes/:id/divulgar` / `ocultar-resultados` | quem edita a avaliação | divulgação manual (exige `confirmacao`) |
| POST | `/api/avaliacoes/:id/anulacoes/simulacao` | quem edita a avaliação | simulação do impacto, sem gravar |
| POST | `/api/avaliacoes/:id/anulacoes` | quem edita a avaliação | anulação (exige justificativa e `confirmacao`) |
| GET | `/api/avaliacoes/:id/resultado[?tentativa=]` | aluno | resultado próprio, conforme a divulgação |
| GET | `/api/avaliacoes/resultados` | aluno | lista de resultados próprios |

**Permissões**
- Isolamento por igreja em todas as consultas.
- PROFESSOR vê e corrige entregas de alunos das classes sob sua responsabilidade, ou de avaliações que criou.
- Divulgação e anulação seguem a regra de edição já existente: ADMIN, SUPERINTENDENTE, ou o professor criador com todas as classes no seu escopo.

**Concorrência**
- Versão otimista por item.
- Totais da tentativa recalculados por agregação no próprio UPDATE (atômico).
- Resultado do aluno gravado com uma impressão digital das versões das tentativas, com nova tentativa automática em caso de conflito.
- Eventos de auditoria: `CORRECAO_MANUAL`, `CORRECAO_REVISADA`, `QUESTAO_ANULADA`, `DIVULGACAO_CONFIGURADA`, `RESULTADOS_DIVULGADOS` e `RESULTADOS_OCULTOS`.

## 7. Resultados dos testes

- `npm test`: 153 de 153 aprovados (137 anteriores e 16 novos).
- TypeScript (`tsc -b`): sem erros.
- Build (`vite build`): concluído.
- Lint: nenhum problema nos arquivos novos. O total do projeto continua com os mesmos 189 itens já existentes antes desta missão (por exemplo, `router/index.tsx` e `StudentAttempt.tsx`).
- Smoke local contra o Worker local: 54 de 54.
- E2E local (Worker e D1 locais, Chrome real, celular 390×844 e desktop 1366×900): Missão 06 38 de 38. Inclui central, filtros, correção discursiva, bloqueio acima do máximo, revisão com justificativa e histórico, resultado do aluno, divulgação manual, simulação e confirmação de anulação, ausência de rolagem horizontal e ausência de gabarito nas respostas da API ao aluno.
- Regressão local:
  - Missão 02: 26 de 26.
  - Missão 02.1: ok.
  - Missões 03 e 03.1: sem falhas.
  - Missão 05 (Playwright local, desktop e celular): 4 de 4.
  - Missão 04: 55 de 56. A única diferença é o botão "Iniciar avaliação" desabilitado, que a Missão 05 substituiu de propósito pela realização real.

**Cobertura das 17 categorias exigidas**

| # | Categoria | Onde |
|---|---|---|
| 1 | cinco tipos | core e API |
| 2 | pontuação parcial | core |
| 3 | em branco | core e API |
| 4 | discursiva | core e API |
| 5 | nota e arredondamento | core |
| 6 | aprovação e abaixo da média | core e API |
| 7 | múltiplas tentativas | core e API |
| 8 | divulgação automática, manual e agendada | core e API |
| 9 | revisão | API e E2E |
| 10 | anulação | core, API e E2E |
| 11 | concorrência e idempotência | API |
| 12 | permissões e isolamento | API e smoke |
| 13 | proteção do gabarito | API, smoke e E2E |
| 14 | preservação de avaliações anteriores | API e schema |
| 15 | regressão das Missões 01 a 05 | suíte completa e E2E |
| 16 | acesso e aprovação de aluno em homologação | smoke autenticado da M05 e bloco M06 |
| 17 | E2E desktop e celular | script M06 |

## 8. Evidências da publicação

- Execução do workflow "Deploy homologação de Avaliações (conta Preview)": https://github.com/Dalton755/ebd-manager/actions/runs/51556453554 (sucesso).
- Permissões em homologação: 63 de 63 verificações aprovadas (inclui o bloco da Missão 06).
- Health: `{"revision":"avaliacoes-m06","d1_connected":true,"assessment_tables":18,"bible_api_configured":true,"r2_binding_present":true}`.
- Migration 0019 aplicada. D1 de homologação `73e9787f-...` confirmado. `/api/avaliacoes` sem sessão responde 401.
- Conta do Product Owner preservada: `igreja-hml-adve:ADMIN:ATIVO:1` antes e depois.
- As verificações "Workers Builds: ebd-manager" e "Cloudflare Pages", que falham, já falhavam antes e não fazem parte deste deploy.
- Capturas (E2E local): `/mnt/project-files/avaliacoes/missao-06/`.

## 9. Commit final

- `344a332`: API.
- `7df0e97`: interface (publicado em homologação).
- O commit deste relatório vem em seguida, na mesma branch.

## 10. Limitações conhecidas

- O filtro de período usa o dia inteiro no horário de Brasília (UTC−3).
- A central lista até 300 entregas por filtro (indicadores calculados sobre até 1000). Use os filtros em igrejas grandes.
- Anulação é definitiva (não há "desanular"), conforme a exigência de preservar a trilha. A justificativa e o resumo do impacto ficam gravados.
- A política de nota é definida no rascunho. Avaliações publicadas antes desta missão usam "maior nota".
- O lint geral do projeto ainda tem itens antigos, fora do escopo desta missão.
- O ranking continua para a próxima etapa (Missão 07, não iniciada).

## 11. Checklist manual para o proprietário (homologação)

1. Como professor, publique uma avaliação com os cinco tipos de questão (inclua uma discursiva) e divulgação "Imediatamente após a correção".
2. Como aluno, responda e entregue. Em "Acompanhar resultado", confira que aparece "Em correção", sem nota.
3. Como professor, abra Avaliações › Central de correção. Confira os indicadores e os filtros (avaliação, classe, aluno, período e situação).
4. Abra a entrega. Confira enunciado, resposta, resposta esperada, critérios e a referência bíblica clicável. Tente dar nota acima do máximo (deve ser bloqueado). Dê a nota e o feedback.
5. Revise a nota de uma questão objetiva. Confira que a justificativa é exigida e aparece no histórico.
6. Como aluno, veja a nota, o feedback e a mensagem de aprovação. O gabarito não deve aparecer enquanto a avaliação estiver aberta.
7. Em Resultados e divulgação, mude para "Manual" e salve. O aluno deve ver "Aguardando divulgação". Use "Divulgar agora" e confira com o aluno.
8. Teste "Agendada" com um horário próximo e confirme que o resultado só aparece depois dele.
9. Encerre a avaliação com "Gabarito" e "Explicações" ligados e confira que passam a aparecer para o aluno.
10. Simule a anulação de uma questão nas duas políticas, confira o impacto e confirme uma delas com justificativa.
11. Com duas tentativas permitidas e "Média das tentativas", entregue duas vezes e confira o histórico e a média.
12. Confirme que um professor de outra classe e um usuário de outra igreja não acessam a correção.
