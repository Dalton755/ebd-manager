# Relatório da Missão 08: Notificações e automações

Branch: `feat/avaliacoes-missao-08` (a partir de `feat/avaliacoes-missao-07`, `3d0a8d8`).
Ambiente publicado: homologação de avaliações, https://ebd-manager-avaliacoes-hml.nethanel-tec.workers.dev (Worker `ebd-manager-avaliacoes-hml`, mesmo D1 e R2).
Não foram alterados: branch `main`, Worker e banco de produção, credenciais de produção, integrações da ADVE e configurações de notificações de produção. Nenhum serviço pago, Supabase ou Vercel. A Missão 09 não foi iniciada.

## 1. Funcionalidades

**Motor de automações (Cron Trigger, sem sessões ativas)**
- Liberação agendada, encerramento automático, expiração de tentativas pelo cronômetro individual, correção automática, divulgação agendada e "após o encerramento" (com a data efetiva quando a avaliação é encerrada antes do previsto).
- Detecção de eventos e processamento da fila de notificações na mesma execução, com reprocessamento controlado pelo administrador.
- Trava global contra execuções simultâneas, registro de cada execução (origem, atraso do disparo, duração, resumo, erro) e limpeza das execuções com mais de 90 dias.

**Notificações para alunos**
- Nova avaliação: "Nova avaliação disponível" e "Uma nova avaliação de [título] está disponível. Confira o prazo e participe.", somente aos elegíveis.
- Lembretes de 24 h, 2 h e 30 min antes do encerramento, cada um ligável pela igreja. Vão só a quem não concluiu, não está respondendo e tem tentativa disponível. Uma avaliação criada com prazo curto não recebe lembretes retroativos.
- Avaliação em andamento: 10 minutos antes do fim, considerando o que vier primeiro entre o cronômetro individual e o prazo global.
- Resultado disponível: só depois da divulgação efetiva. O texto não revela nota, gabarito nem aprovação.
- Alterações importantes agrupadas em janelas de 30 minutos: mudança de prazo (a partir de 15 minutos de diferença), cancelamento, revisão de resultado divulgado e anulação que altera resultado divulgado. O cancelamento descarta os avisos pendentes da avaliação.

**Professores**
- Novas entregas consolidadas por hora.
- Resumo diário de correções pendentes no horário preferencial.
- Avaliação perto do encerramento (24 h), encerrada com correções pendentes e resultados corrigidos aguardando divulgação manual.
- Sempre conforme a responsabilidade atual pelas classes (classe do professor ou aulas em que está escalado).

**Administração e superintendência**
- Resumo pedagógico diário e/ou semanal (às segundas), com os indicadores reais da Missão 07: disponíveis, encerradas, participação, média, correções pendentes, aguardando divulgação e classes em acompanhamento.

**Preferências** (`/notificacoes/preferencias`)
- Avaliações, lembretes, resultados, entregas, correções, resumo diário e semanal.
- Horário preferencial e horário de silêncio, no fuso da igreja.
- Canais Push e caixa interna; ativar e desativar o Push no dispositivo; enviar teste.
- Quando o navegador já recusou a permissão, o aplicativo não pede de novo: mostra como liberar e registra a recusa.

**Central de notificações** (`/notificacoes` e sino)
- Contador de não lidas, histórico paginado, marcar uma ou todas como lidas.
- Filtros por categoria: Avaliações, Lembretes, Resultados, Alterações, Correções, Resumos, Aulas, Comunicados e Outras.
- Navegação direta. Para avisos de avaliações, o destino é conferido no servidor com as permissões atuais: quem perdeu o acesso ou ainda não tem resultado divulgado volta à lista com um aviso.

**Automações e diagnóstico** (`/avaliacoes/automacoes`, administrador e superintendente)
- Lembretes ligáveis e autorização de exportação para professores (somente o administrador altera).
- Última execução, próxima prevista, execuções e erros nas últimas 24 h, atraso do disparo e fila por estado.
- Retentativas e atrasadas, enviadas e abertas, Push aceitos pelo serviço e confirmados no aparelho.
- Inscrições válidas e inválidas removidas, falhas recentes e botão de reprocessar falhas.
- Nada de secrets, tokens ou endpoints.

**Correções da Missão 07**
- Classe histórica: a tentativa grava a classe no início (`REGISTRADA`). Para tentativas antigas, o preenchimento usa evidência confiável: classe única da avaliação ou presença registrada na aula. Sem evidência, a tentativa fica `INDETERMINADA` e aparece como "Classe original não determinada", sem inventar vínculo. Os encerramentos guardam o retrato do público (`avaliacao_publico_historico`), e as análises usam a classe histórica.
- Encerramento antecipado: a divulgação "Após o encerramento" usa a data efetiva. Tentativas com correção pendente continuam protegidas.
- Ranking desabilitado por padrão para igrejas novas. As configurações existentes foram preservadas.
- Desempate por tempo opcional, desligado por padrão. A ordem prioriza o desempenho pedagógico (média e participação); empatados ficam empatados.
- O administrador autoriza ou revoga a exportação de relatórios por professores, sempre no escopo das classes deles, com registro na auditoria.

## 2. Arquivos

Novos:
- `worker/assessment-automation.mjs`: execução do Cron, transições, detecção de eventos, alterações e resumos.
- `worker/assessment-notifications.mjs`: fila, revalidação, entrega interna e Push, preferências, configuração, teste, confirmação de recebimento, destino, diagnóstico, reprocessamento e rotas.
- `worker/assessment-notifications-core.mjs`: regras puras (tipos, categorias, preferências padrão, fuso e silêncio, lembretes, backoff, classificação do Push, mensagens, links seguros).
- `d1/migrations/0021_avaliacoes_notificacoes.sql` e `scripts/gerar-migracao-avaliacoes-notificacoes.mjs`.
- `scripts/hml-vapid-key.mjs`: gera a chave VAPID exclusiva da homologação.
- `src/modules/notifications/pages/NotificationPages.tsx` (central e preferências) e `src/modules/assessments/pages/AutomationsPage.tsx`.
- `tests/assessment-automation.test.mjs` e `e2e-local/roteiros/m08.local.mjs`.

Alterados:
- Worker:
  - `worker/assessment-schema.mjs`
  - `worker/assessment-attempts.mjs` (classe registrada)
  - `worker/assessment-lifecycle.mjs` (origem AUTOMACAO, retrato do público)
  - `worker/assessment-grading.mjs` e `worker/assessment-grading-core.mjs` (data efetiva)
  - `worker/assessment-analytics.mjs` e `worker/assessment-analytics-core.mjs`
  - `worker/assessments-preview.mjs` e `worker/assessment-core.mjs` (menu)
  - `worker/notifications-preview.mjs` (categoria, filtro e paginação)
  - `worker/push-preview.mjs` (envio reutilizável; o despacho antigo ignora os tipos AV_)
  - `worker/d1-preview.mjs` (Cron e health)
- `public/sw.js`: links de avaliações, tag do aviso, confirmação de recebimento e abertura.
- Frontend:
  - sino
  - `PushNotificationService` (sem pedir permissão de novo)
  - `NotificationRepository` e `NotificationService`
  - router
  - página de avaliações
  - ranking (desempate)
  - tipos
- `wrangler.hml-avaliacoes.jsonc` (Cron e variável), `.github/workflows/deploy-hml-avaliacoes.yml` (chave VAPID), `scripts/hml-smoke-permissoes.mjs` (bloco M08), `d1/hml/bootstrap-homologacao.sql`.
- Testes existentes ajustados ao ranking privado por padrão, ao menu e à contagem de tabelas.

## 3. Migrations

`0021_avaliacoes_notificacoes.sql` é incremental e não destrutiva:
- `ADD COLUMN` com padrão em `avaliacao_configuracoes`: lembrete_24h, lembrete_2h e lembrete_30min (ligados), ranking_desempate_tempo e exportacao_professores (desligados).
- `ADD COLUMN` em `avaliacao_tentativas`: classe_id e classe_origem.
- Tabelas novas:
  - `avaliacao_notificacoes_fila`
  - `avaliacao_notificacao_preferencias`
  - `avaliacao_publico_historico`
  - `automacao_execucoes`, `automacao_travas` e `automacao_estado`
- Índices.
- `CREATE TABLE IF NOT EXISTS` para as tabelas de apoio já existentes em produção e criadas fora das migrations (`notificacoes_preferencias`, `notificacoes_push_envios`, `notificacoes_campanha_destinatarios`).
- Preenchimento da classe histórica somente onde `classe_origem IS NULL`, idempotente.

As colunas `p256dh`/`auth` de `push_dispositivos` são garantidas pelo Worker com verificação PRAGMA, porque produção já as possui. A tabela `avaliacao_notificacoes_enviadas` (M01, sem uso) não foi tocada.

## 4. Endpoints

| Método | Caminho | Perfil |
|---|---|---|
| GET/PUT | `/api/avaliacoes/notificacoes/preferencias` | todos os perfis de avaliações (cada um as próprias) |
| POST | `/api/avaliacoes/notificacoes/teste` | idem, 1 a cada 30 s |
| POST | `/api/avaliacoes/notificacoes/recebida` | destinatário (`{id, evento: recebida\|aberta}`, chamado pelo Service Worker) |
| GET | `/api/avaliacoes/notificacoes/destino?id=` | destinatário; confere o acesso atual |
| GET | `/api/avaliacoes/notificacoes/configuracao` | administrador, superintendente e professor (leitura) |
| PUT | `/api/avaliacoes/notificacoes/configuracao` | administrador |
| GET | `/api/avaliacoes/automacoes/diagnostico` | administrador e superintendente |
| POST | `/api/avaliacoes/automacoes/reprocessar` | administrador, com `confirmacao: true` |
| GET | `/api/notifications?categoria=&nao_lidas=1&limite=&antes=` | existente, agora com categoria, filtro e paginação (formato anterior preservado) |

## 5. Configuração do Cron

- `wrangler.hml-avaliacoes.jsonc`: `"triggers": {"crons": ["* * * * *"]}` e `AVALIACOES_AUTOMACOES = "1"`. A conta passa a ter 3 Cron Triggers (limite do plano gratuito: 5).
- Em homologação (`ENVIRONMENT=hml`), o handler agendado roda só as automações de avaliações. Lembretes de aulas, campanhas, Kerygma e cobranças continuam desligados ali.
- Em produção nada muda: sem a variável, o motor não roda e o comportamento anterior é mantido.
- Limites por execução (variáveis opcionais): 25 igrejas, 40 itens da fila, 25 envios Push, 4 lotes de correção por igreja e 20 s de orçamento de tempo.
- **Frequência:** a cada minuto.
- **Capacidade:** cerca de 40 notificações por minuto (2.400 por hora). O lote é ajustável por variável, conforme o limite de CPU e de subrequisições do plano.
- **Atraso máximo esperado:** uma liberação, um encerramento ou uma divulgação acontece em até cerca de 1 minuto (o disparo do Cron mais a execução). Um aviso entra na fila na mesma execução e é entregue em até 1 minuto, ou na proporção do volume, a 40 por minuto. Uma alteração aguarda 5 minutos para agrupar. Um Push em retentativa espera 1, 2, 4 e 8 minutos.
- **Medido na homologação:** 1,06 s por execução, com a liberação feita pelo Cron sem usuários conectados (seção 9).

## 6. Arquitetura

Cron (scheduled) → `runAutomations`:
1. Trava global (`automacao_travas`, 4 min) e registro em `automacao_execucoes`.
2. Transições por igreja, reaproveitando `syncSchedules`, `syncAttempts` e `syncGrading` das missões anteriores (sem mecanismo duplicado).
3. Detecção, gravando na fila com `INSERT OR IGNORE` e chave de idempotência.
4. Processamento da fila em lote:
   - reserva atômica
   - revalidação de elegibilidade, permissão e preferências
   - caixa interna (`notificacoes`, com id igual ao do item)
   - Push pela chave VAPID e pela criptografia já existentes (`push-preview.mjs`)

O despacho Push antigo ignora os tipos `AV_`, para não enviar duas vezes.

Estados da fila: PENDENTE, PROCESSANDO, ENVIADA, FALHA, CANCELADA e IGNORADA. Cada item guarda igreja, destinatário, tipo, entidade, data programada, tentativas, próxima tentativa, data de processamento, motivo da falha, chave de idempotência, canais (interno e Push), aceite pelo serviço Push, confirmação de recebimento no aparelho e abertura.

## 7. Regras de envio e idempotência

- **Chaves:**
  - `nova:{avaliação}:{pessoa}`
  - `lembrete:{minutos}:{avaliação}:{pessoa}`
  - `andamento:{tentativa}`
  - `resultado:{avaliação}:{pessoa}`
  - `prof-encerra|prof-encerrada|prof-divulgar:{avaliação}:{professor}`
  - `entregas:{professor}:{hora}`
  - `alteracao:{avaliação}:{pessoa}:{janela de 30 min}`
  - `resumo-*:{pessoa}:{data local}`
  - `teste:{pessoa}:{janela de 30 s}`
  - Índice UNIQUE na fila.
- **Sem reenvio:** o item ENVIADO nunca volta à fila. A caixa interna usa o id do item, então nunca é gravada duas vezes. Uma retentativa só refaz o canal Push que falhou.
- **Concorrência:** trava global por execução e reserva do lote com `UPDATE ... WHERE status='PENDENTE' RETURNING`. Itens presos em PROCESSANDO por mais de 5 minutos voltam à fila, ou viram FALHA no limite de tentativas.
- **Push:**
  - 2xx: aceito.
  - 404/410: inscrição inválida, removida e registrada só pelo hash do endpoint.
  - 400/403/413: recusado.
  - Demais códigos: temporário, com nova tentativa em 1, 2, 4 e 8 min, até 5 tentativas, depois FALHA.
- **Revalidação imediata antes do envio:** pessoa ativa na igreja, elegibilidade atual, resultado ainda divulgado, responsabilidade atual do professor e preferências.
- **Silêncio:** a caixa interna recebe na hora e o Push espera o fim do período. Se o aviso perderia o sentido até lá (o prazo termina antes), o Push não é enviado.
- **Sem retroativos em massa:** só entram avaliações liberadas depois da ativação do motor, ou liberadas pelo próprio motor, e no máximo dos últimos 2 dias.
- **Links:** só caminhos internos conhecidos, tanto no servidor (`safeUrl`) quanto no Service Worker.

## 8. Testes

- `npm test`: 188 de 188 (mais o caso do primeiro disparo dentro do teste de retroativos) testes passando (Node `--test`, D1 simulado com node:sqlite).
- `tsc -b`: sem erros. `npm run build`: concluído. `eslint .`: 189 problemas, iguais à linha de base anterior, sem problemas novos nos arquivos desta missão.

Os 24 itens pedidos estão em `tests/assessment-automation.test.mjs`:

| # | Item | Teste |
|---|---|---|
| 1 | Liberação sem usuários | "1 e 7": agendada vence, `runAutomations` libera com origem AUTOMACAO sem requisições |
| 2 | Encerramento automático | "2, 3, 4 e 10": encerramento AUTOMATICO, evento e retrato do público |
| 3 | Expiração | idem: tentativa EXPIRADA, finalização AUTOMATICA |
| 4 | Correção automática | idem: correção CONCLUIDA pelo motor |
| 5 | Divulgação agendada | "5 e 6": vencida é divulgada e notificada |
| 6 | Encerramento antecipado | idem: divulga na data efetiva; correção pendente continua protegida |
| 7 | Nova avaliação | "1 e 7": título, mensagem e link exatos, só ao elegível |
| 8 | Lembretes | "8 e 9": janela de 2 h, configuração da igreja, sem retroativo em prazo curto |
| 9 | Exclusão de quem concluiu | idem: nem lembrete nem aviso de nova a quem concluiu ou está respondendo |
| 10 | Resultado | "2, 3, 4 e 10": sem nota nem gabarito no texto ou no Push |
| 11 | Preferências | "11, 12 e 13": validação, desativação, só caixa interna |
| 12 | Silêncio | idem: Push adiado, caixa imediata, sem duplicar |
| 13 | Fuso | idem: resumo às 07:00 de São Paulo e de Tóquio |
| 14 | Duplicidade | "1 e 7" e "14 e 15": execuções repetidas e UNIQUE |
| 15 | Concorrência | "14 e 15": execuções simultâneas, 3 processadores, item abandonado |
| 16 | Retentativas | "16 e 17": backoff crescente, limite, reprocessamento autorizado |
| 17 | Inscrições inválidas | idem: 410 remove a inscrição e registra só o hash |
| 18 | Central | "18": categorias, paginação, marcar lidas, destino conferido |
| 19 | Isolamento | "19 e 22": itens, diagnóstico e reprocessamento por igreja |
| 20 | Transferência de alunos | "20": classe da tentativa preservada, avisos revalidados, professor que saiu da classe |
| 21 | Privacidade do ranking | "21": desabilitado por padrão em igreja nova |
| 22 | Permissões de exportação | "19 e 22": autorizar e revogar, escopo do professor, auditoria |
| 23 | Grandes volumes | "23": 301 alunos em lotes de 40, sem duplicidade |
| 24 | Regressão das missões 01 a 07 | suíte completa (188) e smoke de homologação |

Também passaram a migração 0021 (backfill com evidência, idempotente), as alterações agrupadas (prazo e cancelamento numa só notificação, mudança irrelevante ignorada) e o caso sem retroativo.

**E2E local** (`wrangler dev --local --test-scheduled`, Chromium, 390×844 e 1366×900): 24 verificações sem falhas.
- Agendada liberada pelo Cron simulado sem ninguém conectado.
- Sino com contador e central com o aviso.
- Filtro por categoria e navegação direta.
- Preferências do aluno e do professor, teste de notificação e preferência salva.
- Painel de automações sem segredos e com a última execução concluída.
- Cartões novos, desempate do ranking, professor sem diagnóstico.
- Nenhuma rolagem horizontal.

Capturas em `/mnt/project-files/avaliacoes/missao-08/capturas/`.

## 9. Evidências sem usuários conectados (homologação)

Smoke do primeiro deploy (`4757cfa`): a avaliação foi agendada para 75 s depois e nenhuma requisição de usuário foi feita depois disso.
- O Cron a liberou com origem `AUTOMACAO`.
- A última execução foi `CRON`, `CONCLUIDA`, com 1.063 ms.
- A chave VAPID exclusiva da homologação foi criada (valor não exibido).

Nesse primeiro deploy, o primeiro disparo do Cron aconteceu depois do horário de liberação. Pela regra "sem retroativo", o aviso não saiu. A regra foi ajustada no commit `dc3f3c2`: uma avaliação liberada pelo próprio motor é avisada, e as liberadas antes da ativação continuam sem aviso. Esse caso tem teste.

Deploy final (`75cfda4`), workflow concluído com sucesso e smoke com **85 de 85 verificações aprovadas**:
- Cron sem usuários: `{"segundos":133,"status":"LIBERADA","origem":"AUTOMACAO","fila":1,"processadas":1,"entregues":1}`.
- O aluno recebeu "Nova avaliação disponível" com o texto e o link previstos. O aluno de outra classe não recebeu.
- Última execução: `CRON`, `CONCLUIDA`. Atraso do disparo de 0,5 s; duração entre 0,7 e 2,8 s.
- Health: revisão `avaliacoes-m08`, automações habilitadas, Push configurado com a chave VAPID da homologação (preservada entre deploys).
- Regressões M01 a M07 do smoke continuam aprovadas.

## 10. Publicação e commit final

- Commits: `4757cfa` (missão), `dc3f3c2` (ajuste do primeiro disparo) e `75cfda4` (smoke e relatório). **Commit final: `75cfda4`.**
- Publicado somente em `ebd-manager-avaliacoes-hml`, pelo workflow da homologação, com revisão `avaliacoes-m08`.

## 11. Push real: estados distintos

O relatório e o diagnóstico separam três estados:
1. **Entregue na caixa interna** (`canal_interno=ENTREGUE`).
2. **Aceito pelo serviço Push** (`canal_push=ACEITO`, `push_aceito_em`): o serviço recebeu a mensagem, o que não prova que ela apareceu no aparelho.
3. **Confirmado no aparelho** (`recebida_em`, gravado pelo Service Worker ao exibir o aviso) e **aberto** (`aberta_em`).

O teste real em dispositivo exige um aparelho autorizado. Ele está no checklist manual e ainda não foi feito.

## 12. Custos adicionais estimados

- Nenhum serviço novo ou pago.
- Cron Triggers estão incluídos no plano: a conta passa de 2 para 3, com limite de 5.
- Cerca de 1.440 execuções por dia. Cada execução ociosa faz cerca de 10 a 15 consultas D1 leves, o que dá de 15 a 25 mil leituras de linhas por dia, dentro da franquia gratuita (5 milhões de linhas lidas e 100 mil gravadas por dia).
- Gravações são proporcionais aos avisos: 2 a 3 linhas por notificação.
- O Push usa os serviços gratuitos dos navegadores (FCM, Mozilla e Apple).

## 13. Limitações

- O teste real de recebimento no aparelho não foi feito: depende de um dispositivo autorizado (checklist).
- No plano gratuito do Workers, o limite de CPU por execução restringe o lote. Os valores padrão são conservadores e ajustáveis por variável sem novo código.
- A confirmação de recebimento depende do Service Worker atualizado no aparelho. Aparelhos com a versão antiga continuam recebendo, mas não confirmam.
- Resumos e entregas usam a janela de 15 minutos e a hora cheia anterior. O horário preferencial é respeitado com precisão de até 15 minutos.
- Tentativas antigas sem evidência confiável de classe ficam como "Classe original não determinada", por decisão: nenhum vínculo é inventado.
- Os avisos de aulas e campanhas existentes não mudaram. As preferências de categoria deles continuam no sino.

## 14. Checklist manual (homologação)

1. Entrar como aluno de teste no celular, abrir Notificações > Preferências e ativar o Push neste dispositivo.
2. Tocar em "Enviar notificação de teste". Conferir se o aviso aparece com o app fechado e anotar se apareceu.
3. No diagnóstico (administrador), conferir "Push aceitos pelo serviço" e "confirmadas no aparelho".
4. Recusar a permissão em outro navegador e conferir que o app não pede de novo e mostra a orientação.
5. Agendar uma avaliação para dali a 3 minutos, sair do sistema e conferir depois o aviso "Nova avaliação disponível" e o status liberado.
6. Configurar um horário de silêncio cobrindo o momento atual, repetir o passo 5 e conferir o aviso na central e o Push só depois do horário.
7. Como administrador, autorizar e revogar a exportação por professores e conferir o professor exportando só as próprias classes.
8. Conferir o ranking desabilitado para alunos numa igreja nova e testar o desempate por tempo.
9. Encerrar antecipadamente uma avaliação "após o encerramento" e conferir a divulgação em até 1 minuto.
