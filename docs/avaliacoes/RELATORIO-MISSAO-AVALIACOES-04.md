# Relatório da Missão 04: gerenciamento, liberação e agendamento de avaliações

Ambiente: **homologação** (`https://ebd-manager-avaliacoes-hml.nethanel-tec.workers.dev`), branch `feat/avaliacoes-missao-01`.
Produção, integração ADVE, credenciais OAuth e API.Bible **não foram alteradas**. Nenhum banco D1 novo, nenhum serviço pago, nenhum dado existente excluído.
A Missão 05 **não foi iniciada**.

## 1. Resumo

- Ciclo de vida completo com seis situações: **Rascunho, Agendada, Disponível, Encerrada, Cancelada e Arquivada**, com transições validadas no backend.
- **O horário do servidor decide a disponibilidade.** A cada requisição, o Worker grava as liberações e os encerramentos já vencidos. As telas calculam a situação com o mesmo relógio. Não há dependência do celular nem de tarefa agendada (cron).
- Publicação com **lista de pendências orientadas** e **resumo com confirmação explícita**.
- Na publicação, uma **versão imutável** é gravada com enunciados, alternativas, gabarito, pontuação, referências bíblicas, critérios de correção e regras. Gatilhos no banco impedem alterar ou apagar essa versão.
- Público por **todas as classes autorizadas**, **classes específicas** ou **alunos específicos**, com **exclusão individual** e contagem de elegíveis.
- Telas novas:
  - configurações em cinco seções;
  - publicação;
  - gestão com seis filtros e ações por situação;
  - **calendário mensal**;
  - área do aluno com disponíveis, próximas e encerradas (sem gabarito).
- **Fuso horário da igreja**, com America/Sao_Paulo como padrão. Só o ADMIN altera.
- Resultados dos testes:
  - testes automatizados: **130/130**;
  - E2E no celular: **57/57**;
  - regressão das Missões 02, 02.1, 03 e 03.1: sem falhas;
  - smoke em homologação: **55/55**.

## 2. Funcionalidades

### 2.1 Configurações (`/avaliacoes/nova` e `/avaliacoes/:id/editar`)

| Seção | Conteúdo |
|---|---|
| Identificação | Título, descrição, instruções, trimestre, aula opcional |
| Público | Todas as classes autorizadas, classes ou alunos específicos (com busca), exclusão individual, contador de alunos elegíveis |
| Disponibilidade | Liberar ao publicar ou agendar a liberação. Data e hora de encerramento (em branco = encerramento manual). Datas exibidas e lidas no fuso da igreja |
| Regras | Duração, tentativas, nota mínima, pontuação máxima, consulta bíblica, embaralhar questões, embaralhar alternativas, retornar às anteriores, revisar antes de finalizar, exigir todas (opcional) |
| Divulgação | Imediatamente após a correção (quando possível), após o encerramento ou somente com liberação do professor. Exibir nota, respostas corretas, comentários e ranking, cada um configurável |

As regras incompatíveis aparecem como aviso no próprio formulário e bloqueiam a publicação.

### 2.2 Publicação (`/avaliacoes/:id/publicar`)

A publicação fica bloqueada nas situações abaixo. Cada pendência indica a seção, a orientação de correção e traz o link **Corrigir**.

| Código | Quando bloqueia |
|---|---|
| `sem_questoes` | A avaliação não tem questões |
| `sem_gabarito` | Há questões objetivas sem gabarito válido (são listadas pelo número) |
| `questao_incompleta` | Há outras questões incompletas |
| `pontuacao` | A soma das questões é diferente da pontuação máxima |
| `nota_minima` | A nota mínima é maior que a pontuação máxima |
| `sem_participantes` | Nenhum aluno é elegível |
| `datas` | Agendamento no passado ou a mais de um ano; encerramento vencido ou anterior à liberação; janela menor que a duração |
| `sem_permissao` | O usuário não pode publicar esta avaliação |
| `situacao` | A avaliação não é um rascunho |
| `config_revisao` | Revisar exige permitir retornar às questões anteriores |
| `config_gabarito` | Respostas corretas exibidas logo após a correção com mais de uma tentativa |
| `config_ranking` | Ranking exibido logo após a correção, antes do encerramento |

- **Resumo exibido:** título, número de questões, pontuação máxima, nota mínima, classes (ou alunos), número de alunos, início, encerramento, duração, tentativas e consulta bíblica, no fuso da igreja.
- **Confirmação explícita:** caixa "Revisei o resumo e confirmo…" na tela. A API também exige `confirmacao: true` e a versão atual da avaliação.
- **Proteção contra edições simultâneas:** a gravação confere uma impressão digital das questões (id, versão, ordem e pontuação). Se alguma questão mudar entre a conferência e a gravação, a publicação é cancelada com HTTP 409 e nada é gravado.

### 2.3 Ciclo de vida e ações

| Situação | Ações (para quem pode gerenciar) |
|---|---|
| Rascunho | Editar, Publicar, Duplicar, Arquivar |
| Agendada | Reagendar, Liberar agora, Cancelar agendamento (volta a rascunho), Cancelar, Duplicar |
| Disponível | Reagendar o encerramento, Encerrar, Cancelar, Duplicar |
| Encerrada / Cancelada | Arquivar, Duplicar |
| Arquivada | Duplicar |
| Todas | Consultar histórico |

Regras de integridade:

- Depois de publicada, a avaliação fica **congelada**: configurações e questões não mudam. Para alterar uma agendada, cancela-se o agendamento.
- Com alunos em tentativa (`EM_ANDAMENTO`), o encerramento **só pode ser adiado**, nunca antecipado.
- Encerrar e cancelar mostram quantas tentativas estão em andamento.
- As operações críticas abrem uma confirmação (folha inferior no celular): liberar, cancelar agendamento, encerrar, cancelar (com motivo opcional), duplicar e arquivar.
- Todas as operações entram na auditoria existente (`avaliacao_eventos`):
  - publicação: `PUBLICADA_IMEDIATA`, `PUBLICADA_AGENDADA`;
  - reagendamento: `REAGENDADA`, `ENCERRAMENTO_REAGENDADO`;
  - liberação: `LIBERADA_MANUALMENTE`, `LIBERADA_AUTOMATICAMENTE`;
  - encerramento: `ENCERRADA_MANUALMENTE`, `ENCERRADA_AUTOMATICAMENTE`;
  - cancelamento: `AGENDAMENTO_CANCELADO`, `CANCELADA`;
  - cópia: `DUPLICADA`, `DUPLICADA_PARA`;
  - configuração da igreja: `FUSO_HORARIO_ALTERADO`.
- Os eventos automáticos aparecem no histórico como "Sistema".
- Duplicar cria um rascunho com as mesmas configurações, público e questões (com gabarito), sem datas. A operação é idempotente.

### 2.4 Gestão e calendário (`/avaliacoes/lista/disponiveis`, `/historico`, `/calendario`)

- Filtros: Ativas, Rascunhos, Agendadas, Disponíveis, Encerradas, Canceladas e Arquivadas, cada um com contador. Há também busca por título.
- Cada cartão mostra a situação, as classes, a data da situação, as questões, a duração e as ações (principal mais o menu "Mais ações").
- O calendário mensal marca liberações e encerramentos no fuso da igreja. Ao tocar um dia, aparecem os eventos daquele dia.
- No início, o menu passou a ter "Gerenciar avaliações" e "Calendário de avaliações". "Avaliações em andamento" continua "Em breve" porque depende do ambiente de resolução (Missão 05).

### 2.5 Área do aluno

- O aluno vê três seções: **Disponíveis agora**, **Próximas** (agendadas) e **Encerradas**. Cada cartão mostra título, professor, classe, data e hora, duração e situação.
- O aluno só vê avaliações para as quais é elegível:
  - pela classe, ou por estar entre os alunos selecionados;
  - e não estar excluído individualmente.
- Avaliações canceladas não aparecem.
- O botão "Iniciar avaliação" continua desativado. A resolução, o cronômetro e o envio pertencem à Missão 05.
- **Nenhuma resposta da API ao aluno contém questões, gabarito, critérios ou versões.** Isso foi verificado no E2E, interceptando todas as respostas, e nos testes de API.

### 2.6 Permissões (validadas no backend)

| Perfil | O que pode fazer |
|---|---|
| ADMIN e SUPERINTENDENTE | Gerenciam todas as avaliações da própria igreja |
| PROFESSOR | Opera só as avaliações que criou com todas as classes sob sua responsabilidade. Avaliação mista: somente leitura. Só seleciona alunos das próprias classes |
| ALUNO | Recebe 403 em todas as operações de gestão, publicação, versões e lista de alunos |
| Outros perfis | Recebem 403 |

- Outra igreja recebe 404 em tudo.
- O fuso horário só pode ser alterado pelo ADMIN.

## 3. Decisão técnica: estados no banco

- O CHECK de `status` da tabela `avaliacoes` (Missão 01) não prevê `CANCELADA`.
- Reconstruir a tabela no D1 exigiria apagar e recriar uma tabela referenciada por 6 outras. Num teste, a abordagem com `defer_foreign_keys` falhou na confirmação da transação, e uma das tabelas filhas apaga em cascata.
- Para não arriscar dados, a solução adotada foi:
  - **Disponível** continua gravada como `LIBERADA`;
  - **Cancelada** é gravada como `ENCERRADA` com `cancelada_em` preenchido. Isso já impede novas tentativas.
- A API expõe o campo `situacao` com as seis situações. O campo `status` original foi mantido por compatibilidade.

## 4. Arquivos

**Novos**

- Backend:
  - `worker/assessment-lifecycle-core.mjs`: regras puras (situação, ações, datas, pendências, versão);
  - `worker/assessment-lifecycle.mjs`: rotas do ciclo de vida, sincronização pelo horário do servidor, público e fuso horário.
- Banco:
  - `d1/migrations/0018_avaliacoes_ciclo.sql`;
  - `scripts/gerar-migracao-avaliacoes-ciclo.mjs`.
- Frontend:
  - `src/modules/assessments/timezone.ts`: conversão de datas pelo fuso da igreja;
  - `src/modules/assessments/situation.ts`;
  - `src/modules/assessments/components/lifecycle.tsx`: ações e confirmações;
  - `src/modules/assessments/components/AssessmentCalendar.tsx`;
  - `src/modules/assessments/pages/AssessmentPublishPage.tsx`.
- Testes:
  - `tests/assessment-lifecycle-api.test.mjs` (10 testes);
  - `tests/assessment-lifecycle-core.test.mjs` (5 testes).

**Alterados**

- Backend:
  - `worker/assessment-schema.mjs`;
  - `worker/assessment-core.mjs`;
  - `worker/assessments-preview.mjs`;
  - `worker/assessment-questions.mjs`: edição só em rascunho, cópia de questões;
  - `worker/d1-preview.mjs`: revisão `avaliacoes-m04`.
- Frontend:
  - `src/modules/assessments/types.ts`;
  - `src/modules/assessments/services/AssessmentService.ts`;
  - `src/modules/assessments/components/shared.tsx`;
  - páginas `AssessmentFormPage`, `AssessmentListPage`, `AssessmentDetailPage`, `AssessmentsHomePage`;
  - `src/app/router/index.tsx`.
- Homologação:
  - `d1/hml/bootstrap-homologacao.sql`;
  - `scripts/hml-smoke-permissoes.mjs`.
- Testes ajustados:
  - `tests/assessment-schema.test.mjs`;
  - `tests/assessment-core.test.mjs`;
  - `tests/assessments-api.test.mjs`;
  - `tests/auth-diagnostics.test.mjs`.

## 5. Migração `0018_avaliacoes_ciclo.sql`

A migração é não destrutiva: somente `ADD COLUMN` com valor padrão e `CREATE TABLE/INDEX/TRIGGER IF NOT EXISTS`. Um teste garante que ela não contém DROP, DELETE, UPDATE, INSERT nem RENAME.

- **Colunas novas em `avaliacoes`:**
  - público e regras: `publico_modo`, `permite_voltar`, `permite_revisar`, `exigir_todas`;
  - divulgação: `exibir_nota`, `exibir_respostas`, `exibir_comentarios`, `exibir_ranking`;
  - ciclo de vida: `publicada_em`, `publicada_por`, `cancelada_em`, `cancelada_por`, `motivo_cancelamento`, `encerramento_modo`, `versao_publicada_id`.
- **Preparação da Missão 05:** coluna `avaliacao_tentativas.versao_publicada_id`, para que cada tentativa aponte para a versão congelada.
- **Fuso da igreja:** coluna `avaliacao_configuracoes.fuso_horario`, com padrão `America/Sao_Paulo`.
- **Tabela `avaliacao_versoes`:** guarda a configuração e as questões em JSON, com o hash SHA-256. Os gatilhos `trg_avaliacao_versoes_sem_update` e `trg_avaliacao_versoes_sem_delete` impedem alterar ou apagar uma versão.
- **Tabela `avaliacao_participantes`:** alunos `INCLUIDO` ou `EXCLUIDO`.
- **Índices novos:** `idx_avaliacao_versoes_avaliacao`, `idx_avaliacao_participantes_pessoa`, `idx_avaliacoes_publicacao`.
- O Worker aplica as mesmas estruturas sob demanda quando faltarem. Um teste garante que esse caminho e a migração produzem o mesmo esquema.
- Total de tabelas do módulo: 15.

## 6. Testes

| Conjunto | Resultado |
|---|---|
| `npm test` (todo o projeto) | **130/130** |
| E2E Missão 04 (celular 390×844 + desktop 1366×900) | **57/57** |
| Regressão E2E Missão 02 | 26/26 |
| Regressão E2E Missão 02.1 (pré-visualização e leitor bíblico) | sem falhas |
| Regressão E2E Missão 03 (importação) | sem falhas |
| Regressão E2E Missão 03.1 (PDF com Content Credentials) | sem falhas |
| Smoke local (Worker + D1 local) | 46/46 (leitor bíblico pulado localmente) |
| Smoke em homologação | **55/55** |
| ESLint (módulo e Worker) e TypeScript | sem erros |

Cenários exigidos e onde foram cobertos:

- **Liberação imediata:** API, E2E e smoke.
- **Agendamento futuro e reagendamento:** API e E2E. O E2E confere que o horário fica gravado no fuso da igreja.
- **Cancelamento do agendamento e cancelamento da avaliação:** API e E2E (com motivo).
- **Encerramento automático por horário:** API. O tempo é simulado no banco; a requisição seguinte libera e encerra, sem repetir eventos.
- **Encerramento manual:** API, E2E e smoke.
- **Seleção por classes e por alunos, exclusões e contagem:** API e E2E.
- **Permissões do professor e isolamento entre igrejas:** API, testando todas as 8 operações com professor de outra classe, admin de outra igreja, aluno e pastor. Também no E2E (avaliação mista em somente leitura, publicação recusada) e no smoke.
- **Publicação bloqueada sem questões, sem gabarito e com datas inválidas:** API, E2E e smoke. A API também cobre pontuação, participantes e regras incompatíveis.
- **Preservação da versão publicada:** a questão foi editada no banco depois da publicação, e a versão e a avaliação continuaram iguais. Duplicar gera cópia independente. Os gatilhos impedem UPDATE e DELETE.
- **Proteção do gabarito:** a API do aluno, as rotas de versões e de publicação, e a interceptação de todas as respostas no E2E não expõem gabarito.
- **Fuso horário:**
  - unidade: São Paulo, Manaus, Nova York com e sem horário de verão, virada do dia;
  - E2E: aparelho em Tóquio vê o horário de Brasília;
  - API: ADMIN altera e as outras igrejas não são afetadas.
- **Operações concorrentes:**
  - publicação dupla simultânea gera um único 200 e uma única versão;
  - encerrar e cancelar ao mesmo tempo: um passa, o outro recebe 409;
  - questão editada durante a publicação: 409 e nenhuma versão gravada;
  - versão desatualizada recebe 409.
- **Responsividade:** sem rolagem horizontal no formulário, na publicação, no detalhe, na gestão, no calendário e na lista do aluno. Capturas em celular e desktop.

## 7. Evidências do deploy em homologação

| Item | Valor |
|---|---|
| Commit da API | `a2e1600`, execução [50475210447](https://github.com/Dalton755/ebd-manager/actions/runs/50475210447), check `deploy` com sucesso, smoke 45/45. A migração 0018 foi aplicada no D1 remoto e a saúde passou a mostrar 15 tabelas |
| Commit das telas | `c4a0d4b`, execução [50477075347](https://github.com/Dalton755/ebd-manager/actions/runs/50477075347), check `deploy` com sucesso |
| Health | `revision: avaliacoes-m04`, `d1_connected: true`, `assessment_tables: 15`, `bible_api_configured: true`, `r2_binding_present: true` |
| Smoke | "Permissões em homologação: 55/55 verificações aprovadas", incluindo as 10 novas da Missão 04 |
| Leitor bíblico | ARC, ARA e NAA lidas do D1, 1 chamada à API.Bible (máximo esperado: 2) |
| Conta do PO | `igreja-hml-adve:ADMIN:ATIVO:1`, preservada |

As falhas "Workers Builds: ebd-manager" e "Cloudflare Pages" no mesmo commit são as compilações de branch que já falhavam antes. Elas não publicam produção.

## 8. Limitações

- A resolução da avaliação, o cronômetro, o envio de respostas e o acompanhamento "em andamento" ficam para a Missão 05. A estrutura já está preparada: versão congelada, `versao_publicada_id` nas tentativas e contagem de tentativas em andamento.
- A divulgação de resultados e o ranking estão apenas configurados. A correção e o ranking pertencem às Missões 06 e 07.
- **Encerramento automático:**
  - Ele é gravado na primeira requisição à API de avaliações da igreja depois do horário. Até lá, as telas já calculam a situação correta pelo relógio do servidor.
  - Para quem só depende de abrir o app, o efeito é imediato.
  - Notificações ativas ("a avaliação foi liberada") exigiriam uma tarefa agendada e não fazem parte desta missão.
- O fuso horário é alterado pela API (`PUT /api/avaliacoes/configuracoes`, só ADMIN). A tela de administração para isso pode entrar numa missão futura. O padrão America/Sao_Paulo já vale.
- Professor que abre uma avaliação mista (com classes de outros professores) vê, mas não opera. Isso mantém a regra das Missões 01 e 02.
- A lista da gestão mostra até 200 avaliações por consulta, mesmo limite já existente.

## 9. Pendências e riscos

- **Mudança de regra para o PO aprovar:** avaliações agendadas não são mais editáveis diretamente. A Missão 01 permitia editar rascunhos e agendadas. Agora é preciso usar "Cancelar agendamento", que devolve a avaliação a rascunho. A mudança garante que a versão congelada corresponda exatamente ao que será aplicado.
- **Risco baixo:** a sincronização pelo horário faz uma consulta indexada extra por requisição e só grava quando há itens vencidos.
- **Sem pendência de infraestrutura:** nada novo para configurar no Cloudflare, no Google ou na API.Bible.

## 10. Checklist de validação manual (celular)

**Acesso:** `https://ebd-manager-avaliacoes-hml.nethanel-tec.workers.dev`, entrar com a conta Google do PO (ADMIN da igreja `igreja-hml-adve`) e ir ao menu **Avaliações**.

1. [ ] Em Avaliações, conferir os cartões "Gerenciar avaliações" e "Calendário de avaliações".
2. [ ] Em **Nova avaliação**, conferir as seções Identificação, Público, Disponibilidade, Regras e Divulgação, com o atalho de seções no topo.
3. [ ] Em **Público**, escolher "Classes" e marcar uma classe: o contador de alunos elegíveis muda. Excluir um aluno: o contador diminui. Trocar para "Alunos" e marcar alunos específicos.
4. [ ] Em **Regras**, desligar "Permitir retornar às questões anteriores" com a revisão ligada: aparece o aviso amarelo. Religar.
5. [ ] Salvar o rascunho e tocar **Publicar**: aparece "A avaliação não tem questões", com o link **Corrigir**.
6. [ ] Adicionar uma questão de múltipla escolha **sem** marcar a correta e tocar o ícone de atualizar na publicação: aparece "sem gabarito válido". Marcar a correta.
7. [ ] Com zero pendências, conferir o resumo (questões, pontuação, nota mínima, classes, alunos, início, encerramento, duração, tentativas, consulta bíblica). O botão só habilita depois de marcar "Revisei o resumo…".
8. [ ] Publicar: a situação fica **Disponível** e aparece o cartão "Versão publicada nº 1" com o código de integridade. O botão Editar some.
9. [ ] Criar outra avaliação com **Agendar liberação** para daqui a algumas horas e publicar: a situação fica **Agendada**.
10. [ ] Em **Gerenciar avaliações**, aba Agendadas, usar o menu ⋯ e **Reagendar**, mudar o horário e salvar. Depois **Liberar agora**, **Encerrar** e **Arquivar**, todas com confirmação.
11. [ ] Numa agendada, usar **Cancelar agendamento**: ela volta a Rascunho e pode ser editada.
12. [ ] Numa disponível, usar **Cancelar avaliação** com um motivo: ela aparece no filtro Canceladas e o motivo fica no histórico.
13. [ ] **Duplicar** uma avaliação: abre um rascunho "Cópia de…" com as mesmas questões.
14. [ ] Abrir **Calendário de avaliações**: aparecem os pontos coloridos nos dias. Tocar um dia mostra liberações e encerramentos.
15. [ ] Agendar uma avaliação com encerramento para daqui a 2 minutos, depois de liberada. Esperar e tocar Atualizar: a situação vira **Encerrada** e o histórico mostra "Encerrada no horário previsto · Sistema".
16. [ ] Conferir o histórico de alterações no detalhe (publicação, reagendamento, liberação, encerramento).
17. [ ] (Opcional, com uma conta de aluno de teste) Em Avaliações > "Gerenciar/Minhas avaliações", conferir Disponíveis agora, Próximas e Encerradas, com professor, classe, data e duração. O botão Iniciar continua desativado.

## 11. Commits

- `a2e1600`: feat(avaliacoes): ciclo de vida, publicação com versão imutável e público (Missão 04, API)
- `c4a0d4b`: feat(avaliacoes): telas de configuração, publicação, gestão, calendário e área do aluno (Missão 04)
- (este relatório): docs(avaliacoes): relatório da Missão 04

## 12. Evidências visuais

Estão em `/mnt/project-files/avaliacoes/missao-04/evidencias/` (capturas do E2E em celular e desktop):

| Arquivo | Tela |
|---|---|
| `01-inicio` | Início do módulo |
| `02-formulario-secoes` | Formulário em seções |
| `03-publicacao-pendencias` | Publicação com pendências |
| `04-publicacao-resumo` | Resumo da publicação |
| `05-detalhe-disponivel` | Detalhe de avaliação disponível |
| `06-gestao-agendadas` | Gestão, filtro Agendadas |
| `07-menu-acoes` | Menu de ações |
| `08-confirmar-encerrar` | Confirmação de encerramento |
| `09-confirmar-cancelamento` | Confirmação de cancelamento |
| `10-detalhe-cancelada` | Detalhe de avaliação cancelada |
| `11-calendario` | Calendário |
| `12` a `14` | Desktop |
| `15-aluno-lista` | Lista do aluno |
| `16-aluno-proxima` | Avaliação próxima vista pelo aluno |
| `17-aluno-calendario` | Calendário do aluno |
