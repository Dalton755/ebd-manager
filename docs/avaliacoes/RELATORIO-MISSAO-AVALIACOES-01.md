# RELATÓRIO — MISSÃO 01 — Fundação do módulo de Avaliações

Data: 18/12/2026
Repositório: `Dalton755/ebd-manager`
Branch de trabalho: `feat/avaliacoes-missao-01`
Branch de homologação: `migration/ebd-d1-preview` (atualizado por avanço rápido, sem reescrever histórico)
Produção (`main`): **não alterada**

## 1. Objetivo da missão

Analisar o código existente, validar autenticação e permissões, criar as migrations do módulo, implementar as APIs iniciais com validação no backend e criar o menu de Avaliações por perfil, entregando a versão em homologação.

## 2. Ambientes confirmados

| Item | Valor encontrado |
|---|---|
| Worker de homologação | `ebd-manager-d1-preview` (Workers Builds publica a cada push em `migration/ebd-d1-preview`) |
| Banco de homologação | `ebd-manager-db-preview` (binding `DB`) |
| R2 de homologação | `ebd-manager-media-preview` (binding `MEDIA`) |
| Worker de produção | `ebd-manager` (branch `main`, banco `ebd-manager-db-prod`) |
| Autenticação | Google OAuth no D1 (`worker/auth-preview.mjs`), sessão por cookie `__Host-ebd_session`. **Login por e-mail e senha não está migrado para o D1**: a tela chama `supabase.auth.signInWithPassword`, cujo cliente foi desativado (`src/shared/lib/supabase/client.ts`) e responde "Funcionalidade ainda em migração". Isso vale tanto para `main` quanto para homologação e é anterior a esta missão. |
| Frontend | React 19 + Vite + Tailwind; rotas em `src/app/router/index.tsx`; permissões em `src/shared/auth/permissions.ts` |
| Testes existentes | `node --test tests/*.test.mjs` (22 testes, todos passando antes da alteração) |

Observação: `migration/ebd-d1-preview` está **atrás** de `main` em algumas correções de notificações já publicadas em produção (situação anterior a esta missão). O módulo foi construído sobre o branch de homologação para não alterar o que já estava publicado lá.

## 3. Funcionalidades implementadas

### Banco de dados (D1)
- Migration `0015_avaliacoes.sql`, **não destrutiva** (somente `CREATE ... IF NOT EXISTS`), com 12 tabelas:
  `avaliacoes`, `avaliacao_classes`, `avaliacao_documentos`, `avaliacao_questoes`, `avaliacao_alternativas`, `avaliacao_tentativas`, `avaliacao_respostas`, `avaliacao_correcoes`, `avaliacao_resultados`, `avaliacao_eventos` (auditoria), `avaliacao_notificacoes_enviadas` (controle de duplicidade, Missão 08) e `avaliacao_configuracoes` (visibilidade do ranking, Missão 07).
- Isolamento por igreja com **chaves estrangeiras compostas** `(igreja_id, id)`: uma avaliação não pode apontar para classe, pessoa, trimestre ou questão de outra igreja nem por erro de código.
- Restrições: situação, modo de liberação, nota mínima ≤ pontuação máxima, encerramento posterior à liberação, liberação agendada exige data, faixas de duração/tentativas, uma única tentativa em andamento por aluno (índice único parcial), prazo da tentativa posterior ao início.
- Índices para listagem, agenda de liberação/encerramento, prazos de tentativas, banco de questões e ranking.
- `created_at`/`updated_at`, `criado_por`/`atualizado_por`, `versao` (concorrência otimista) e `chave_idempotencia`.
- O Worker aplica o mesmo esquema sob demanda (`worker/assessment-schema.mjs`), porque o Workers Builds não executa `wrangler d1 migrations apply`. A criação só acontece após uma sessão autenticada acessar `/api/avaliacoes`. Um teste garante que a migration versionada e o esquema do Worker são idênticos.

### API `/api/avaliacoes` (validação integral no backend)
| Método e rota | Função | Perfis |
|---|---|---|
| `GET /api/avaliacoes/escopo` | Perfil, capacidades, menu, classes, congregações e trimestres permitidos | Todos com acesso |
| `GET /api/avaliacoes?status=&classe_id=&trimestre_id=` | Lista filtrada pelo escopo | Gestores; aluno vê só `LIBERADA`/`ENCERRADA` da própria classe |
| `POST /api/avaliacoes` | Cria rascunho (aceita `Idempotency-Key`) | Admin, Superintendente, Professor |
| `GET /api/avaliacoes/:id` | Detalhe (visão do aluno sem gabarito nem dados internos) | Conforme escopo |
| `PATCH /api/avaliacoes/:id` | Altera configurações; exige `versao` (409 se desatualizada) | Quem pode editar |
| `POST /api/avaliacoes/:id/arquivar` | Arquiva (nada é apagado) | Quem pode editar |
| `GET /api/avaliacoes/:id/eventos` | Histórico de auditoria | Gestores com acesso à avaliação |

Regras de escopo:
- **Administrador e Superintendente**: toda a igreja.
- **Professor**: classes em que está vinculado (`pessoas.classe_id`) ou escalado em alguma aula (`aulas.professor_id`). Só altera avaliações que criou e cujas classes estejam todas sob sua responsabilidade.
- **Aluno**: somente avaliações liberadas/encerradas da própria classe; não cria nem altera.
- **Pastor e Secretário**: sem acesso ao módulo nesta etapa (não constam na especificação).
- Proteções adicionais: verificação de `Origin` em métodos de escrita, IDs validados por expressão regular, consultas sempre parametrizadas, respostas `no-store`.

### Interface
- Item **Avaliações** no menu lateral (gestores no bloco administrativo; alunos na área do aluno). A navegação inferior do celular não foi alterada.
- **Central de Avaliações** (`/avaliacoes`): indicadores (rascunhos, agendadas, liberadas, encerradas) e os nove cartões do menu. Cada perfil vê somente os seus. Recursos das próximas missões aparecem identificados como "Em breve", sem links.
- **Nova avaliação / Editar** (`/avaliacoes/nova`, `/avaliacoes/:id/editar`): título, descrição, instruções, congregação, múltiplas classes, trimestre, aula relacionada, liberação manual/agendada, datas, duração, tentativas, pontuação máxima, nota mínima, exibição do resultado, embaralhamento e permissão do leitor bíblico (com aviso de que controla apenas os recursos do aplicativo).
- **Listas** (`/avaliacoes/lista/disponiveis` e `/avaliacoes/lista/historico`) com filtro por situação.
- **Detalhe do gestor** (`/avaliacoes/:id`): resumo, configurações, editar, arquivar com confirmação e histórico de alterações.
- **Tela do aluno antes de iniciar** (seção 8): título, professor, número de questões, tempo, pontuação máxima, tentativas disponíveis, instruções e botão "Iniciar avaliação" (desabilitado até a Missão 05).
- Mobile first: alvos de toque ≥ 44 px, barra de ações fixa compatível com a navegação inferior, foco visível e contraste adequado.

## 4. Arquivos criados
- `d1/migrations/0015_avaliacoes.sql`
- `worker/assessment-schema.mjs`
- `worker/assessment-core.mjs`
- `worker/assessments-preview.mjs`
- `scripts/gerar-migracao-avaliacoes.mjs`
- `src/modules/assessments/types.ts`
- `src/modules/assessments/format.ts`
- `src/modules/assessments/useAssessmentScope.ts`
- `src/modules/assessments/services/AssessmentService.ts`
- `src/modules/assessments/components/shared.tsx`
- `src/modules/assessments/pages/AssessmentsHomePage.tsx`
- `src/modules/assessments/pages/AssessmentListPage.tsx`
- `src/modules/assessments/pages/AssessmentFormPage.tsx`
- `src/modules/assessments/pages/AssessmentDetailPage.tsx`
- `tests/helpers/d1-sqlite.mjs`
- `tests/assessment-schema.test.mjs`
- `tests/assessment-core.test.mjs`
- `tests/assessments-api.test.mjs`

## 5. Arquivos modificados
- `worker/d1-preview.mjs`: 2 linhas (import e rota `/api/avaliacoes`).
- `src/app/router/index.tsx`: 5 rotas novas.
- `src/shared/auth/permissions.ts`: permissões `VER_AVALIACOES` e `GERENCIAR_AVALIACOES`.
- `src/shared/components/layout/Sidebar.tsx`: item Avaliações.

Nenhum arquivo de autenticação, presença, aulas, notificações, financeiro ou configuração (`wrangler.jsonc`) foi alterado.

## 6. Migrations executadas
- `0015_avaliacoes.sql` aplicada com sucesso via `wrangler d1 migrations apply --local` (D1 local do Wrangler 4) junto com as migrations 0001–0012 existentes.
- Homologação: as tabelas são criadas automaticamente na primeira requisição autenticada a `/api/avaliacoes`. Para registrar a migration também em `d1_migrations`, quando desejar: `npx wrangler d1 migrations apply ebd-manager-db-preview --remote` (seguro, por usar `IF NOT EXISTS`).
- Produção: **nenhuma migration executada**.

## 7. Commits realizados
- `2136f16` feat(avaliacoes): esquema D1, API inicial e testes de permissões
- `caf3253` feat(avaliacoes): menu por perfil, criação e edição de configurações
- Commit deste relatório (adicionado em `docs/avaliacoes/`)

## 8. Testes executados e resultados

| Suíte | Testes | Resultado |
|---|---|---|
| Testes existentes (regressão) | 22 | ✅ todos passando |
| `assessment-schema.test.mjs`: migration idêntica ao esquema do Worker, somente CREATE, idempotência, preservação de dados, `foreign_key_check`, restrições | 3 | ✅ |
| `assessment-core.test.mjs`: menu/capacidades por perfil, validações, atualização parcial, regra de edição do professor, visão do aluno sem dados internos | 7 | ✅ |
| `assessments-api.test.mjs`: integração e segurança sobre D1 simulado | 10 | ✅ |
| **Total `npm test`** | **42** | **✅ 42/42** |
| `npm run build` (tsc + vite) | — | ✅ |
| CI do GitHub (`build`) no commit publicado | — | ✅ success |
| Workers Builds `ebd-manager-d1-preview` no commit `caf3253` | — | ✅ success |
| ESLint nos arquivos novos | — | ✅ sem erros |

Cobertura de segurança e permissões na integração:
- sem sessão → 401; Pastor → 403; `Origin` estranho → 403; aluno criando → 403;
- professor não cria para classe de outro professor, de outra igreja nem com aula de outra classe;
- **isolamento entre igrejas**: admin de outra igreja recebe 404 em leitura, listagem e alteração;
- **restrição entre classes**: professor de outra classe não vê nem altera; aluno de outra classe ou igreja recebe 404;
- aluno não vê rascunhos; a visão do aluno **não contém gabarito**, explicação, resposta esperada, alternativas corretas, autor interno nem versão;
- **envio duplicado**: duas criações simultâneas com a mesma `Idempotency-Key` geram um único registro;
- **concorrência**: versão desatualizada → 409; duas edições simultâneas → uma vence e a outra recebe 409; alteração concorrente entre leitura e gravação não aplica classes nem auditoria parciais;
- avaliação liberada não pode ser editada nem arquivada antes do encerramento; arquivamento não apaga dados;
- entradas maliciosas (injeção SQL na rota e filtros, corpo inválido, chave de idempotência inválida) retornam 400.

Teste ponta a ponta local (Worker real no Wrangler/Miniflare + D1 local + Google Chrome):
- Professor no celular (390×844): abriu a central, criou avaliação para "Adultos" (a classe "Jovens", de outro professor, não aparece), editou o título, conferiu o histórico "Configurações alteradas" e a lista.
- Administrador no desktop (1366×900): central com indicadores e lista recente; detalhe com histórico.
- Aluno no celular: menu restrito (Disponíveis, Em andamento, Resultados, Histórico); rascunho → 404; criação → 403; `/avaliacoes/nova` redireciona para `/inicio`; após liberar, viu a tela de apresentação com professor, tempo, pontuação e tentativas.
- Regressão visual: Início, Minhas aulas, Aulas e Dashboard carregaram normalmente.
- Nenhum erro de JavaScript no console.
- Capturas de tela: `/mnt/project-files/avaliacoes/missao-01/evidencias/`.

Defeito encontrado e corrigido durante os testes: a barra "Salvar" ficava atrás da navegação inferior do celular. Ela passou a ser fixada dentro da área de conteúdo.

## 9. Pendências
1. **Teste ao vivo na homologação**: o publicado foi confirmado pelo Workers Builds, mas este ambiente de trabalho não tem acesso de rede a `*.workers.dev`. A validação com login real (Google e e-mail/senha) precisa ser feita no aparelho, seguindo o checklist abaixo.
2. **Login por e-mail e senha no D1**: não existe endpoint de senha no Worker. O fluxo atual depende do Supabase desativado, então esse login não funciona em homologação nem em produção (situação anterior a esta missão). Como a especificação exige testar esse login e proíbe Supabase, recomenda-se implementá-lo no Worker (hash PBKDF2 via Web Crypto, gratuito) em uma missão própria, com sua autorização.
3. **Vínculo Superintendente → classes**: o cadastro atual não registra quais classes estão sob cada superintendente. Por isso ele atua na igreja inteira. Se quiser restringir, criar esse vínculo é uma decisão de produto para uma próxima missão.
4. Pastor e Secretário estão sem acesso ao módulo (não constam na especificação). Ajustável se desejado.
5. Recursos marcados "Em breve" serão entregues nas Missões 02 a 09 (editor de questões, importação, liberação, ambiente do aluno, correção, gestão, notificações e validação final).
6. Ao promover para produção no futuro, será preciso integrar com `main`, que está à frente do branch de homologação em correções de notificações (situação anterior). Os arquivos do módulo são, em sua maioria, novos, o que facilita essa integração.

## 10. Riscos identificados
- **Workers Builds do Worker de produção** também gera uma *versão de pré-visualização* (não publicada) a cada push no branch de homologação, como já acontecia antes desta missão. Essas versões usam os bindings de produção. O módulo só cria tabelas após uma sessão autenticada, e os cookies `__Host-` não são compartilhados entre domínios, o que torna improvável qualquer escrita no banco de produção por essa via. Mesmo assim, recomenda-se desativar as pré-visualizações de branches no Worker `ebd-manager` em Cloudflare → Workers → ebd-manager → Settings → Builds.
- O lint global do repositório já tinha 166 erros antes desta missão. Os arquivos novos estão limpos. Em `Sidebar.tsx`, os dois itens novos seguem o padrão existente (componente declarado dentro do render), que o lint já apontava.
- O esquema sob demanda é verificado uma vez por instância do Worker (uma consulta leve a `sqlite_master`).

## 11. Endereço de homologação
https://ebd-manager-d1-preview.rochadalton00.workers.dev

## 12. Checklist de validação manual

| # | Perfil | Caminho no aplicativo | Resultado esperado |
|---|---|---|---|
| 1 | Qualquer | Entrar com Google | Login normal, sem alteração |
| 2 | Qualquer | Entrar com e-mail e senha | Hoje exibe "Funcionalidade ainda em migração" (situação anterior, ver pendência 2) |
| 3 | Professor | Menu → **Avaliações** | Central com indicadores e 9 cartões; 6 marcados "Em breve" |
| 4 | Professor | Avaliações → **Nova avaliação** | Só aparecem as classes do professor |
| 5 | Professor | Preencher título e classe → **Salvar rascunho** | Abre o detalhe com situação "Rascunho", versão 1 |
| 6 | Professor | Detalhe → **Editar configurações** → alterar → salvar | Versão 2 e evento "Configurações alteradas" no histórico |
| 7 | Professor | Tocar duas vezes rapidamente em "Salvar rascunho" | Apenas uma avaliação criada |
| 8 | Professor | Abrir a mesma avaliação em duas abas, salvar nas duas | A segunda aba recebe "alterada por outra pessoa" |
| 9 | Superintendente | Menu → Avaliações → **Avaliações disponíveis** | Vê as avaliações de todas as classes da igreja |
| 10 | Administrador | Detalhe → **Arquivar** | Some de "Disponíveis" e aparece em **Histórico** |
| 11 | Aluno | Menu → **Avaliações** | Apenas Disponíveis, Em andamento, Resultados e Histórico |
| 12 | Aluno | Avaliações → Avaliações disponíveis | Lista vazia enquanto houver só rascunhos |
| 13 | Aluno | Digitar `/avaliacoes/nova` na barra de endereço | Redireciona para o Início |
| 14 | Admin de outra igreja | Abrir o link de uma avaliação da igreja A | "Avaliação não encontrada" |
| 15 | Todos | Início, Aulas, Presenças, Notificações | Funcionando como antes |
| 16 | Celular | Formulário de nova avaliação | Botão "Salvar" visível acima da barra inferior |
