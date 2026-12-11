# Domínio

## Modelos (`prisma/schema.prisma`, todos em `TENANT_MODELS`)
| Modelo | Guarda |
|---|---|
| `AiSettings` | uma por empresa: `enabled`, aceite dos termos (versão, data, quem), limites e retenção (90 dias). Auditado. |
| `AiConversation` | conversa de um usuário; `history_start_seq` marca o que já saiu do contexto do modelo. Exclusão física. |
| `AiMessage` | `llm_payload` (o que foi trocado com o modelo, pseudonimizado), `display_text`/`display_blocks` (tela), tokens, custo, tipo de resposta e conferência. `@@unique(conversation_id, seq)` e `(conversation_id, client_message_id)`. |
| `AiEntityRef` | referência opaca (`IMV`, `INQ`, `PRO`, `LOC`, `CEN`, `FOR`) → ID e rótulo, válida só na conversa. |
| `AiUsageDaily` | consumo por empresa, usuário e dia (São Paulo). |

## Ferramentas (`src/infra/ai/tools/`)
| Nome | Recurso | Regra reaproveitada |
|---|---|---|
| `resumo_carteira` | `dashboard` | ocupação do Dashboard, sem a reconciliação que grava |
| `listar_contratos` | `leases` | situação por data (`shared/utils/lease-status.ts`) |
| `alugueis_em_atraso` | `leases` | `findOverdueLeasesForCompany` (sem contatos da imobiliária) |
| `resumo_financeiro` | `financial-reports` | `PrismaFinancialReportsRepository` (Data Efetiva, sem transferências) |
| `listar_lancamentos` | `financial-transactions` | descrição só na tela |
| `buscar_cadastro` | `properties`, `tenants` ou `owners` | dados de locação só com `leases` |

Limites: 50 linhas por resposta, período de até 24 meses, 20 mil linhas lidas para somar (acima disso recusa), 3 s por consulta, 4 rodadas e 6 consultas por pergunta, 800 tokens de saída.

## Segurança
- Isolamento: sessão → `runWithTenant` em cada consulta → `company_id` explícito → usuário de banco somente leitura.
- Permissões: o modelo só recebe as ferramentas permitidas e a permissão é relida antes de cada consulta.
- Entrada: CPF, CNPJ, RG, e-mail e telefone são removidos da pergunta. **Nomes digitados pelo usuário seguem para o provedor.**
- Saída: sem HTML nem imagens; só links `/dashboard/...`; marcador no prompt bloqueia vazamento das instruções.
- Rota: confere `Origin`, corpo de até 8 KB, validação estrita.
- Logs: só metadados (empresa, etapa, código do erro).

## Respostas
`answer_kind`: `ANSWER`, `NOT_FOUND` (todas as consultas vazias), `FORBIDDEN`, `REFUSAL`, `ERROR`, `ABORTED`.
`grounding`: `UNVERIFIED` quando há número, data ou referência que não veio das consultas (`core/ai/grounding.ts`). É um alerta; a tabela exibida vem do banco.

## Limites de uso (`infra/ai/usage-guard.ts` + `AiSettings`)
6 perguntas por minuto e 1 resposta por vez por usuário (memória) · 40 perguntas e 150 mil tokens por dia (fora do cache + saída) · US$ 5 por mês por empresa.
