# Relatório da Missão 03: importação de avaliações a partir de documentos

**Ambiente:** somente homologação (https://ebd-manager-avaliacoes-hml.nethanel-tec.workers.dev)
**Branch:** `feat/avaliacoes-missao-01` · **Revisão publicada:** `avaliacoes-m03`
**Produção e integração ADVE:** não alteradas.

## 1. Resumo

Agora professores, superintendentes e administradores podem trazer avaliações que já existem e transformá-las em questões digitais editáveis. Os documentos podem vir de PDF, DOCX, Google Docs (com autorização só-leitura) ou de texto colado. O assistente tem 5 etapas (Selecionar, Extrair, Reconhecer, Revisar e Confirmar), funciona no celular e só grava alguma coisa depois da confirmação explícita de quem está importando.

Resultados da verificação:

| Verificação | Resultado |
|---|---|
| Testes automatizados (`npm test`) | **105/105** (eram 67 na Missão 02.1) |
| E2E mobile da importação (Chrome, 390 px) | **41/41** |
| Regressão E2E da Missão 02 | **26/26** |
| Regressão E2E da Missão 02.1 (leitor bíblico) | aprovada |
| Smoke de permissões em homologação (deploy real) | **43/43** (35 anteriores e 8 novas) |
| Typecheck, ESLint do módulo e build | sem erros |

## 2. Funcionalidades entregues

### 2.1 Assistente em 5 etapas (`/avaliacoes/importar`)
1. **Selecionar.** Há três origens: PDF ou DOCX, Google Docs ou texto colado. O assistente mostra nome, formato e tamanho do arquivo e indica o progresso enquanto envia e extrai. Extensão e tamanho são validados ainda no aparelho. As importações em andamento aparecem no topo para retomar.
2. **Extrair.** O texto extraído aparece editável, preservando títulos, numeração, parágrafos, alternativas, referências bíblicas, gabarito e instruções. Um gabarito separado pode ser colado aqui. Quando o PDF é escaneado e não tem camada de texto, o assistente explica a limitação e oferece a digitação ou colagem manual do texto. Nenhum OCR é usado.
3. **Reconhecer.** Mostra o resumo do reconhecimento: identificadas, completas, a revisar, sem gabarito e pontos, além dos tipos encontrados, das questões com referência bíblica, do título, das instruções e dos avisos do documento (numeração repetida ou fora de sequência, gabarito com questões inexistentes).
4. **Revisar.** Cada questão vira um card editável que usa o editor aprovado na Missão 02, sem alterá-lo. Nos cards é possível:
   - editar enunciado, tipo, alternativas, correta(s), resposta esperada, pontos e referências;
   - dividir uma questão agrupada errado, escolhendo a linha onde começa a nova;
   - unir fragmentos com a questão seguinte;
   - excluir, reordenar e adicionar questões manualmente;
   - marcar a questão como revisada;
   - filtrar só as que precisam de revisão.

   O painel de indicadores (identificadas, completas, revisar, sem gabarito e pontuação total) fica fixo no topo. Os chips de referência bíblica abrem o leitor bíblico (ARC, ARA e NAA) já existente.
5. **Confirmar.** São três destinos possíveis:
   - nova avaliação, com título sugerido pelo documento, classes e pontuação máxima;
   - avaliação existente em rascunho;
   - banco de questões, com trimestre opcional.

   Também há a opção "Manter a pontuação de cada questão". Antes de importar aparece um resumo com a contagem de questões sem gabarito, e a importação só é liberada depois de marcar "Revisei as questões e confirmo a importação".

### 2.2 Histórico (`/avaliacoes/importacoes`)
Cada importação mostra documento, origem, tamanho, data, usuário, questões identificadas e importadas, destino (com link para a avaliação ou o banco) e situação (em andamento, concluída ou cancelada). Também há os botões "Ver original" e "Abrir no Google Docs", além de filtros por situação. Professores veem só as próprias importações. Administração e superintendência veem as da igreja.

### 2.3 Rascunho e saída segura
- Cada mudança é salva no aparelho (`localStorage`) e, a partir da etapa 3, também no servidor alguns segundos depois. Ao recarregar a página ou voltar pelo histórico, o assistente retoma na mesma etapa, com as edições.
- Se a página for recarregada no meio da extração, o texto é extraído novamente a partir do original guardado.
- Sair da tela pede confirmação ("O progresso fica salvo como rascunho..."). O botão **Cancelar** descarta o rascunho com confirmação, e nada é importado.

### 2.4 Reconhecimento de questões e gabaritos (`questionParser.ts`)
- **Numeração das questões:** `1.`, `1)`, `1 -`, `Questão 01.`, `QUESTÃO 1 -`, `Pergunta 1.` e `Exercício 1`.
- **Alternativas:** `A)`, `A.`, `a)`, `(A)`, `A -`, numeradas (`1)` dentro de "Questão N" ou com delimitador diferente do usado nas questões), caixas `( )` e `(X)`, e `( ) V ( ) F`.
- **Tipos:** múltipla escolha, múltiplas respostas ("assinale todas", várias letras no gabarito), verdadeiro ou falso (alternativas V/F, prefixo "Verdadeiro ou falso:" ou sufixo "(V ou F)"), discursiva e lacunas (`____`, `....` e `…` viram `___`).
- **Metadados:** "Resposta:", "Resposta esperada:", "Critérios:", "Explicação:", "Referência:", "Pontos:" e "(2 pontos)" no enunciado. Referências bíblicas no texto são detectadas pelo parser bíblico já existente do sistema.
- **Gabarito:** seção "GABARITO" no fim (`1 — B`, `3 — Verdadeiro`, `4 — A, B e D`, `5 — Discursiva`, `6 — Verbo; Deus`), linha única (`Gabarito: 1-B, 2-C`) ou gabarito colado à parte.
- **Nunca inventa:** sem resposta no documento, a questão fica "Sem gabarito". Quando a resposta da questão diverge do gabarito, as marcações são limpas e a questão pede revisão. Letra inexistente ou resposta incompatível com o tipo vira aviso, e questão anulada também.

## 3. Bibliotecas

| Biblioteca | Uso | Licença | Custo |
|---|---|---|---|
| `pdfjs-dist` (já existente, ^6.3) | Extração de texto de PDF no navegador, com `isEvalSupported:false` | Apache-2.0 | gratuita |
| `fflate` ^0.8.4 (nova, ~8 KB gzip) | Abrir DOCX no navegador e validar ZIP no Worker | MIT | gratuita |
| Google Docs API v1 | Leitura de documentos com autorização do próprio usuário | gratuita dentro da cota padrão | sem custo |

Nenhuma API paga, nenhum OCR e nenhum serviço de IA foram usados.

## 4. Arquivos

**Novos**
- `src/modules/assessments/import/questionParser.ts`: reconhecimento de questões e gabaritos (módulo puro).
- `src/modules/assessments/import/docxText.ts`: DOCX para texto (XML, numeração automática do Word, limites de descompressão, bloqueio de macros).
- `src/modules/assessments/import/pdfText.ts`: PDF para texto (agrupamento por linhas, detecção de PDF escaneado, limite de 80 páginas e 200 mil caracteres).
- `src/modules/assessments/import/extract.ts`: carregamento sob demanda do pdf.js e extração no navegador.
- `src/modules/assessments/import/draft.ts`: estado do assistente, rascunho, indicadores e normalização para a API.
- `src/modules/assessments/services/ImportService.ts`
- `src/modules/assessments/components/ImportReview.tsx`
- `src/modules/assessments/pages/ImportWizardPage.tsx`
- `src/modules/assessments/pages/ImportHistoryPage.tsx`
- `worker/assessment-imports.mjs`: API de importação.
- `worker/google-docs-text.mjs`: conversão do Google Docs e validação do link.
- `d1/migrations/0017_avaliacoes_importacoes.sql` e `scripts/gerar-migracao-avaliacoes-importacoes.mjs`
- `scripts/gerar-documentos-ficticios-importacao.mjs` e `tests/fixtures/importacao/*`
- Testes: `tests/import-parser.test.mjs`, `tests/import-extract.test.mjs` e `tests/assessment-imports-api.test.mjs`.

**Alterados (mínimo necessário)**
- `worker/assessment-schema.mjs`: tabela `avaliacao_importacoes` criada sob demanda (igual à 0017).
- `worker/assessment-questions.mjs`: `insertOps` exportado e com o parâmetro opcional `documento`, que preenche a coluna já existente `documento_id`.
- `worker/assessments-preview.mjs`: rota `importacoes`, só para perfis gestores.
- `worker/d1-preview.mjs`: revisão `avaliacoes-m03`; o health passa a informar `import_max_bytes`.
- `src/app/router/index.tsx` (duas rotas) e `AssessmentsHomePage.tsx` (`DELIVERED_MISSION = 3`, o que libera o card "Importar documento").
- `scripts/hml-smoke-permissoes.mjs` (8 verificações novas), `.github/workflows/deploy-hml-avaliacoes.yml` (health mostra R2 e limite) e `d1/hml/bootstrap-homologacao.sql` (regenerado).
- `tests/helpers/assessment-fixture.mjs` (ambiente extra e requisições binárias), `tests/assessment-schema.test.mjs` e `tests/auth-diagnostics.test.mjs` (13 tabelas).

O editor de questões (`QuestionEditor.tsx`) **não foi alterado**: foi reutilizado como está.

## 5. Migração

`0017_avaliacoes_importacoes.sql` não é destrutiva: tem somente `CREATE TABLE IF NOT EXISTS` e `CREATE INDEX IF NOT EXISTS`.

- **Tabela `avaliacao_importacoes`:**
  - origem (PDF, DOCX, GOOGLE_DOCS ou TEXTO), nome, link de origem, texto extraído (até 200 mil caracteres) e rascunho da revisão;
  - status (RASCUNHO, CONCLUIDA ou CANCELADA), questões identificadas e importadas, destino, avaliação, chave de idempotência, operação, autor e datas;
  - integridade: chaves estrangeiras compostas `(igreja_id, …)` para documento, avaliação e autor, e `UNIQUE(igreja_id, criado_por, chave_idempotencia)`.
- **Índices:** histórico por igreja e por autor, e `avaliacao_documentos(igreja_id, sha256)` para deduplicação.
- **Arquivos:** usam a tabela já existente `avaliacao_documentos`, que guarda nome, tipo, tamanho, SHA-256, autor, data e status de extração. A chave no R2 é `avaliacoes/importacoes/<igreja>/<sha256>.<ext>`.

Nenhum banco D1 novo foi criado. O deploy aplicou a 0017 no D1 de homologação `73e9787f…`, que agora tem 13 tabelas de avaliações.

## 6. Segurança

- **Permissões validadas no backend:** só ADMIN, SUPERINTENDENTE e PROFESSOR acessam `/api/avaliacoes/importacoes`. Aluno e pastor recebem 403.
- **Acesso a cada importação e ao original:** apenas quem a criou, a administração ou a superintendência da mesma igreja. Outra igreja recebe 404, inclusive no download do original.
- **Isolamento por igreja:** todas as consultas filtram por `igreja_id`, e as chaves estrangeiras compostas impedem misturar igrejas.
- **Validação do arquivo:**
  - extensão `.pdf` ou `.docx`, e MIME igual ao esperado para a extensão;
  - conteúdo: assinatura `%PDF-` com `%%EOF`, ou ZIP com `word/document.xml` e tipo de documento do Word;
  - limite configurável `IMPORT_MAX_BYTES` (padrão 10 MB, até 25 MB), verificado durante a leitura do corpo da requisição e não só pelo cabeçalho.
- **Arquivos maliciosos:**
  - PDF com `/JavaScript`, `/Launch`, `/EmbeddedFile` ou `/RichMedia` é recusado;
  - DOCX com `vbaProject.bin`, `.bin` ou tipo macroEnabled é recusado;
  - o DOCX tem limites de entradas (2.000), de tamanho descompactado e de taxa de compressão (proteção contra "zip bomb");
  - texto excluído (`w:delText`) e códigos de campo (`w:instrText`) são ignorados.
- **Nada é executado:** o conteúdo vira texto puro. O pdf.js roda sem `eval`, e macros, scripts e instruções do documento nunca são seguidos. O teste "instruções maliciosas" confirma que o texto é tratado só como dado.
- **Download do original:** sempre com `Content-Disposition: attachment`, `Content-Security-Policy: sandbox; default-src 'none'`, `nosniff` e `no-store`.
- **Duplicidade:**
  - o mesmo arquivo na mesma igreja é guardado uma única vez (SHA-256);
  - quem envia um arquivo já importado é avisado e escolhe entre continuar a importação anterior, não importar ou importar mesmo assim;
  - `Idempotency-Key` evita importações repetidas por clique duplo.
- **Confirmação idempotente:** feita em lote atômico, com guarda de `operacao_id`. Repetir a confirmação devolve `ja_concluida` e não duplica questões. Avaliação fora de rascunho recusa a importação.
- **Proteção do gabarito:** o texto extraído e o original (que contêm gabarito) só são acessíveis a gestores autorizados.
- **SQL parametrizado** em todas as instruções.
- **Auditoria:** `IMPORTACAO_INICIADA`, `IMPORTACAO_CONCLUIDA` (ligada à avaliação de destino) e `IMPORTACAO_CANCELADA` vão para `avaliacao_eventos`.

### Google Docs
- O fluxo OAuth é separado e usa o mesmo cliente OAuth já configurado, cujas credenciais não foram alteradas.
- O escopo mínimo é `https://www.googleapis.com/auth/documents.readonly`, com PKCE S256, `state` em cookie `__Host-` HttpOnly de 10 minutos e callback em `/api/avaliacoes/importacoes/google/callback`.
- O documento é lido **uma vez** no servidor. O token **não é guardado** e é **revogado** logo após a leitura.
- Nenhuma chamada altera compartilhamento ou permissões: documentos privados continuam privados.
- Os erros têm mensagens próprias: sem acesso, API desativada, não encontrado, autorização negada e estado inválido.

## 7. Testes

**Automatizados (105/105, com documentos fictícios):**
- `import-parser.test.mjs` (15 testes):
  - exemplo da especificação e padrões de numeração;
  - alternativas numeradas;
  - prova completa com gabarito, incluindo V/F, múltiplas respostas, discursiva e lacunas;
  - nunca inventar gabarito;
  - gabarito colado e em linha;
  - formatos de gabarito, divergência, letra inexistente;
  - questões incompletas, numeração fora de sequência e metadados;
  - alternativa marcada;
  - texto sem questões;
  - dividir e unir;
  - instruções maliciosas.
- `import-extract.test.mjs` (11 testes):
  - PDF objetivo, PDF com gabarito em página separada, PDF discursivo e PDF escaneado;
  - arquivo falso;
  - agrupamento de linhas do PDF;
  - DOCX com numeração automática;
  - DOCX com macro, DOCX inválido e "zip bomb";
  - listas com letras;
  - texto colado com gabarito à parte.
- `assessment-imports-api.test.mjs` (11 testes):
  - permissões por perfil e isolamento;
  - R2 com deduplicação e idempotência;
  - arquivos inválidos, grandes, com macros ou com scripts;
  - comportamento sem R2;
  - rascunho, PDF escaneado e cancelamento;
  - confirmação para o banco (idempotente, ligada ao documento, sem inventar gabarito);
  - nova avaliação e avaliação existente;
  - original restrito;
  - Google Docs autorizado (com revogação do token), sem acesso, API desativada, não encontrado e negado.
- `assessment-schema.test.mjs`: a 0017 equivale à autoatualização do Worker e as restrições de integridade são respeitadas.

**E2E mobile, 41/41** (Chrome, 390×844, Worker local com D1 e R2 locais):
- arquivo inválido e acima do limite recusados no aparelho;
- Google Docs indisponível explicado;
- PDF objetivo: extração, reconhecimento, revisão, chip bíblico abrindo o leitor, edição, reordenação, inclusão manual e importação para nova avaliação com pontos do documento;
- duplicado detectado;
- DOCX importado para o banco;
- PDF escaneado com texto manual e cancelamento;
- texto colado com gabarito separado importado para avaliação existente;
- rascunho recuperado após recarregar a página;
- confirmação ao sair;
- histórico e "Ver original";
- aluno bloqueado (tela e API 403);
- administração vê as importações da igreja no computador;
- sem rolagem horizontal em todas as etapas.

**Regressão:** E2E da Missão 02 26/26, E2E da Missão 02.1 aprovado, smoke em homologação 43/43.

## 8. Evidências do deploy em homologação

- Execução: https://github.com/Dalton755/ebd-manager/actions/runs/50423396184 (commit `2779bac`), conclusão **success**.
- Health: `{"revision":"avaliacoes-m03","d1_connected":true,"assessment_tables":13,"bible_api_configured":true,"r2_binding_present":true,"import_max_bytes":10485760, "auth":{"schema_ready":true,...}}`
- Smoke: **43/43 verificações aprovadas**. As novas confirmam:
  - importação por texto;
  - bloqueio do aluno;
  - isolamento da outra igreja;
  - confirmação única no banco;
  - PDF fictício guardado no R2;
  - original com anexo e sandbox;
  - outra igreja sem acesso ao original;
  - arquivo falso recusado.
- Conta do PO preservada: `igreja-hml-adve:ADMIN:ATIVO:1`. OAuth de login inalterado e validado.
- As falhas de "Workers Builds: ebd-manager" e "Cloudflare Pages" nesta branch são anteriores à missão: são builds automáticos da branch e não publicam em produção.

Capturas em `/mnt/project-files/avaliacoes/missao-03/evidencias/` (01 a 16).

## 9. Limitações da extração

- **PDF escaneado (imagem):** não há OCR. O sistema detecta, explica e oferece a digitação ou colagem do texto. O original fica guardado.
- **PDF com layout complexo** (duas colunas, tabelas, caixas de texto): a ordem das linhas pode misturar colunas. O texto fica editável na etapa 2 antes do reconhecimento.
- **PDF protegido por senha:** recusado com orientação.
- **Até 80 páginas e 200 mil caracteres** por importação, e no máximo 200 questões por confirmação.
- **DOCX:** imagens, equações, comentários e caixas de texto flutuantes não são extraídos. A numeração automática do Word é reconstruída nos formatos decimal, letras e romanos. Marcadores gráficos (bullets) não viram numeração.
- **Gabarito em imagem ou cores** (por exemplo, a correta em negrito ou destacada) não é reconhecido. Marque na revisão.
- **Heurísticas:** documentos muito fora do padrão podem agrupar ou separar questões errado. Para isso existem os botões Dividir e Unir e os avisos de revisão.
- **Google Docs:** precisa da configuração descrita na seção 11. Enquanto ela não existir, a opção mostra o erro "a leitura ainda não foi ativada", e PDF, DOCX e texto funcionam normalmente.

## 10. Custos de operação esperados

- **Extração e reconhecimento:** acontecem no navegador de quem importa, sem custo de servidor.
- **R2:** cada documento ocupa o próprio tamanho, uma vez por igreja graças à deduplicação. Uma prova típica tem de 50 KB a 2 MB, e 1.000 provas de 1 MB somam cerca de 1 GB. O plano gratuito do R2 inclui 10 GB, e acima disso o custo é de aproximadamente US$ 0,015 por GB por mês.
- **D1:** 1 linha por importação (texto e rascunho de até cerca de 1 MB) e as questões importadas. O impacto é desprezível nas cotas.
- **Worker:** poucas requisições por importação (envio, salvamentos do rascunho, confirmação).
- **Google Docs API:** gratuita, com cota padrão de 300 leituras por minuto por projeto.

## 11. Pendências e riscos

**Ação do Product Owner para ativar o Google Docs** (nenhuma credencial é alterada; são configurações no mesmo projeto do cliente OAuth `879841600680-7ulu7jn3…`):
1. Google Cloud Console → **APIs e serviços → Biblioteca** → procurar "**Google Docs API**" → **Ativar**.
2. **Google Auth Platform → Clientes** (ou **APIs e serviços → Credenciais**) → abrir o cliente OAuth Web usado no login → **URIs de redirecionamento autorizados** → adicionar `https://ebd-manager-avaliacoes-hml.nethanel-tec.workers.dev/api/avaliacoes/importacoes/google/callback` → **Salvar**. O URI de login existente continua como está.
3. **Google Auth Platform → Acesso a dados** → **Adicionar ou remover escopos** → incluir `.../auth/documents.readonly` → **Salvar**.
4. Se o app estiver em modo de teste, confirmar que a conta usada está em **Público-alvo → Usuários de teste**.

**Riscos:**
- **Heurísticas de reconhecimento:** dependem do formato do documento, mitigado pela revisão obrigatória e pelos avisos.
- **Escopo sensível do Google:** sem verificação do app, o Google mostra o aviso de "app não verificado" aos usuários de teste. Para uso amplo em produção, será preciso pedir a verificação do app ao Google.
- **Arquivos órfãos no R2:** o original de importações canceladas continua guardado, porque o histórico permite visualizá-lo. Uma limpeza programada pode ser avaliada depois.

## 12. Checklist de testes manuais (celular)

1. Avaliações → "Importar documento" (o card não mostra mais "Em breve").
2. Enviar um **PDF objetivo** → conferir nome, formato e tamanho, o texto extraído e "Reconhecer questões".
3. Na revisão: editar uma questão, mudar o tipo, marcar a correta, tocar no chip bíblico (o leitor deve abrir), dividir, unir, reordenar, excluir e adicionar manualmente.
4. Confirmar para **Nova avaliação** e abrir a avaliação: as questões aparecem em rascunho.
5. Enviar o **mesmo PDF** de novo → aviso de duplicidade → "Não importar".
6. Enviar um **DOCX** → confirmar para o **Banco** → conferir no banco de questões.
7. Enviar um **PDF escaneado** → mensagem explicativa → digitar o texto → cancelar a importação.
8. **Colar texto** e colar o **gabarito separado** → "Sem gabarito" deve ficar 0 → importar para a **avaliação existente**.
9. No meio da revisão, **recarregar a página** → retoma na mesma etapa. Tocar em "Avaliações" → aparece a confirmação de saída.
10. **Histórico** → conferir situação, destino, "Ver original" e filtros.
11. Tentar um arquivo `.txt` ou maior que 10 MB → recusado.
12. Entrar como **aluno** → a importação não aparece. Como professor, as importações de outro professor não aparecem.
13. Depois da configuração da seção 11: **Google Docs** com um documento a que a conta tem acesso (deve importar) e com um sem acesso (mensagem "não tem acesso", documento intacto).

## 13. Documentos fictícios usados

Gerados por `node scripts/gerar-documentos-ficticios-importacao.mjs` em `tests/fixtures/importacao/` (cópias em `/mnt/project-files/avaliacoes/missao-03/documentos-ficticios/`). Nenhum dado real é usado.

| Arquivo | Conteúdo |
|---|---|
| `prova-objetiva.pdf` | 4 questões (múltipla escolha e V/F) com "Resposta:", "Referência:" e "(2 pontos)" |
| `prova-gabarito-separado.pdf` | 5 questões em "Questão 01." com alternativas `a)`, V/F em `( )`, múltiplas respostas, lacuna e GABARITO na página 2 |
| `prova-discursiva.pdf` | 3 perguntas discursivas com resposta esperada, critérios, pontos e referências |
| `prova-escaneada.pdf` | 2 páginas só com imagem (sem camada de texto) |
| `prova-revista.docx` | numeração automática do Word (1., A)), V/F, lacuna, discursiva, texto excluído e campo ignorados, e GABARITO |
| `prova-com-macro.docx` | DOCX com `vbaProject.bin` (deve ser recusado) |
| `arquivo-invalido.pdf` | texto com extensão .pdf (deve ser recusado) |
| `prova-colada.txt` e `gabarito-separado.txt` | texto para colar e gabarito à parte |

## 14. Commits

- `ab12150` reconhecimento de questões e extração de PDF/DOCX
- `3301a72` API de importação com R2, histórico, confirmação idempotente e Google Docs
- `2779bac` assistente de 5 etapas, revisão em cards e histórico
- (este relatório) documentação da Missão 03

A Missão 04 não foi iniciada e aguarda aprovação do Product Owner.
