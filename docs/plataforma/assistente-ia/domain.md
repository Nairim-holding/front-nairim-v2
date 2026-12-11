# Domínio

## Modelos (`prisma/schema.prisma`, todos em `TENANT_MODELS`)
| Modelo | Guarda |
|---|---|
| `AiSettings` | uma por empresa: `enabled`, aceite dos termos (versão, data, quem), limites e retenção (90 dias). Auditado. |
| `AiConversation` | conversa de um usuário; `history_start_seq` marca o que já saiu do contexto do modelo. Exclusão física. |
| `AiMessage` | `llm_payload` (o que foi trocado com o modelo, pseudonimizado), `display_text`/`display_blocks` (tela), tokens, custo, tipo de resposta e conferência. `@@unique(conversation_id, seq)` e `(conversation_id, client_message_id)`. |
| `AiEntityRef` | referência opaca (`IMV` imóvel, `INQ` inquilino, `PRO` proprietário, `LOC` contrato, `CEN` centro, `FOR` fornecedor, `IMB` imobiliária) → ID e rótulo, válida só na conversa. |
| `AiUsageDaily` | consumo por empresa, usuário e dia (São Paulo). |

## Ferramentas (`src/infra/ai/tools/`)
| Nome | Recurso | Regra reaproveitada |
|---|---|---|
| `resumo_carteira` | `dashboard` | ocupação do Dashboard, sem a reconciliação que grava; ocupado cujos contratos já terminaram conta como disponível |
| `listar_contratos` | `leases` | situação por data (`shared/utils/lease-status.ts`) |
| `alugueis_em_atraso` | `leases` | `findOverdueLeasesForCompany` (sem contatos da imobiliária) |
| `resumo_financeiro` | `financial-reports` | `PrismaFinancialReportsRepository` (Data Efetiva, sem transferências); devolve também a **média mensal** (total ÷ meses do período) |
| `listar_lancamentos` | `financial-transactions` | descrição só na tela |
| `buscar_cadastro` | `properties`, `tenants` ou `owners` | imóvel é achado por nome **ou endereço** (sem acento, sem diferenciar maiúsculas); dados de locação só com `leases` |
| `listar_imoveis` | `properties` | quais imóveis: por situação (disponível, ocupado, vendido), proprietário e período de compra; ordena por nome, data ou valor de compra |
| `patrimonio_imoveis` | `properties` | soma do valor de compra (e do valor venal, ao lado), por situação |
| `detalhe_imovel` | `properties` (contratos e comissão exigem `leases`) | ficha de um imóvel (por referência ou por nome/endereço): valores, IPTU dos últimos 3 anos e forma de pagamento, imobiliária e comissão |
| `calcular` | nenhum (aparece para quem consulta algum módulo) | soma, média, diferença, percentual, divisão e multiplicação em `core/ai/calc.ts`; só aceita números que já apareceram na conversa |

Limites: 50 linhas por resposta, período de até 24 meses, 20 mil linhas lidas para somar (acima disso recusa), 3 s por consulta, 4 rodadas e 6 consultas por pergunta, 800 tokens de saída.

## Regras de negócio adotadas
Foram escolhas nossas, a partir das perguntas da diretoria; confirme com o cliente se alguma não bater com o que ele espera.
- **Patrimônio em imóveis** = soma do **valor de compra** (campo "Valor de compra"). O valor venal (`market_value`, rotulado "Valor Venal" no sistema) vai ao lado. Imóveis vendidos ficam de fora, salvo pedido explícito. Imóvel sem valor cadastrado não entra na soma e é contado à parte, e a resposta avisa.
- **Imóvel vago** = situação "disponível" pela regra do Dashboard: ocupado com todos os contratos não cancelados já encerrados também é vago.
- **Média mensal** = total do período ÷ número de meses do período (`monthsInPeriod`: dias ÷ 30,4375, arredondado, mínimo 1). Seis meses de 11/06 a 11/12 dão 6.
- **Repasse para a imobiliária** = comissão da imobiliária no contrato: o valor gravado em `Lease.commission_amount`, ou, se for zero, aluguel × `Lease.agency_commission` (%). A imobiliária do imóvel é a do cadastro do imóvel; a do contrato aparece junto.
- **IPTU**: valor base de referência do imóvel (`PropertyValue.property_tax`) e, por ano, a forma de pagamento escolhida e os valores/vencimentos (`PropertyIptu`).

## Segurança
- Isolamento: sessão → `runWithTenant` em cada consulta → `company_id` explícito → usuário de banco somente leitura.
- Permissões: o modelo só recebe as ferramentas permitidas e a permissão é relida antes de cada consulta. `calcular` só aparece para quem consulta algum módulo; contratos e comissão da ficha do imóvel só com `leases`.
- Entrada: CPF, CNPJ, RG, e-mail e telefone são removidos da pergunta. **Nomes e endereços digitados pelo usuário seguem para o provedor**; os que vêm do banco vão só como referência.
- Endereço: o modelo nunca recebe rua nem número; a busca por endereço roda no servidor. No banco, `Address` é liberado por coluna (rua, número, bairro, cidade, UF); CEP, complemento e coordenadas ficam negados.
- Saída: sem HTML nem imagens; só links `/dashboard/...`; marcador no prompt bloqueia vazamento das instruções.
- Rota: confere `Origin`, corpo de até 8 KB, validação estrita.
- Voz: o navegador transcreve e entrega só texto; o Nairim não recebe áudio. Ver [operação](operacao.md).
- Logs: só metadados (empresa, etapa, código do erro).

## Respostas
`answer_kind`: `ANSWER`, `NOT_FOUND` (todas as consultas vazias), `FORBIDDEN`, `REFUSAL`, `ERROR`, `ABORTED`.

`grounding`: `UNVERIFIED` quando há número, data ou referência que não consta na pergunta, na data de hoje nem nos resultados das consultas **da conversa**, inclusive de turnos anteriores (`core/ai/grounding.ts`). É um alerta; a tabela exibida vem do banco. A primeira versão exigia consulta no próprio turno, o que marcava como não verificada a explicação correta de um valor já mostrado ("como chegou nesse valor?"); a regra foi relaxada (ver [changelog](changelog.md)), porque o que protege contra valor inventado é a conferência por valor, não a existência de consulta nova.

## Limites de uso (`infra/ai/usage-guard.ts` + `AiSettings`)
6 perguntas por minuto e 1 resposta por vez por usuário (memória) · 40 perguntas e 150 mil tokens por dia (fora do cache + saída) · US$ 5 por mês por empresa.
