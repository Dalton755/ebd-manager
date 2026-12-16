# Integração opcional com a Igreja ADVE

Criada na Missão 08.2 da Igreja ADVE. **Desligada por padrão**: sem as variáveis abaixo, todas as rotas respondem
`503 nao_configurado` e o EBD Manager funciona exatamente como antes. O EBD Manager continua a fonte oficial;
a ADVE só lê dados de quem vinculou a própria conta, e nunca escreve aqui.

## Protocolo
`nethanel-sig v1` (HMAC-SHA256 com serviço, chave A/B, horário ±300 s, nonce de uso único e hash do corpo;
respostas também assinadas). Implementação: `worker/nethanel-sig.mjs` (cópia idêntica à da ADVE).

## Rotas chamadas pela ADVE (assinadas, sem cookie)
| Método | Caminho | Retorno |
|---|---|---|
| GET | `/api/integrations/adve/v1/health` | `{ok, service}` |
| GET | `/api/integrations/adve/v1/students/:subject?include=class,attendance` | dados da própria pessoa vinculada (classe, trimestre, próxima aula, professor, horário, material; presença só se pedida). `grades` é sempre `null`: o EBD Manager não registra notas. |
| GET | `/api/integrations/adve/v1/summary` | agregados: classes, alunos, taxa de presença validada do trimestre, próximas 10 aulas (classe, professor, título). Sem dado individual. |
| POST | `/api/integrations/adve/v1/links/revoked` | `{subject}` → remove o vínculo local |

## Rotas da pessoa (sessão EBD, mesma origem)
`GET /api/adve/status`, `POST /api/adve/link {code}`, `POST /api/adve/unlink`. Tela: **Meus dados → Aplicativo Igreja ADVE**.

## Vínculo
O código de 8 caracteres é gerado na ADVE (10 min, uso único, com consentimento por item). O EBD envia à ADVE só
um identificador opaco `ebd_` + SHA-256 do ID interno — nunca nome, e-mail ou ID. Só pessoas ativas da igreja
`ADVE_IGREJA_ID` podem vincular. Desvincular apaga apenas o vínculo; nenhum registro oficial da EBD é removido.

## Configuração (por ambiente, nunca no Git)
Variáveis: `ADVE_BASE_URL` (https), `ADVE_SERVICE_ID` (ex.: `igreja-adve-hml`), `EBD_SERVICE_ID` (ex.: `ebd-manager-hml`),
`ADVE_IGREJA_ID`, `EBD_PUBLIC_URL` (opcional), `ADVE_ACTIVE_KEY_ID` (`A`/`B`, opcional).
Segredos (`wrangler secret put`): `ADVE_KEY_A`, `ADVE_KEY_B` (≥ 32 caracteres; o mesmo valor configurado na ADVE como
`INTEGRATION_EBD_KEY_A/B`). Banco: migration `d1/migrations/0014_adve_integration.sql` (o Worker também cria as tabelas se faltarem).

**Não configurar em produção** sem autorização do Product Owner. Hoje não existe ambiente de homologação do EBD
Manager com banco ativo (ver relatório da Missão 08.2 da Igreja ADVE).

## Testes
`node --test tests/adve-integration.test.mjs` — migrations reais em SQLite em memória, dados sintéticos, ADVE simulada
com o mesmo módulo de protocolo (prova o contrato; não substitui o teste real entre homologações).
