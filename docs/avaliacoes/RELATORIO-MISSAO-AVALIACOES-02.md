# Relatório da Missão 02: editor de questões e banco de questões

**Data:** 18/12/2026
**Branch:** `feat/avaliacoes-missao-01`
**Homologação:** https://ebd-manager-avaliacoes-hml.nethanel-tec.workers.dev
**Situação:** implementado, testado e publicado em homologação. Produção e integração ADVE não foram alteradas.

## 1. Funcionalidades implementadas

### Seção "Questões" na tela da avaliação
- Quantidade de questões, pontuação máxima, pontuação distribuída e pontuação disponível, sempre visíveis.
- Indicador "Configuração completa" ou "Configuração incompleta", com a lista de pendências.
- Botões **Adicionar questão**, **Importar do banco de questões** e **Pré-visualizar avaliação**.
- Cada questão em um card próprio, com:
  - mover para cima e para baixo (botões grandes, funcionam no celular);
  - editar, duplicar e excluir (com confirmação);
  - adicionar ao banco.
- Resposta correta destacada em verde no card e no editor.

### Editor de questões (cinco tipos)

| Tipo | O que permite |
|---|---|
| Múltipla escolha | alternativas com letras A, B, C...; adicionar e remover (até 10); uma única correta |
| Múltiplas respostas | várias corretas; correção integral ou proporcional |
| Verdadeiro ou falso | alternativas fixas Verdadeiro e Falso; escolha da correta |
| Discursiva | resposta esperada; critérios de correção; pontuação máxima (a correção manual fica para a missão de correção) |
| Preencher lacunas | botão "Inserir lacuna" (`___`); respostas aceitas por lacuna, com variações; opções para diferenciar maiúsculas e acentos |

Informações complementares disponíveis em todos os tipos:
- referências bíblicas;
- explicação da resposta;
- categoria (com sugestões das já usadas);
- dificuldade (fácil, médio ou difícil);
- obrigatoriedade.

**Referências bíblicas.** As referências usam o mesmo reconhecimento de referências e o mesmo serviço de passagens (`/api/bible/passage`, traduções ARC, ARA e NAA) do leitor da apresentação de lições. Cada referência vira um botão que abre a passagem, com link para a fonte externa.

**Alterações não salvas.** Ao sair do editor com alterações não salvas, o app pede confirmação. Isso vale para a navegação dentro do app e para fechar a aba.

### Distribuição de pontos
- **Automática** (padrão): a pontuação máxima é dividida igualmente, em centésimos. A sobra do arredondamento vai para as primeiras questões, por exemplo 10 pontos em 3 questões dão 3,34 + 3,33 + 3,33. A divisão é refeita ao adicionar, duplicar, excluir ou importar questões, e ao mudar a pontuação máxima.
- **Manual:** a pontuação de cada questão é editada direto no card. O botão "Igualar agora" divide os pontos igualmente sem sair do modo manual.
- Rascunhos incompletos podem ser salvos. Soma diferente da pontuação máxima, questão sem resposta correta, lacunas sem resposta e pontuação zerada aparecem como pendências. Essas pendências deverão impedir a liberação, que será feita na Missão 04.

### Banco de questões (`/avaliacoes/banco`)
- Criar questões direto no banco, ou salvar uma questão de uma avaliação no banco (sem duplicar se ela não mudou).
- Pesquisa por palavra-chave.
- Filtros: categoria, tipo, dificuldade, referência bíblica, trimestre, e ativas ou arquivadas.
- Editar, duplicar, arquivar e reativar. Nada é apagado.
- Seleção múltipla e importação em uma avaliação (a avaliação pode ser escolhida na hora). A importação também pode ser aberta a partir da própria avaliação.
- **A importação cria uma cópia independente.** Alterações futuras no banco não modificam a avaliação, e alterações na avaliação não modificam o banco.
- O banco é compartilhado pelos gestores da mesma igreja. A edição é permitida a quem criou a questão, ao administrador e ao superintendente.

### Pré-visualização (`/avaliacoes/:id/previa`)
- Mostra título, instruções, quantidade de questões, tempo, pontuação, enunciados, alternativas, campo discursivo, lacunas preenchíveis e a navegação entre questões (numeração e botões Anterior e Próxima).
- As respostas ficam só na tela: não cria tentativa, não grava resposta e não gera evento.
- O botão **Ver gabarito** é exclusivo dos gestores. A API recusa o aluno (HTTP 403).

## 2. Segurança e integridade
- **Permissões no backend.** Todas as permissões são validadas no backend:
  - aluno recebe 403 no editor, na pré-visualização e no banco;
  - quem é de outra igreja recebe 404;
  - professor de outra classe recebe 404;
  - quem só pode ler a avaliação recebe 403 ao tentar alterar.
- **Gabarito protegido.** A pré-visualização sem gabarito e a API do aluno não incluem alternativa correta, resposta esperada, critérios, respostas das lacunas nem explicação.
- **Avaliação liberada é bloqueada.** As questões de uma avaliação liberada não podem ser alteradas: cada instrução de escrita repete a condição `status IN ('RASCUNHO','AGENDADA')` no próprio SQL, o que protege também contra corrida.
- **Concorrência.**
  - Cada questão tem `versao`; uma versão desatualizada recebe 409.
  - Questão e alternativas são gravadas em um único lote atômico, protegido por `operacao_id`: não há mistura de alternativas nem auditoria parcial.
  - A reordenação exige a lista completa das questões atuais.
- **Exclusão lógica** (`excluida_em`): preserva o histórico e as cópias.
- **Duplicação e importação** copiam as alternativas com ids novos.
- **Consultas parametrizadas.** Todas as consultas são parametrizadas; a pesquisa escapa `%` e `_`.
- **Auditoria.** Cada operação gera um evento em `avaliacao_eventos`, exibido no histórico da avaliação:
  - QUESTAO_CRIADA, QUESTAO_ATUALIZADA, QUESTAO_DUPLICADA, QUESTAO_EXCLUIDA;
  - QUESTOES_REORDENADAS, QUESTOES_IMPORTADAS, QUESTAO_ENVIADA_BANCO, PONTUACAO_DISTRIBUICAO;
  - BANCO_QUESTAO_*.

## 3. Migration

As tabelas `avaliacao_questoes` e `avaliacao_alternativas`, criadas na Missão 01, foram reaproveitadas. Não foi criada nenhuma tabela nova.

`d1/migrations/0016_avaliacoes_questoes.sql` contém somente `ADD COLUMN`, com valor padrão, e `CREATE INDEX IF NOT EXISTS`:

- `avaliacoes.distribuicao_pontos` (AUTOMATICA ou MANUAL; padrão AUTOMATICA)
- `avaliacao_questoes`:
  - `categoria`
  - `dificuldade`
  - `correcao_modo`
  - `criterios_correcao`
  - `trimestre_id`
  - `arquivada_em`
  - `atualizado_por`
  - `operacao_id`
- índices `idx_avaliacao_questoes_banco_lista` e `idx_avaliacao_questoes_origem`

O Worker aplica as mesmas colunas sob demanda quando faltam; o teste garante que as duas formas produzem o mesmo esquema. A migration foi aplicada no D1 de homologação pelo workflow. Nenhum dado foi alterado ou removido, e as avaliações existentes ficaram com distribuição AUTOMATICA.

## 4. Arquivos

**Criados (backend):**
- `worker/assessment-questions-core.mjs`: regras puras (validação, pendências, distribuição, visões com e sem gabarito)
- `worker/assessment-questions.mjs`: API de questões, banco, distribuição e pré-visualização
- `d1/migrations/0016_avaliacoes_questoes.sql`
- `scripts/gerar-migracao-avaliacoes-questoes.mjs`

**Criados (frontend):**
- `src/modules/assessments/pages/QuestionEditorPage.tsx`
- `src/modules/assessments/pages/QuestionBankPage.tsx`
- `src/modules/assessments/pages/AssessmentPreviewPage.tsx`
- `src/modules/assessments/components/QuestionEditor.tsx`
- `src/modules/assessments/components/QuestionsSection.tsx`
- `src/modules/assessments/components/BibleReference.tsx`
- `src/modules/assessments/components/form.tsx`
- `src/modules/assessments/services/QuestionService.ts`
- `src/modules/assessments/questionFormat.ts`
- `src/modules/assessments/ui.ts`
- `src/modules/assessments/useUnsavedChanges.ts`

**Criados (testes):**
- `tests/assessment-questions-core.test.mjs`
- `tests/assessment-questions-api.test.mjs`
- `tests/helpers/assessment-fixture.mjs`

**Modificados:**
- `worker/assessment-schema.mjs`: colunas novas e aplicação sob demanda
- `worker/assessments-preview.mjs`: rotas novas e redistribuição ao mudar a pontuação máxima
- `worker/d1-preview.mjs`: revisão `avaliacoes-m02`
- `src/modules/assessments/pages/AssessmentDetailPage.tsx`: seção Questões e rótulos do histórico
- `src/modules/assessments/pages/AssessmentsHomePage.tsx`: card "Banco de questões" liberado
- `src/modules/assessments/types.ts`
- `src/app/router/index.tsx`: 6 rotas novas, todas com `GERENCIAR_AVALIACOES`
- `tests/assessment-schema.test.mjs`
- `scripts/hml-smoke-permissoes.mjs`: 6 verificações novas
- `d1/hml/bootstrap-homologacao.sql`: regenerado

## 5. Commits
- `39706fe` feat(avaliacoes): API de questões, banco de questões e pré-visualização (Missão 02)
- `947afe4` feat(avaliacoes): editor de questões, banco de questões e pré-visualização na interface (Missão 02)
- o commit deste relatório

## 6. Testes executados e resultados

| Suíte | Resultado |
|---|---|
| `npm test` (unitários e integração sobre D1 simulado) | **61/61** (eram 47; 14 novos) |
| Smoke de permissões na homologação real (workflow) | **26/26** (eram 20; 6 novos da Missão 02) |
| E2E local com Chrome em celular (390 px e 360 px) e desktop (1366 px), Worker com D1 local e migrations reais | **26/26** verificações, 22 capturas de tela |
| TypeScript, ESLint do módulo e build | sem erros |

**Cobertura dos testes pedidos:**
- criação dos cinco tipos, edição, duplicação, exclusão e reordenação;
- distribuição automática (com arredondamento) e distribuição manual;
- validação de pontuação e de alternativas;
- banco, pesquisa e filtros;
- importação e independência entre original e cópia, nos dois sentidos;
- pré-visualização sem gravação;
- proteção do gabarito;
- isolamento entre igrejas e permissões por classe;
- concorrência (edição simultânea e corrida entre leitura e gravação);
- responsividade (sem rolagem horizontal em 360 px);
- regressão das Missões 01 e 01.1: os 47 testes anteriores, formulário, hub e tela inicial.

**Falhas encontradas pelo E2E e corrigidas antes da entrega:**
1. O botão "Continuar editando" do aviso de alterações não salvas ficava dentro do formulário e **salvava** a questão. O aviso passou para fora do formulário.
2. Botões que no celular mostram só o ícone (Duplicar, Excluir, Filtros, Nova questão) não tinham nome acessível. Receberam `aria-label`.

## 7. Evidências do deploy
- Execução: https://github.com/Dalton755/ebd-manager/actions/runs/50402942416 (commit `947afe4`), concluída com sucesso.
- Health: revisão `avaliacoes-m02`, D1 conectado, 12 tabelas de avaliações, schema de login pronto, secrets do Google presentes.
- Migrations aplicadas no D1 `73e9787f-cbb0-4a3f-b4c4-63c76027c35d`.
- OAuth: o Google aceitou o cliente correto e a URI de redirecionamento; um `state` forjado foi recusado com 400.
- Sua conta continua ADMIN ATIVO da ADVE-HML: `igreja-hml-adve:ADMIN:ATIVO:1`.
- As verificações automáticas "Workers Builds: ebd-manager" e "Cloudflare Pages" continuam falhando nesta branch, igual aos commits anteriores. São builds de branch da integração Git e não publicam em produção.
- As capturas de tela estão em `avaliacoes/missao-02/evidencias/`.

## 8. Pendências (para as próximas missões)
- Bloquear a liberação quando houver pendências: o indicador e a API já existem, e a liberação real é da Missão 04.
- Correção automática das respostas (integral ou proporcional; lacunas com regras de maiúsculas e acentos) e correção manual das discursivas: missões de realização e correção.
- A reordenação usa botões de subir e descer, escolhidos por serem confiáveis no celular. Não há arrastar e soltar.
- Importação de PDF e DOCX não foi iniciada, como pedido.

## 9. Riscos
- **Ordem migration/deploy.** A migration 0016 usa `ADD COLUMN`. Se o Worker da Missão 02 rodar antes da migration em outro ambiente, ele próprio cria as colunas, e depois `migrations apply` da 0016 falharia por coluna duplicada. Na homologação o workflow aplica a migration antes do deploy, então não ocorre. Para a produção, futuramente, a migration deve ser aplicada antes do deploy.
- **Leitor bíblico na homologação.** As passagens vêm do mesmo serviço da apresentação de lições. Se a chave da API bíblica não estiver configurada na homologação, a janela mostra um aviso e o link externo continua funcionando. Isso não foi verificado na homologação, porque este ambiente não acessa o endereço dela.
- **Corrida na distribuição automática.** A redistribuição roda logo após cada alteração. Em edições simultâneas da mesma avaliação, a última redistribuição lê o estado final e corrige a soma.
- **Ids da ADVE-HML.** Alguns módulos anteriores (Classes, Aulas, Pessoas, Presenças) validam ids no formato UUID e podem recusar os ids textuais da igreja ADVE-HML. O módulo Avaliações aceita esses ids. Isso é anterior à Missão 02 e não foi alterado.

## 10. Checklist de validação manual

Entre em https://ebd-manager-avaliacoes-hml.nethanel-tec.workers.dev com sua conta Google (ADMIN da ADVE-HML).

| # | Caminho | Como testar | Resultado esperado |
|---|---|---|---|
| 1 | Menu → Avaliações → **Nova avaliação** | Crie uma avaliação com 10 pontos | Abre a tela da avaliação, com a seção **Questões** vazia e "Configuração incompleta" |
| 2 | Avaliação → Questões → **Adicionar questão** | Múltipla escolha: enunciado, 4 alternativas, toque no círculo da correta, referência "Gênesis 6:14", dificuldade Fácil → **Salvar e adicionar outra** | A correta fica verde; o formulário reinicia para a próxima questão |
| 3 | mesmo editor | Tipo **Verdadeiro ou falso** → marque Verdadeiro → salvar e adicionar outra | Questão salva |
| 4 | mesmo editor | Tipo **Preencher lacunas**: digite o texto, toque em **Inserir lacuna**, cadastre "Belém" e a variação "Belem" | Aparece "Lacuna 1" com as duas respostas |
| 5 | mesmo editor | Tipo **Discursiva** com resposta esperada e critérios → salvar e adicionar outra | Questão salva |
| 6 | mesmo editor | Tipo **Múltiplas respostas** com 2 corretas, correção **Proporcional** → **Salvar questão** | Volta à avaliação com 5 questões de 2 pontos cada e "Configuração completa" |
| 7 | cards das questões | Use as setas ↑ ↓, **Duplicar** e **Excluir** (confirme) | Ordem, cópia e exclusão aplicadas; a pontuação se redistribui sozinha |
| 8 | Questões → Distribuição de pontos → **Manual** | Mude a pontuação de uma questão no próprio card | "Disponível" fica diferente de zero e aparece a pendência; **Igualar agora** fecha a soma |
| 9 | card → **Editar** | Altere o texto e toque em "Voltar à avaliação" sem salvar | Aparece "Sair sem salvar?"; "Continuar editando" mantém você no editor sem salvar |
| 10 | card → **Adicionar ao banco** | Toque uma vez | Mensagem "Questão adicionada ao banco" |
| 11 | Avaliações → **Banco de questões** | Pesquise uma palavra e use os **Filtros** (tipo, dificuldade, categoria, referência, trimestre) | A lista filtra; "Ver alternativas e gabarito" mostra a correta |
| 12 | Banco → **Nova questão**; depois **Editar**, **Duplicar**, **Arquivar** | Crie, edite, duplique e arquive uma questão | A arquivada some das ativas e aparece em Filtros → "Questões arquivadas", onde pode ser reativada |
| 13 | Avaliação → **Importar do banco de questões** | Marque 2 questões → **Importar** | Volta à avaliação com as 2 questões no final |
| 14 | Banco → edite a questão original importada | Mude o enunciado no banco e volte à avaliação | A questão da avaliação **não** muda |
| 15 | Avaliação → **Pré-visualizar avaliação** | Navegue pelos números e por Anterior e Próxima, responda e toque em **Ver gabarito** | Respostas corretas em verde, respostas das lacunas e explicações; o histórico da avaliação não registra nada |
| 16 | Questão com referência bíblica → toque no botão da referência | Leitura da passagem | Abre a janela do leitor bíblico (ou um aviso com o link externo, se a API bíblica não estiver configurada na homologação) |
| 17 | Aluno (opcional, com outra conta) | Abrir `/avaliacoes/banco` | Volta para a tela inicial, sem acesso |
| 18 | Celular | Repita os itens 2, 7 e 15 no celular | Sem rolagem lateral; botões fáceis de tocar; barra de salvar sempre visível |
