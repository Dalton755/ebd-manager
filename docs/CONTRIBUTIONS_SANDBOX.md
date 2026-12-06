# Contribuições voluntárias — homologação

Implementação exclusiva da branch `migration/ebd-d1-preview`. Não publicar `main`.

## Estado da entrega em 06/12/2026

Código implementado e testes locais executados. **Não equivale a publicação ou aprovação do fluxo real no Asaas.** Wrangler retornou `You are not authenticated. Please run wrangler login`. O painel Cloudflare também está sem sessão. O build automático do Worker foi acionado pelo commit mesmo sem login CLI. O GitHub Actions não executou por cobrança: `The job was not started because your account is locked due to a billing issue.` A validação pública final deve ser conferida após o build Cloudflare.

## Configuração e publicação

Worker `ebd-manager-d1-preview`, D1 `ebd-manager-db-preview` (`933a9792-47d3-4ed7-ac63-ae5c4648a1b2`). Preservar Secrets existentes `ASAAS_API_KEY` e `ASAAS_WEBHOOK_TOKEN`; nunca copiá-los para o frontend, Git ou logs. Configurar `PLATFORM_OWNER_EMAIL` com o e-mail Google exato confirmado pelo proprietário. Se ausente, reutiliza exclusivamente `BIBLE_METRICS_ADMIN_EMAIL`, a configuração preexistente que já identifica o proprietário da plataforma. Ausência dessa configuração nega acesso ao painel financeiro para todos, inclusive administradores de igrejas. Não inferir a identidade por cargo ou primeira conta cadastrada.

Após autenticação da conta Cloudflare autorizada:

1. Conferir `npx wrangler secret list --name ebd-manager-d1-preview` (apenas nomes).
2. Consultar `npx wrangler d1 migrations list ebd-manager-db-preview --remote` e o schema antes de aplicar. Migrações históricas podem ter sido aplicadas manualmente: não reaplicar cegamente alterações antigas ou marcar migrações não verificadas como aplicadas.
3. O Worker aplica automaticamente apenas 0011 e 0012 pelo binding D1 ao executar a reconciliação agendada ou uma requisição financeira autenticada. Valida o schema existente, executa cada conjunto em batch atômico e registra somente essas duas migrações em d1_migrations. 0012 é aditiva e preserva o ledger existente. Se for necessário aplicar pela CLI, Validar colunas e `PRAGMA foreign_key_check`. Se o controle de migrações já estiver consistente, usar `npx wrangler d1 migrations apply ebd-manager-db-preview --remote`.
4. Executar `npm test`, `npm run build` e `npx wrangler deploy --dry-run`.
5. Publicar apenas o Worker de homologação com `npx wrangler deploy --keep-vars`, preservando variáveis configuradas no painel.
6. Conferir `/api/health` com revisão `contributions-sandbox-v27` e `/api/contributions/admin/status` com sessão do proprietário. A saúde pública também informa presença dos Secrets (somente booleanos), configuração do proprietário e disponibilidade da nova estrutura financeira.
7. Abrir `/administracao/contribuicoes` e usar **Configurar confirmação automática**: o backend lista e cria/atualiza apenas o webhook desta homologação, reutilizando o Secret. Não modifica outros webhooks. A operação exige proprietário e Origin válido.

## Webhook

URL exata:

`https://ebd-manager-d1-preview.rochadalton00.workers.dev/api/contributions/webhook`

Header: `asaas-access-token` = Secret `ASAAS_WEBHOOK_TOKEN`. Envio sequencial. Eventos:

- PAYMENT_CREATED, PAYMENT_UPDATED, PAYMENT_CONFIRMED, PAYMENT_RECEIVED
- PAYMENT_OVERDUE, PAYMENT_DELETED, PAYMENT_RESTORED
- PAYMENT_REFUNDED, PAYMENT_PARTIALLY_REFUNDED, PAYMENT_REFUND_IN_PROGRESS, PAYMENT_REFUND_DENIED
- PAYMENT_RECEIVED_IN_CASH_UNDONE
- PAYMENT_CHARGEBACK_REQUESTED, PAYMENT_CHARGEBACK_DISPUTE, PAYMENT_AWAITING_CHARGEBACK_REVERSAL
- PAYMENT_BANK_SLIP_CANCELLED
- SUBSCRIPTION_CREATED, SUBSCRIPTION_UPDATED, SUBSCRIPTION_INACTIVATED, SUBSCRIPTION_DELETED

O webhook valida o token antes de ler/processar dados financeiros, mantém somente metadados dos eventos, verifica o estado na API e marca o evento processado somente após a persistência. Falhas retornam erro para permitir reentrega. Eventos repetidos não somam receita novamente. A reconciliação percorre contribuições por ordem da última consulta, três por execução agendada, e não bloqueia o agendamento de notificações.

## Semântica financeira

- `CONFIRMED` do Asaas significa confirmação ainda sem saldo disponível; não é receita recebida no painel.
- `RECEIVED` e `RECEIVED_IN_CASH` compõem os recebimentos, descontados os estornos concluídos.
- Estorno integral ou chargeback retira o pagamento das somas de recebimento atuais. Não há exclusão do histórico.
- Em estornos parciais, líquido e taxas definitivos não são inferidos: a interface informa pagamentos sem líquido definitivo e exibe somente somas conhecidas.
- Assinaturas/MRR são posição global atual, explicitamente separada dos indicadores filtrados. MRR é estimativa, não recebimento.
- Filtro temporal: pagamento; quando ausente, vencimento; quando não há pagamento, criação.
- Cancelar a assinatura encerra novas cobranças e, conforme a API Asaas, remove pendentes/vencidas; pagas permanecem.
- QR Code é consultado novamente ao abrir um pagamento. Não é armazenado no D1.
- Documento é validado e enviado ao Asaas, nunca persistido no D1. Apenas IDs de cliente, contribuição, assinatura e pagamento são armazenados.
- API fixada em `https://api-sandbox.asaas.com/v3`. Pix Automático explicitamente desabilitado nas assinaturas.
- Limite de R$ 5,00 a R$ 50.000,00 por contribuição e dez intenções por pessoa/hora.

## Idempotência e limitações operacionais

A chave por pessoa/intenção é persistida no D1. Locks serializam criação e sincronização de pagamentos. Antes de cada POST ao provedor é gravada a intenção. Após timeout, não se repete POST automaticamente: consulta por `externalReference` reconcilia a operação existente. Se o provedor não retornar o objeto, a tentativa fica pendente de revisão, evitando duplicidade. Isso é intencional; não afirmar que toda tentativa inconclusiva pode ser liberada automaticamente.

Histórico do usuário exibe as 100 contribuições e 300 cobranças mais recentes. Painel/CSV usa paginação de 100 registros. CSV é uma leitura paginada, não um snapshot transacional do provedor. A atualização visual consulta o ledger a cada 15 segundos; o webhook atualiza o ledger sem depender da tela aberta. Paginação extensa e alto volume exigem evolução para processamento em fila; o escopo atual é homologação.

## Validação pelo celular, após publicação

1. Entrar com Google na homologação e abrir Menu → Apoie este projeto.
2. Escolher R$ 5, única, Pix; informar dados válidos de teste e gerar cobrança.
3. Conferir QR Code, copia e cola e fatura Sandbox. **Não pagar com dinheiro real.**
4. No Asaas Sandbox simular recebimento da cobrança criada.
5. Aguardar atualização do histórico e verificar o painel da plataforma pela conta proprietária.
6. Repetir mensal/boleto, conferir nova cobrança e cancelar a recorrência. Conferir preservação do pagamento recebido.
7. Entrar com administrador de outra igreja e verificar que o painel global é recusado.

## Testes

`npm test`: testes financeiros com SQLite real e API Asaas simulada, além da suíte preexistente de referências bíblicas. Cobrem validação, CSRF, sessão, autorização, Pix, boleto, recorrência, cancelamento, reuso de cliente, concorrência, timeout pós-criação, reentrega, eventos fora de ordem, estorno parcial/integral e proteção do token na configuração do webhook.

`npm run build`: TypeScript e Vite. `wrangler deploy --dry-run`: empacotamento real do Worker/Assets, sem publicação. Estes testes não substituem confirmação end-to-end no Sandbox remoto.

## Documentação oficial consultada

- https://docs.asaas.com/reference/criar-nova-cobranca
- https://docs.asaas.com/reference/criar-nova-assinatura
- https://docs.asaas.com/reference/remover-assinatura
- https://docs.asaas.com/reference/obter-qr-code-para-pagamentos-via-pix
- https://docs.asaas.com/docs/criando-um-cliente
- https://docs.asaas.com/docs/retries-e-idempot%C3%AAncia
- https://docs.asaas.com/docs/webhook-para-cobrancas
- https://docs.asaas.com/docs/eventos-para-assinaturas
- https://docs.asaas.com/reference/criar-novo-webhook
- https://docs.asaas.com/reference/atualizar-webhook-existente
- https://central.ajuda.asaas.com/hc/pt-br/articles/31972480144795-Quais-s%C3%A3o-os-limites-para-cria%C3%A7%C3%A3o-de-cobran%C3%A7as
