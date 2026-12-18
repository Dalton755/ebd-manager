# Relatório da Missão 02.1: leitor bíblico na homologação de Avaliações

**Data:** 18/12/2026
**Branch:** `feat/avaliacoes-missao-01`
**Homologação:** https://ebd-manager-avaliacoes-hml.nethanel-tec.workers.dev
**Situação:** correção publicada. Falta cadastrar no GitHub o secret com a chave da API.Bible: é a única ação do Product Owner.

## 1. Diagnóstico

O serviço bíblico existente (`worker/bible-preview.mjs`, rota `/api/bible/passage`) usa **um único secret: `BIBLE_API_KEY`**. Ele foi conferido no código:

- **Traduções:** ARC, ARA e NAA, com ids de edição fixados no serviço.
- **Cache:** tabela `biblia_cache` no D1 (migration 0006, já aplicada na homologação).
  - TTL de **14 dias** para passagens e de 1 dia para o catálogo.
  - A chave do cache é o hash SHA-256 da chave da API mais o caminho. Por isso, todos os usuários do mesmo ambiente compartilham as passagens guardadas, e a chave da API nunca é gravada.
- **Métricas:** `biblia_uso_diario` e `biblia_api_diario` (migration 0007).

O Worker `ebd-manager-avaliacoes-hml` não tinha `BIBLE_API_KEY`, por isso respondia "API.Bible não configurada.". A chave atual existe apenas como secret do Cloudflare nos Workers que já existem, e o GitHub Actions não consegue ler secrets do Cloudflare. **O deploy confirmou que o repositório não tem nenhum secret com a chave da API.Bible.**

## 2. O que foi implementado

**Workflow** (`.github/workflows/deploy-hml-avaliacoes.yml`), nova etapa "Leitor bíblico de homologação":

- Lê `EBD_AVALIACOES_HML_BIBLE_API_KEY` (preferido) ou `BIBLE_API_KEY`, se existir.
- Mascara o valor e grava `BIBLE_API_KEY` **somente** no Worker de homologação, com `wrangler secret bulk`.
- Produção e integração ADVE não são tocadas.
- A verificação pós-deploy espera o secret entrar no ar e mostra `bible_api_configured` no health.

**Serviço bíblico existente**, ajustado sem criar uma integração paralela:

- **Chamadas duplicadas:** consultas simultâneas da mesma passagem no mesmo isolate compartilham uma única chamada à API.Bible. O cache D1 já evitava chamadas repetidas em sequência.
- **Versículo inexistente:** passa a responder 404 "Versículo não encontrado nesta edição." em vez de uma falha genérica. Falhas não são guardadas no cache.
- **Permissão de consulta nas avaliações:** se o aluno tiver uma tentativa em andamento numa avaliação com o leitor bloqueado (`permite_biblia = 0`), a consulta responde 403.
  - A regra já fica pronta para quando o ambiente real de avaliação existir (Missão 04).
  - Professores e gestores não são afetados.

**Modal de leitura:**

- Referência em destaque.
- Seletor ARC, ARA e NAA (a escolha fica salva).
- Indicador de carregamento.
- Texto com a numeração dos versículos e o crédito da tradução.
- Mensagem amigável quando a leitura está indisponível, com o botão "Tentar novamente".
- Link "Consultar na fonte externa".
- Nenhum detalhe técnico é mostrado ao usuário (nem chave, nem etapa, nem "API.Bible").

**Smoke de homologação:** 7 verificações bíblicas novas. Elas rodam automaticamente quando o secret existir:

- Gênesis 6:14 em ARC, ARA e NAA;
- a repetição usa o cache;
- outro usuário aproveita a passagem guardada;
- referências inválidas são recusadas;
- versículo inexistente responde 404;
- consumo de chamadas da API conferido pelas métricas.

## 3. Testes

| Suíte | Resultado |
|---|---|
| `npm test` | **67/67** (6 novos em `tests/bible-preview.test.mjs`, com a API.Bible simulada) |
| Smoke de permissões na homologação (deploy `770275f`) | 26/26; as verificações bíblicas foram puladas por falta do secret |
| Modal no Chrome em celular (390 px), com respostas simuladas | carregando, ARC, ARA, NAA, indisponível e "Tentar novamente": OK; nenhum texto técnico visível |
| Build e lint do módulo | sem erros |

Testes do serviço bíblico (`tests/bible-preview.test.mjs`):

1. Gênesis 6:14 em ARC, ARA e NAA. O catálogo é consultado uma única vez; o TTL fica em 14 dias; a chave não aparece no cache.
2. A repetição e outro usuário (inclusive de outra igreja) saem do D1, sem nenhuma chamada extra. As métricas registram 1 chamada de passagem.
3. Três consultas simultâneas da mesma passagem geram 1 chamada.
4. Referências inválidas (livro, tradução, capítulo e intervalo) recebem 400 sem chamar a API. Versículo inexistente recebe 404 e não é guardado.
5. API fora do ar recebe 503 com mensagem simples; limite atingido mostra a mensagem de limite. Quando a API volta, a consulta funciona, e passagens já guardadas continuam disponíveis mesmo com a API fora do ar. Sem chave: "API.Bible não configurada.".
6. Aluno com tentativa em avaliação sem Bíblia recebe 403; avaliação com Bíblia libera; professor não é afetado; ao finalizar a tentativa, a consulta volta a ser liberada.

## 4. Arquivos
- Modificados:
  - `worker/bible-preview.mjs`
  - `worker/d1-preview.mjs` (revisão `avaliacoes-m02.1`)
  - `src/modules/assessments/components/BibleReference.tsx`
  - `.github/workflows/deploy-hml-avaliacoes.yml`
  - `scripts/hml-smoke-permissoes.mjs`
- Criado: `tests/bible-preview.test.mjs`
- Migrations: nenhuma nova. As tabelas de cache e métricas (0006 e 0007) já existiam no D1 de homologação.

## 5. Commits
- `770275f` fix(biblia): leitor bíblico na homologação de Avaliações (Missão 02.1)

## 6. Ação necessária do Product Owner

Cadastrar em GitHub → repositório `ebd-manager` → Settings → Secrets and variables → Actions → **New repository secret**:

- **Nome:** `EBD_AVALIACOES_HML_BIBLE_API_KEY`
- **Valor:** a mesma chave da API.Bible que o EBD Manager já usa. Não é preciso criar outra conta. A chave está no painel da API.Bible, em "Apps", na aplicação do EBD Manager.

Depois disso, basta avisar. Um novo deploy grava a chave na homologação e roda as verificações bíblicas automaticamente.

## 7. Riscos
- A chave é a mesma dos outros ambientes, então o consumo da homologação soma no mesmo limite do plano. O cache de 14 dias e o compartilhamento entre usuários mantêm esse consumo baixo; o smoke registra quantas chamadas cada deploy gastou.
- Se a chave cadastrada não tiver licença de ARC, ARA ou NAA, o smoke acusa qual tradução falhou.

## 8. Checklist de validação manual (após o secret)

| # | Caminho | Como testar | Esperado |
|---|---|---|---|
| 1 | Avaliação → Pré-visualizar → questão com "Gênesis 6:14" → toque na referência | Abrir em ARC | Versículo 14 com numeração e crédito da tradução |
| 2 | mesmo modal | Trocar para ARA e depois NAA | Texto de cada tradução |
| 3 | mesmo modal | Fechar, abrir de novo e repetir | Abre mais rápido (vem do cache) |
| 4 | Outra conta da mesma homologação | Abrir a mesma referência | Também abre rápido |
| 5 | Editor de questão → Referências bíblicas | Digitar "Xyz 99:1" | Aviso "Referência não reconhecida" |
| 6 | Modal | Toque em "Consultar na fonte externa" | Abre o texto na fonte externa |
