# RELATÓRIO — MISSÃO 01.1 — Correção do `auth_unavailable` e nova homologação

Data: 18/12/2026
Branch: `feat/avaliacoes-missao-01` (último commit publicado: `d274c1b`)
**Novo endereço de homologação: https://ebd-manager-avaliacoes-hml.nethanel-tec.workers.dev**
Produção: **não alterada** (`main` continua em `f9cc9d3`). Integração ADVE: **não alterada** (`feature/integracao-adve` em `af8a41a`, Worker `ebd-manager-hml`, secrets `EBD_HML_*`).

## 1. Causa raiz

| Verificação | Resultado |
|---|---|
| Ocorrências de `auth_unavailable` | Uma só: o `catch` genérico de `auth()` em `worker/auth-preview.mjs`. Qualquer exceção no login caía ali, sem indicar a causa. |
| Condição que disparava | O `/api/health` do Worker antigo `ebd-manager-d1-preview` respondia `binding_present: true` e `d1_connected: false`, ou seja, falhava até num `SELECT 1`. O binding `DB` aponta para um D1 (`933a9792…`) que não responde mais. Toda consulta de sessão quebrava, inclusive `/api/auth/session`, que respondia 503 `auth_unavailable`. |
| Deploy | Os três builds do Workers Builds para `ebd-manager-d1-preview` feitos hoje falharam. O Worker continuava na versão de 07/12 (`contributions-sandbox-v27`). |
| Regressão da Missão 01? | **Não.** O código de autenticação não mudou desde 06/12, e a Missão 01 nem chegou a entrar no ar naquele Worker. |
| Credenciais OAuth | O workflow usava o cliente `479797786493…`, herdado da integração ADVE. O cliente correto do EBD Manager é `879841600680-7ulu7jn3…`, informado pelo Product Owner. Nenhum client ID estava fixado no código nem no Wrangler: o único lugar era o workflow. |
| Sessão e cookies | `__Host-ebd_session` com `Secure`, `HttpOnly` e `SameSite=Lax`. PKCE S256 e `state` estão intactos. A origem agora vem de `APP_ORIGIN`. |

Correção na mensagem da Missão 01: ela dizia que o build da homologação tinha passado. O build falhou, e a mensagem foi corrigida.

## 2. Solução implementada

1. **Novo Worker de homologação** `ebd-manager-avaliacoes-hml`, na conta Cloudflare `8b569e83…`, ligado ao **novo D1 `73e9787f-cbb0-4a3f-b4c4-63c76027c35d`** autorizado pelo Product Owner (`wrangler.hml-avaliacoes.jsonc`).
   - Não tem Cron, service binding do Kerygma nem chaves do Asaas: não sai nenhum lembrete ou cobrança real da homologação.
   - O bucket R2 `ebd-manager-media-hml` é usado se existir e criado se faltar. Nada é apagado.
   - Usei um Worker com nome próprio para **não sobrescrever o `ebd-manager-hml` da integração ADVE**.
2. **Workflow `.github/workflows/deploy-hml-avaliacoes.yml`**, disparado por push em `feat/avaliacoes-*`. Ele executa, nesta ordem:
   1. testes e build;
   2. conferência da conta, do D1 e do R2;
   3. esquema de login (somente na homologação), migrations e dados fictícios;
   4. deploy;
   5. secrets do Google;
   6. promoção da conta indicada a ADMIN;
   7. verificação pós-deploy;
   8. teste de permissões ponta a ponta;
   9. validação do OAuth no Google.
3. **OAuth:**
   - o client ID público passou a ser `879841600680-7ulu7jn3…apps.googleusercontent.com`;
   - o secret é exclusivo desta homologação: **`EBD_AVALIACOES_HML_GOOGLE_CLIENT_SECRET`**;
   - o redirect URI é `https://ebd-manager-avaliacoes-hml.nethanel-tec.workers.dev/api/auth/google-callback`.
4. **Origem configurável:** `auth-preview.mjs` e `contributions-preview.mjs` leem `APP_ORIGIN`, validada para aceitar somente `https://host`. Sem essa variável, o comportamento anterior continua igual.
5. **Diagnóstico seguro:**
   - `auth_unavailable` agora informa a etapa (`session_lookup`, `user_create`…) e a categoria da falha (`missing_table:…`, `missing_unique_index`, `network`…), nunca valores;
   - `/api/health` mostra o esquema de login, a presença dos secrets do Google apenas como sim/não e o total de tabelas de avaliações.
6. **Banco novo:**
   - `d1/hml/0000_auth_bootstrap.sql` cria as tabelas de login, que nunca fizeram parte das migrations;
   - `d1/hml/seed-homologacao.sql` carrega dados fictícios: Igreja Homologação, Outra Igreja, classes Adultos, Jovens e outra, e o 4º trimestre de 2026;
   - `d1/hml/promover-admin.sql` promove a conta indicada no secret `EBD_HML_ADMIN_EMAIL`;
   - `d1/hml/bootstrap-homologacao.sql` reúne tudo para uso manual.
7. Migration de avaliações **renumerada para `0015_avaliacoes.sql`**, porque `0014` é a da integração ADVE. O conteúdo não mudou.
8. Ícones PWA gerados no build passaram a ser ignorados pelo Git.

## 3. Migrations executadas (somente no novo D1 de homologação)
- `d1/hml/0000_auth_bootstrap.sql` (idempotente);
- `wrangler d1 migrations apply`: `0001` a `0012` e `0015_avaliacoes.sql`;
- dados fictícios e promoção da conta do Product Owner (**1 administrador** na Igreja Homologação).
- Contagem após o deploy: 4 igrejas, 6 classes, 12 pessoas, 8 usuários. Duas igrejas e três classes de outro conjunto fictício já estavam no banco e foram preservadas.

## 4. Evidências do deploy final (commit `d274c1b`, job `deploy` = **success**)
- Health: `d1_connected: true`, `assessment_tables: 12`, `auth.schema_ready: true`, `google_client_id_configured: true`, `google_client_secret_configured: true`, `request_origin_matches: true`.
- OAuth: o Google respondeu `invalid_grant` a um código falso, o que confirma que o par client ID + secret é válido. A URL de autorização tem o client ID idêntico caractere por caractere, o redirect confere, há `state` e PKCE S256, e **o Google aceitou o cliente e o redirecionamento**.
- Proteção de `state`: um retorno com `state` forjado dá HTTP 400 `invalid_oauth_state`, sem criar sessão.
- `/api/avaliacoes` sem sessão: **401**.
- **Permissões ponta a ponta na homologação publicada: 20/20 verificações aprovadas**. O teste usa perfis fictícios com sessões temporárias de token aleatório, que nunca é impresso. As sessões são removidas ao final.
  - sessão válida e perfil ADMIN em `/api/auth/profile`;
  - admin e superintendente veem as 2 classes da igreja; professor vê só a própria; aluno tem menu restrito e não cria;
  - admin de outra igreja não vê classes, não lê e não altera avaliações da igreja A;
  - professor cria para a própria classe, mas não para a de outro professor; envio duplicado gera uma única avaliação;
  - aluno não vê rascunho; aluno de outra classe não vê a avaliação;
  - superintendente edita com controle de versão; versão desatualizada recebe 409; auditoria registra criação e alteração;
  - administrador arquiva sem apagar; sem sessão a resposta é 401; origem estranha recebe 403.
- Testes automatizados locais: **47/47** passando (eram 22 antes da Missão 01). `npm run build` OK.

## 5. Arquivos criados ou modificados nesta missão
Criados:
- `wrangler.hml-avaliacoes.jsonc`
- `.github/workflows/deploy-hml-avaliacoes.yml`
- `scripts/hml-google-oauth.py` (adaptado da integração ADVE)
- `scripts/hml-smoke-permissoes.mjs`
- `scripts/gerar-bootstrap-homologacao.mjs`
- `d1/hml/0000_auth_bootstrap.sql`
- `d1/hml/bootstrap-homologacao.sql`
- `d1/hml/seed-homologacao.sql`
- `d1/hml/promover-admin.sql`
- `tests/auth-diagnostics.test.mjs`

Modificados:
- `worker/auth-preview.mjs`
- `worker/contributions-preview.mjs`
- `worker/d1-preview.mjs` (health)
- `d1/migrations/0014_avaliacoes.sql` → `0015_avaliacoes.sql`
- `scripts/gerar-migracao-avaliacoes.mjs`
- `tests/assessment-schema.test.mjs`
- `.gitignore`

## 6. Commits
`88ba2b1`, `1e5c105`, `b6f9242`, `efe4788`, `e4ab7fa`, `da47026`, `a6ffdc6`, `0b00fbe`, `ec5e672`, `d274c1b`.

## 7. Pendências e riscos
1. **Worker antigo `ebd-manager-d1-preview`:** segue quebrado, ligado ao D1 que não responde. O branch `migration/ebd-d1-preview` recebeu os commits da Missão 01 até `88ba2b1`, mas nenhum desses deploys entrou no ar. Recomendo desativar o Workers Builds desse Worker ou apontá-lo para um banco válido, quando quiser.
2. **Login por e-mail e senha** continua sem implementação no D1. A situação é anterior a esta missão, conforme o relatório 01, e depende de autorização.
3. O branch auxiliar `wip/avaliacoes-oauth-cliente` ficou no GitHub, porque a remoção foi recusada pelo proxy. Pode ser apagado pela interface do GitHub. Ele não dispara deploy.
4. **Superintendente atua na igreja inteira**, porque o cadastro não tem vínculo superintendente→classe.
5. A homologação está numa conta Cloudflare diferente da produção. Ao promover para produção, o caminho continua sendo integrar com `main` e publicar pelo Worker `ebd-manager`, o que exige autorização expressa.

## 8. Checklist de validação manual (homologação)

Endereço: **https://ebd-manager-avaliacoes-hml.nethanel-tec.workers.dev**

| # | Funcionalidade | Caminho | Como testar | Resultado esperado |
|---|---|---|---|---|
| 1 | Login com Google | Tela inicial → **Entrar com Google** | Escolha a conta cadastrada em `EBD_HML_ADMIN_EMAIL` | Volta ao app já logado, como administrador da **Igreja Homologação** |
| 2 | Sessão persistente | Feche o app ou a aba e abra o endereço de novo | — | Continua logado (a sessão dura 7 dias) |
| 3 | Redirecionamento | Após o login | — | Cai no Dashboard, sem tela de erro e sem JSON |
| 4 | Menu de Avaliações | Menu lateral (no celular: **Menu**) → **Avaliações** | Toque no item | Central com indicadores e 9 cartões; 6 marcados "Em breve" |
| 5 | Nova avaliação | Avaliações → **Nova avaliação** | Preencha o título, toque em **Adultos**, escolha o trimestre "4º trimestre de 2026" e toque em **Salvar rascunho** | Abre o detalhe com situação "Rascunho" e versão 1 |
| 6 | Configurações | Formulário | Teste duração, tentativas, nota mínima maior que a pontuação máxima (deve recusar), liberação agendada sem data (deve recusar) e os interruptores | Mensagens claras de validação |
| 7 | Edição e histórico | Detalhe → **Editar configurações** → altere → **Salvar alterações** | — | Versão 2 e "Configurações alteradas" no histórico, com os campos alterados |
| 8 | Concorrência | Abra a mesma avaliação em duas abas e salve nas duas | — | A segunda recebe "alterada por outra pessoa" |
| 9 | Envio duplicado | Toque duas vezes rápido em **Salvar rascunho** | — | Apenas uma avaliação criada |
| 10 | Listas | Avaliações → **Avaliações disponíveis**; use os filtros | — | Mostra rascunhos, agendadas e liberadas |
| 11 | Arquivar | Detalhe → **Arquivar** → confirme | — | Sai de "Disponíveis" e aparece em **Histórico**; nada é apagado |
| 12 | Outros perfis | Com outra conta Google, entre, escolha a **Igreja Homologação** e peça acesso. Na conta admin, abra **Menu → Autorização**, aprove e escolha a classe: a pessoa entra como Aluno. Para Professor ou Superintendente, ajuste o perfil em **Menu → Pessoas → editar** | Repita com cada perfil | Professor vê só a própria classe; superintendente vê as duas classes; aluno vê só Disponíveis, Em andamento, Resultados e Histórico, sem rascunhos |
| 13 | Restrição do aluno | Conta aluno: digite `/avaliacoes/nova` | — | Redireciona para o Início |
| 14 | Isolamento | Conta de outra igreja: abra o link de uma avaliação da Igreja Homologação | — | "Avaliação não encontrada" |
| 15 | Celular | Formulário de nova avaliação no celular | — | Botão Salvar visível acima da barra inferior; campos com bom tamanho para toque |
| 16 | Regressão | Início, Aulas, Classes, Pessoas, Presenças, Notificações | Navegue normalmente | Funciona como antes |
| 17 | Saúde do ambiente | Abra `/api/health` | — | `d1_connected: true` e `auth.schema_ready: true` |
