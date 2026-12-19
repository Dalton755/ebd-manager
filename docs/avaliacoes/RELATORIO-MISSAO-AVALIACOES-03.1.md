# Relatório da Missão 03.1: validação de PDFs com Content Credentials

**Ambiente:** somente homologação (https://ebd-manager-avaliacoes-hml.nethanel-tec.workers.dev). **Revisão:** `avaliacoes-m03.1`.
**Produção e integração ADVE:** não alteradas. **Missão 04:** não iniciada.

## 1. Problema e reprodução

Na Missão 03, o validador procurava as palavras `/JavaScript`, `/Launch`, `/EmbeddedFile(s)` e `/RichMedia` no texto bruto do arquivo. Um PDF com **Content Credentials** (C2PA, o registro de origem e edição gravado por Adobe e outros editores) guarda o manifesto como **arquivo embutido**, e por isso era recusado como se tivesse um anexo perigoso.

A falha foi reproduzida com o documento fictício `prova-content-credentials.pdf`. Ele segue a estrutura C2PA para PDF:
- catálogo com `/AF` e `/Names /EmbeddedFiles`;
- Filespec com `/AFRelationship /C2PA_Manifest`;
- stream `/Type /EmbeddedFile /Subtype /application#2Fc2pa` contendo uma caixa JUMBF `jumb` › `jumd` com o rótulo `c2pa`.

O teste `reprodução: a regra antiga recusava…` mostra que a regra antiga acusava esse arquivo e que a nova o aceita.

## 2. Solução: validação estrutural (`worker/pdf-inspect.mjs`)

O PDF agora é lido como **estrutura**, e não como texto solto. Nada do documento é executado.

1. **Leitura dos objetos indiretos.** Inclui os objetos guardados em **object streams compactados** (FlateDecode). Esse é o formato usado pelo Acrobat e por editores modernos, que antes escapava da verificação.
2. **Normalização de nomes com `#xx`.** Isso impede disfarces como `/J#61vaScript`.
3. **Bloqueios mantidos ou ampliados:**
   - **JavaScript** (`/S /JavaScript`, chave `/JS`), inclusive escondido em object streams;
   - **ações perigosas:** `Launch` (abrir programas), `SubmitForm` e `ImportData` (enviar ou importar dados), `GoToE` (abrir anexo embutido) e `RichMediaExecute`;
   - **ações automáticas** ao abrir o documento ou a página (`/OpenAction` e `/AA`) que levem para fora do arquivo: `URI`, `GoToR`, `Rendition`, `Sound` e `Movie`. Links que só funcionam com clique continuam permitidos;
   - **conteúdo interativo:** formulários XFA e RichMedia.
4. **Anexos, sem liberação genérica de EmbeddedFiles.** Cada arquivo embutido é examinado:
   - nome com extensão executável ou com macro (`.exe`, `.js`, `.bat`, `.ps1`, `.vbs`, `.jar`, `.docm` e outras) é recusado como **anexo executável**;
   - um anexo comum, que não seja metadado reconhecido, é recusado;
   - um anexo que **se declara C2PA** (`/AFRelationship /C2PA_Manifest`, subtipo `application/c2pa` ou nome `.c2pa`) só é aceito se o conteúdo for de fato um **manifesto JUMBF/C2PA**. Para isso, apenas o cabeçalho é descompactado (até 256 bytes), e o manifesto nunca é aberto nem interpretado;
   - um stream `EmbeddedFile` sem um Filespec válido que o justifique também é recusado.
5. **Falha segura:**
   - PDF criptografado com estruturas compactadas, filtros não suportados em object streams ou dados corrompidos são recusados com orientação;
   - a descompressão tem limite total de 60 MB, é feita em blocos de 1 KB e para ao ultrapassar o limite (proteção contra bomba de descompressão);
   - há limites de objetos e de object streams.

Um PDF aceito com Content Credentials gera um aviso ao usuário ("…verificado e mantido apenas como metadado, sem ser aberto nem executado") e é registrado na auditoria (`metadados: ["C2PA"]`). A **extração de texto** no navegador continua igual: o pdf.js ignora anexos, e os testes confirmam a extração e o reconhecimento das questões nesses PDFs.

## 3. Mensagens de erro

A API agora devolve `motivo` (código) e uma mensagem que diz **o que foi encontrado** e **o que fazer**. Exemplos:

| Motivo | Mensagem (resumo) |
|---|---|
| `pdf_javascript` | O PDF contém JavaScript… gere uma nova cópia com "Imprimir > Salvar como PDF". |
| `pdf_acao_perigosa` | O PDF contém uma ação que pode abrir programas / enviar dados / abrir anexo… |
| `pdf_acao_automatica` | O PDF tenta abrir um endereço ou outro arquivo automaticamente ao ser aberto… |
| `pdf_conteudo_interativo` | Formulário dinâmico (XFA) ou mídia interativa não são aceitos… |
| `pdf_anexo_executavel` | O PDF contém um anexo executável ou com macros ("atualizacao.exe")… Remova o anexo. |
| `pdf_anexo_nao_permitido` | O PDF contém um anexo embutido ("respostas.txt"). Apenas metadados Content Credentials são aceitos… |
| `pdf_c2pa_invalido` | O PDF declara Content Credentials, mas o conteúdo não é um manifesto C2PA válido… |
| `pdf_protegido` / `pdf_estrutura_ilegivel` / `pdf_invalido` | Proteção, parte compactada ilegível ou arquivo corrompido, com orientação para salvar novamente. |

## 4. Testes

**Automatizados: 114/114** (eram 105). Os novos testes ficam em `tests/pdf-inspect.test.mjs` (8 testes) e em um teste novo de API em `tests/assessment-imports-api.test.mjs`. A API testa o envio real, o R2 (somente os arquivos aceitos são guardados) e a auditoria.

| Documento fictício | Resultado esperado e obtido |
|---|---|
| `prova-content-credentials.pdf` | aceito (C2PA) e texto extraído |
| `prova-content-credentials-objstm.pdf` (object stream e xref stream, estilo Acrobat) | aceito (C2PA) e texto extraído |
| `prova-com-link.pdf` (link clicável) | aceito |
| provas da Missão 03 (objetiva, gabarito separado, discursiva, escaneada) | aceitas |
| `malicioso-javascript.pdf` | `pdf_javascript` |
| `malicioso-javascript-oculto.pdf` (`/J#61vaScript` em object stream compactado) | `pdf_javascript` |
| `malicioso-launch.pdf` | `pdf_acao_perigosa` |
| `malicioso-submitform.pdf` (ação automática da página) | `pdf_acao_perigosa` |
| `malicioso-uri-automatico.pdf` | `pdf_acao_automatica` |
| `malicioso-xfa.pdf` | `pdf_conteudo_interativo` |
| `malicioso-anexo-exe.pdf` | `pdf_anexo_executavel` |
| `malicioso-c2pa-executavel.pdf` (relação C2PA com nome `.exe`) | `pdf_anexo_executavel` |
| `malicioso-c2pa-falso.pdf` (declara C2PA, conteúdo é executável) | `pdf_c2pa_invalido` |
| `malicioso-anexo-comum.pdf` (anexo .txt) | `pdf_anexo_nao_permitido` |
| `malicioso-anexo-sem-filespec.pdf` | `pdf_anexo_nao_permitido` |
| object stream com filtro não suportado / PDF truncado | `pdf_estrutura_ilegivel` / `pdf_invalido` |

Os documentos são gerados por `node scripts/gerar-documentos-ficticios-importacao.mjs` e não contêm código executável real. O "executável" de teste é só um cabeçalho `MZ` com texto.

**E2E no celular (390 px):**
- 6/6 da Missão 03.1: recusas com mensagem clara para o anexo .exe, o JavaScript e o C2PA falso; aviso de Content Credentials; extração e reconhecimento da questão;
- regressão da Missão 03: 41/41.

**Homologação:** deploy https://github.com/Dalton755/ebd-manager/actions/runs/50471784372, commit `e11d627`, concluído com **success**.
- Smoke de permissões: **45/45**, com 2 verificações novas (PDF com Content Credentials aceito e PDF com anexo executável recusado).
- Health: `revision avaliacoes-m03.1`, D1 conectado, R2 presente.
- Conta do PO preservada.

## 5. Arquivos

- **Novo:** `worker/pdf-inspect.mjs`, `tests/pdf-inspect.test.mjs` e 14 PDFs fictícios em `tests/fixtures/importacao/`.
- **Alterados:**
  - `worker/assessment-imports.mjs`: usa o validador estrutural e devolve `motivo` e `avisos`;
  - `src/modules/assessments/services/ImportService.ts` e `pages/ImportWizardPage.tsx`: aviso de Content Credentials;
  - `scripts/gerar-documentos-ficticios-importacao.mjs`, `scripts/hml-smoke-permissoes.mjs` e `tests/assessment-imports-api.test.mjs`;
  - `worker/d1-preview.mjs`: revisão.
- **Sem migrações e sem mudanças** em banco, credenciais, OAuth, produção ou ADVE.

## 6. Limitações e riscos

- **Validação do manifesto:** a validação C2PA é **estrutural** (relação, tipo e cabeçalho JUMBF). Ela **não verifica a assinatura criptográfica** do manifesto, o que exigiria uma biblioteca C2PA completa. Para o objetivo de segurança (não executar nada e não aceitar anexos disfarçados), a checagem estrutural é suficiente. O manifesto nunca é aberto pelo sistema.
- **PDFs criptografados** com object streams são recusados, porque não é possível inspecioná-los. A orientação é salvar uma cópia sem proteção.
- **Object streams** com filtros diferentes de FlateDecode (raros) são recusados com orientação.
- **Outros metadados embutidos** além de C2PA (por exemplo, a fatura eletrônica ZUGFeRD/Factur-X) continuam recusados, por decisão conservadora. Podem ser liberados no futuro com regra estrutural própria.

## 7. Checklist manual

1. Enviar o PDF legítimo que foi recusado na validação manual: deve ser aceito, com o aviso de Content Credentials, e o texto deve ser extraído.
2. Enviar `malicioso-anexo-exe.pdf`, `malicioso-javascript.pdf` e `malicioso-c2pa-falso.pdf` (em `/mnt/project-files/avaliacoes/missao-03.1/documentos-ficticios/`): cada um deve ser recusado com a mensagem específica.
3. Repetir uma importação completa de um PDF comum, para confirmar que o fluxo da Missão 03 continua igual.
