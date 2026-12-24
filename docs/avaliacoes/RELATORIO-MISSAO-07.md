# Relatório da Missão 07: Inteligência pedagógica

Branch: `feat/avaliacoes-missao-07` (a partir de `feat/avaliacoes-missao-06`, `87a94a8`).
Ambiente publicado: homologação de avaliações, https://ebd-manager-avaliacoes-hml.nethanel-tec.workers.dev (Worker `ebd-manager-avaliacoes-hml`, D1 e R2 já existentes).
Produção, branch `main`, credenciais, integrações da ADVE e registros históricos não foram alterados. Nenhum serviço externo de IA, Supabase ou Vercel foi usado. A Missão 08 não foi iniciada.

## 1. Funcionalidades

- **Painel pedagógico** (`/avaliacoes/analises`): 12 indicadores (avaliações, alunos avaliados, participação, conclusão, média, mediana, maior e menor nota, aprovação, reprovação, não realizadas, correções pendentes), evolução mensal, distribuição das notas por faixa de 10%, filtros por trimestre, período, classe, professor, avaliação e aluno guardados na URL, painel "Como cada indicador é calculado" com os denominadores.
- **Análise por classes** (`/avaliacoes/analises/classes`): tabela comparativa (média, mediana, aprovação, participação, não realizadas, pendentes), gráfico de barras por média, participação empilhada, evolução por classe, comparação entre trimestres e destaque "precisa de acompanhamento" com o motivo.
- **Perfil individual** (`/avaliacoes/analises/alunos` e `/alunos/:id`): busca e ordenação paginadas; histórico com tentativas, evolução, média acumulada, participação, aprovações e reprovações, desempenho por tipo de avaliação, conteúdos com dificuldade e pontos fortes (por referência bíblica), questões não respondidas e recomendações geradas por regras sobre os próprios dados, cada uma citando a base usada. Com menos de 2 resultados finais, o sistema informa que ainda não há dados suficientes em vez de recomendar.
- **Análise de questões** (`/avaliacoes/analises/questoes`): % de acertos, erros e em branco, pontuação média, distribuição das alternativas, índice de dificuldade, ordenação por dificuldade, erros, branco ou número, referências bíblicas, questões anuladas sinalizadas e fora dos índices, conteúdos a revisar e aviso de amostra insuficiente (menos de 5 respostas).
- **Ranking** (`/avaliacoes/ranking`): por avaliação, classe, trimestre, período e igreja; pódio dos 3 primeiros quando autorizado; tabela com posição, empate, média, quantidade e tempo médio; critérios exibidos na tela; configuração do administrador (habilitado, visibilidade para alunos, nomes ou anonimizado, número de posições de 3 a 100).
- **Exportações PDF e XLSX** dos relatórios individual, classe, avaliação, trimestral, ranking, questões e participação, com igreja, filtros, data de geração, indicadores e tabelas. São geradas no servidor pelas mesmas funções que alimentam a tela, sem bibliotecas externas. O PDF usa somente texto e linhas, sem JavaScript, ações automáticas ou anexos.
- **Central de correções da Missão 06** agora pagina no SQL ("Carregar mais", "Mostrando X de Y entregas"), sem o teto de 300 entregas e 1.000 registros.
- Visual: cartões, gráficos SVG próprios com dica ao passar o mouse e alternância para tabela, estados de carregamento e vazio, layout pensado primeiro para o celular e sem rolagem horizontal da página (tabelas largas rolam dentro do próprio cartão).

## 2. Arquivos alterados

Novos:
- `worker/assessment-analytics.mjs`: filtros, escopo, consultas SQL, ranking, relatórios e rotas.
- `worker/assessment-analytics-core.mjs`: cálculos puros (taxas, mediana, faixas, dificuldade, posições com empate, visão do aluno, recomendações).
- `worker/report-files.mjs`: gerador de XLSX (zip + SpreadsheetML) e PDF.
- `d1/migrations/0020_avaliacoes_analises.sql` e `scripts/gerar-migracao-avaliacoes-analises.mjs`.
- `src/modules/assessments/analytics.ts`, `components/analytics.tsx`, `components/charts.tsx`, `pages/AnalyticsPages.tsx`, `pages/RankingPage.tsx`.
- `tests/assessment-analytics-core.test.mjs`, `tests/assessment-analytics-api.test.mjs`, `tests/helpers/analytics-seed.mjs`.
- `e2e-local/roteiros/` (roteiros E2E das Missões 04 e 07 e gerador de dados fictícios só para o D1 local).

Alterados:
- `worker/assessment-grading.mjs`: escopo de professor sem a exceção por `criado_por`, central paginada com agregações SQL.
- `worker/assessments-preview.mjs`: novas rotas e menu do aluno condicionado ao ranking.
- `worker/assessment-core.mjs`: item de menu "Inteligência pedagógica"; ranking visível também ao perfil aluno.
- `worker/assessment-schema.mjs`, `d1/hml/bootstrap-homologacao.sql`, `worker/d1-preview.mjs` (revisão `avaliacoes-m07`).
- `scripts/hml-smoke-permissoes.mjs`: bloco M07 com verificações somente leitura.
- `src/app/router/index.tsx`, `types.ts`, `grading.ts`, `ui.ts`, `AssessmentsHomePage.tsx`, `GradingDashboardPage.tsx`.
- `tests/assessment-schema.test.mjs`, `tests/assessment-core.test.mjs`.

## 3. Migrations

`0020_avaliacoes_analises.sql`, incremental e não destrutiva:
- `avaliacao_configuracoes.ranking_habilitado` (INTEGER, padrão 1, CHECK 0/1).
- `avaliacao_configuracoes.ranking_posicoes` (INTEGER, padrão 10, CHECK 3 a 100).
- Índices: `idx_avaliacao_resultados_status`, `idx_avaliacao_resultados_pessoa`, `idx_avaliacao_tentativas_avaliacao`, `idx_avaliacao_correcao_itens_tentativa`.

Nenhuma tabela ou dado foi removido. O Worker também garante essas colunas e índices de forma idempotente (`ensureAssessmentSchema`).

## 4. Endpoints

Todos exigem sessão, conferem a origem e aplicam igreja, perfil e classes no servidor.

| Método | Rota | Quem |
|---|---|---|
| GET | `/api/avaliacoes/analises/opcoes` | Administrador, superadministrador, professor |
| GET | `/api/avaliacoes/analises/painel` | idem |
| GET | `/api/avaliacoes/analises/classes` | idem |
| GET | `/api/avaliacoes/analises/alunos?busca=&ordem=&pagina=&por_pagina=` | idem |
| GET | `/api/avaliacoes/analises/alunos/:id` | idem, só alunos do escopo |
| GET | `/api/avaliacoes/analises/questoes?ordem=` | idem |
| GET | `/api/avaliacoes/ranking?tipo=` | gestores; aluno conforme a configuração |
| GET/PUT | `/api/avaliacoes/ranking/configuracao` | leitura gestores; gravação só administrador |
| GET | `/api/avaliacoes/relatorios/:tipo?formato=pdf\|xlsx\|json` | só quem tem a permissão `exportar` (administrador e superadministrador) |

Filtros aceitos: `trimestre_id`, `classe_id`, `professor_id`, `avaliacao_id`, `aluno_id`, `de`, `ate`. Listas usam `pagina` e `por_pagina` (10 a 100, padrão 50) e respondem `total` e `tem_mais`.

## 5. Fórmulas dos indicadores e denominadores

Base comum: avaliações com versão publicada, liberadas (liberada, encerrada, arquivada, ou agendada com data de liberação já atingida), **não canceladas** e fora de rascunho. O público de cada avaliação é a soma dos alunos ativos elegíveis (classes e participantes da avaliação) com os alunos que têm tentativa não anulada. A data de referência é a liberação (ou a publicação).

| Indicador | Fórmula |
|---|---|
| Total de avaliações | Avaliações da base com ao menos um aluno no escopo e nos filtros |
| Alunos avaliados | Alunos distintos com pelo menos um resultado FINAL |
| Participação | Pares aluno e avaliação que iniciaram ÷ (pares de avaliações encerradas + pares que já iniciaram avaliações em andamento) |
| Conclusão | Pares que entregaram ÷ pares que iniciaram |
| Média geral | Média do aproveitamento (%) dos resultados FINAL |
| Mediana | Mediana do aproveitamento (%) dos resultados FINAL (funções de janela no SQL) |
| Maior e menor nota | Máximo e mínimo do aproveitamento (%) dos resultados FINAL |
| Aprovação | Resultados FINAL aprovados ÷ resultados FINAL |
| Reprovação | Resultados FINAL abaixo da nota mínima ÷ resultados FINAL |
| Não realizadas | Pares de avaliações encerradas sem nenhuma entrega (exibidas à parte, nunca como zero) |
| Correções pendentes | Tentativas entregues com correção não concluída |
| Provisórios | Resultados PENDENTE ou PARCIAL, mostrados à parte e fora de todas as médias |
| Evolução | Média e aprovação dos resultados FINAL por mês, no fuso horário da igreja |
| Distribuição | Quantidade de resultados FINAL por faixa de 10% |
| Classe em acompanhamento | Média ou aprovação abaixo de 60% com ao menos 5 resultados, ou participação abaixo de 50% com base de ao menos 5 pares |
| Índice de dificuldade (p) | Pontos obtidos ÷ pontos possíveis nos itens da tentativa considerada; difícil p < 0,3, média 0,3 a 0,7, fácil p > 0,7 |
| Conteúdo a revisar | Referência bíblica (livro e capítulo) de questões com p < 0,5 e ao menos 5 respostas |

Sem denominador, o indicador aparece como "—" e "sem dados", nunca como 0%.

Regras de integridade aplicadas:
- **Provisórios:** só resultados com status FINAL entram em médias, aprovação e ranking.
- **Tentativas duplicadas:** usa-se o único resultado por aluno e avaliação, já calculado pela política de tentativas (maior, última ou média). As análises de questões usam os itens da tentativa considerada.
- **Anuladas:** itens anulados ou não considerados ficam fora dos índices e aparecem sinalizados; as notas seguem o recálculo já feito pela correção.
- **Revisões:** os indicadores leem o resultado atual, então uma nota revisada muda as métricas na hora.
- **Canceladas:** ficam fora de todas as métricas.
- **Não realizadas e ausência de dados:** contadas à parte, nunca como nota zero.
- **Resultados ocultos:** o aluno só vê no ranking avaliações com nota visível, ranking autorizado e divulgação já atingida.

## 6. Critérios do ranking

1. Somente resultados FINAL de avaliações não canceladas, já com a política de tentativas, anulações e revisões aplicadas.
2. Aproveitamento percentual normalizado (0 a 100), média arredondada a 2 casas.
3. Maior média de aproveitamento.
4. Desempate: maior número de avaliações com resultado final no recorte.
5. Desempate: menor tempo médio de resolução.
6. Persistindo o empate, a posição é compartilhada (1º, 1º, 3º) e a ordem de exibição é alfabética.

Visibilidade para alunos: `OCULTO` (sem menu e HTTP 403), `POSICAO_PROPRIA` (só a própria posição), `TOP_ANONIMO` (os primeiros como "Participante N", o próprio nome visível), `COMPLETO` (nomes até o limite de posições). Com o ranking desabilitado, só o administrador vê. Para alunos entram apenas avaliações com `exibir_ranking` e `exibir_nota` ligados e divulgação já atingida. Alterações de configuração registram o evento `RANKING_CONFIGURADO`, e cada exportação registra `RELATORIO_EXPORTADO`.

## 7. Estratégia de desempenho

- Todo cálculo é feito em SQL (CTEs, `GROUP BY`, funções de janela para a mediana, `json_each` para as alternativas), sem trazer linhas individuais ao Worker.
- Listas paginadas com `LIMIT/OFFSET` e total por `COUNT`.
- Índices novos em status de resultado, pessoa, tentativas por avaliação e itens de correção por tentativa.
- A central de correções da Missão 06 passou a paginar no SQL e não tem mais os tetos de 300 e 1.000 registros. As listas suspensas de filtros têm limite próprio de 1.000 avaliações e 500 alunos, só para as opções.
- Teste de volume: 12.628 pares aluno e avaliação e 10.080 entregas, com painel, classes, questões e ranking calculados em cerca de 300 ms no ambiente de teste.

## 8. Resultados dos testes

| Verificação | Resultado |
|---|---|
| `npm test` (unitários e API com D1 em SQLite) | 173/173 aprovados |
| TypeScript (`tsc -b`) | sem erros |
| `npm run build` | ok |
| ESLint | 189 apontamentos, igual à linha de base da branch, nenhum novo |
| Smoke de permissões local | 61/61 (leitor bíblico pulado localmente) |
| E2E Missão 07 (desktop e celular) | 41/41 |
| Regressão E2E: M06 38/38, M04 58/58, M03 41/41, M03.1 6/6, M02 e M02.1 sem falhas | aprovado |
| Playwright da Missão 05 | 4/4 |
| Smoke na homologação publicada | 70/70 |

As 18 categorias pedidas:
1. **Exatidão:** valores conferidos contra cálculo manual nos testes de API e, no E2E, tela igual à API.
2. **Filtros combinados.**
3. **Comparação de classes.**
4. **Evolução individual.**
5. **Ranking e desempates.**
6. **Múltiplas tentativas.**
7. **Anuladas.**
8. **Revisão de nota.**
9. **Provisórios.**
10. **Canceladas.**
11. **Ausência de dados.**
12. **Exportação PDF e XLSX:** conteúdo lido de volta e igual à tela.
13. **Isolamento entre igrejas.**
14. **Permissões.**
15. **Privacidade do aluno.**
16. **Grandes volumes.**
17. **Responsividade:** E2E a 390×844 sem rolagem horizontal.
18. **Regressão das Missões 01 a 06.**

Teste obsoleto da Missão 04: a verificação da avaliação "próxima" esperava um botão de início antes da liberação. Ela passou a conferir o comportamento aprovado na Missão 05: nenhum botão "Iniciar avaliação" ou "Iniciar nova tentativa" e o aviso "Não há nova tentativa disponível no momento." visível. A checagem ganhou uma verificação a mais, sem perder cobertura.

Professor que perdeu a classe: o escopo é recalculado a cada requisição a partir da classe atual do professor e das aulas atribuídas. A exceção que permitia ver resultados de avaliações criadas pelo próprio professor foi removida da central e das análises. O teste remove o vínculo e confirma HTTP 403 no perfil, nos filtros e na central de correções.

## 9. Evidências de publicação

Workflow `deploy-hml-avaliacoes.yml` no commit `6273267`, concluído com sucesso:
- `health`: `revision: "avaliacoes-m07"`, `d1_connected: true`, `assessment_tables: 18`, `bible_api_configured: true`, `r2_binding_present: true`.
- Migrations aplicadas no D1 de homologação existente (nenhum banco novo).
- "Permissões em homologação: 70/70 verificações aprovadas", incluindo o bloco M07 (painel, ranking, configuração, exportação negada a professor e aluno, isolamento).
- Leitor bíblico com cache D1 preservado, OAuth de homologação conferido sem alterar credenciais.
- As falhas de "Workers Builds: ebd-manager" e "Cloudflare Pages" já existiam antes e não pertencem a este fluxo.

## 10. Commit final

- Funcionalidade: `6273267` ("feat(avaliacoes): Missão 07, inteligência pedagógica").
- Relatório: `9bc1896` (este arquivo; o deploy desse commit repete a publicação com o mesmo código).

## 11. Limitações e observações

- As análises por classe usam a classe atual do aluno. Um aluno transferido leva o histórico para a nova classe.
- Na política de tentativas MEDIA, a nota segue a média, mas a análise de questões usa os itens da última tentativa entregue, já que a média não corresponde a uma tentativa só.
- Os filtros mostram até 1.000 avaliações e 500 alunos nas listas suspensas; a busca de alunos é paginada e não tem esse limite.
- Professores visualizam as análises, mas não exportam, porque a permissão `exportar` é só de administrador desde a Missão 01. Basta ajustar essa permissão se o professor também precisar exportar.
- Comportamento herdado da Missão 06, não alterado: ao encerrar manualmente uma avaliação antes do prazo, a data prevista de encerramento continua a mesma. Uma divulgação "após o encerramento" agendada só ocorre nessa data, a menos que se use a divulgação manual.
- Recomendações são regras fixas sobre os dados, sem IA. Elas não interpretam respostas discursivas.

## 12. Checklist manual (homologação)

- [ ] Entrar como administrador, abrir Avaliações > Inteligência pedagógica e conferir os 12 indicadores e o painel de cálculo.
- [ ] Combinar filtros (trimestre + classe + período) e conferir que a URL guarda os filtros.
- [ ] Exportar PDF e XLSX do painel e conferir que os números batem com a tela.
- [ ] Abrir Classes e conferir comparação, participação e classes em acompanhamento.
- [ ] Abrir o perfil de um aluno e conferir histórico, tentativas e recomendações com a base citada.
- [ ] Abrir Questões e conferir anuladas sinalizadas e aviso de amostra pequena.
- [ ] Em Ranking, testar os cinco tipos, o pódio e os critérios; em Configurar, mudar a visibilidade.
- [ ] Entrar como aluno e conferir o ranking em cada visibilidade (oculto, própria posição, anônimo, completo).
- [ ] Entrar como professor e conferir que só aparecem as suas classes e que exportar não está disponível.
- [ ] Remover o professor de uma classe e conferir que os resultados dela deixam de aparecer.
- [ ] Conferir a central de correções com "Carregar mais".
- [ ] Repetir as telas principais no celular.
