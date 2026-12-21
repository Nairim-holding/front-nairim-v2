# Domínio

## Modelos (`prisma/schema.prisma`, todos em `TENANT_MODELS`)
| Modelo | Guarda |
|---|---|
| `AiSettings` | uma por empresa: `enabled`, aceite dos termos (versão, data, quem), limites e retenção (90 dias). Auditado. |
| `AiConversation` | conversa de um usuário; `history_start_seq` marca o que já saiu do contexto do modelo. Exclusão física. |
| `AiMessage` | `llm_payload` (o que foi trocado com o modelo, pseudonimizado), `display_text`/`display_blocks` (tela), tokens, custo, tipo de resposta e conferência. `@@unique(conversation_id, seq)` e `(conversation_id, client_message_id)`. |
| `AiEntityRef` | referência opaca (`IMV` imóvel, `INQ` inquilino, `PRO` proprietário, `LOC` contrato, `CEN` centro, `FOR` fornecedor, `IMB` imobiliária, `CTA` conta/instituição financeira) → ID e rótulo, válida só na conversa. |
| `AiUsageDaily` | consumo por empresa, usuário e dia (São Paulo). |

## Ferramentas (`src/infra/ai/tools/`)
| Nome | Recurso | Regra reaproveitada |
|---|---|---|
| `resumo_carteira` | `dashboard` | ocupação do Dashboard, sem a reconciliação que grava; ocupado cujos contratos já terminaram conta como disponível; **taxa de vacância física** = disponíveis ÷ (ocupados + disponíveis); também conta proprietários, inquilinos, imobiliárias e fornecedores cadastrados (cada um só com a permissão do módulo) |
| `listar_contratos` | `leases` | situação por data (`shared/utils/lease-status.ts`); filtra por índice de reajuste e por dias para o término; ordena nos dois sentidos |
| `alugueis_em_atraso` | `leases` | `findOverdueLeasesForCompany` (sem contatos da imobiliária); `agrupar_por` inquilino ou imóvel devolve o ranking de quem mais deve (total, maior atraso, pendências, contratos) e `inquilino_ref` filtra um inquilino |
| `resumo_financeiro` | `financial-reports` (planejado exige `planning`) | `PrismaFinancialReportsRepository` (Data Efetiva, sem transferências); devolve também a **média mensal** (total ÷ meses do período), o percentual de cada grupo e, por categoria/subcategoria, o **planejado** do período (regra do Planejamento: um valor por mês), quanto passou dele, as planejadas sem lançamento e os dias até o fim do período |
| `comparar_periodos` | `financial-reports` | dois períodos lado a lado (receitas, despesas, resultado): diferença, sentido e variação %; opcionalmente as categorias que mais mudaram. Variação sobre base zero vem como "sem base de comparação" |
| `listar_lancamentos` | `financial-transactions` | descrição só na tela; filtra por fornecedor |
| `buscar_cadastro` | `properties`, `tenants`, `owners` ou `financial-suppliers` | imóvel é achado por nome **ou endereço** (sem acento, sem diferenciar maiúsculas); dados de locação só com `leases` |
| `listar_imoveis` | `properties` | quais imóveis: por situação, proprietário, período de compra, quartos e garagem; ordena por nome, data, valor, área ou tempo vago. Traz características, área e, para os disponíveis, desde quando estão vagos (dia seguinte ao fim do último contrato não cancelado) |
| `patrimonio_imoveis` | `properties` | soma do valor de compra (e do valor venal, ao lado), por situação |
| `valor_atualizado_imovel` | `properties` | referência de valor de venda: compra corrigida por IPCA, IGP-M ou INPC (índices do cadastro), valor por m², faixa de compra por m² da carteira no mesmo tipo simulação com o m² **informado pelo usuário** e faixa a partir de anúncios pesquisados (ao menos dois). Não é avaliação de mercado: o sistema não tem anúncios nem vendas da região |
| `pesquisar_na_internet` | qualquer consulta a um módulo; `imovel_ref` exige `properties` | Search API da DeepSeek (até 6 páginas, sem abrir os links): preços anunciados, índices, leis do mercado. Vai só a consulta, mais bairro e cidade quando é sobre um imóvel; consulta com código do cadastro ou dado pessoal é recusada. O retorno é conteúdo de terceiros |
| `detalhe_imovel` | `properties` (contratos e comissão exigem `leases`) | ficha de um imóvel (por referência ou por nome/endereço): valores, IPTU dos últimos 3 anos e forma de pagamento, imobiliária e comissão |
| `vencimentos_iptu` | `properties` | parcelas de IPTU que vencem num período (`PropertyIptu`); o cadastro não diz se a parcela foi paga e a resposta avisa |
| `carteira_agrupada` | `properties` (aluguel e comissão exigem `leases`) | imóveis, ocupação, contratos, aluguel e comissão por proprietário, imobiliária, tipo, cidade ou bairro; rua, número e CEP nunca saem |
| `listar_reparos` | `repairs` | reparos por situação, período ou imóvel; descrição e profissional só na tela, fornecedor como referência |
| `receita_por_imovel` | `financial-reports` | receita realizada por imóvel (pelo contrato do lançamento; aluguel antigo sem contrato é ligado pela regra do relatório de locações) e por proprietário; o que não dá para ligar a um imóvel é informado à parte |
| `faturas_cartao` | `financial-cards` | faturas em aberto ou pagas; o cartão vai como referência `CAR` |
| `resumo_investimentos` | `investments` | saldo, aplicado, rendimento, por tipo de produto e vencimentos dos próximos 90 dias (mesma matemática da tela); instituição e produto só na tela |
| `saldo_contas` | `financial-institutions` | saldo de cada conta ativa: receitas − despesas concluídas com data efetiva até hoje (pelo tipo da categoria), a regra do gráfico Saldo por Conta do Dashboard; a conta vai como referência `CTA` |
| `calcular` | nenhum (aparece para quem consulta algum módulo) | soma, média, diferença, percentual, divisão e multiplicação em `core/ai/calc.ts`; só aceita números que já apareceram na conversa |

## Gráficos (`core/ai/charts.ts`)
Cada ferramenta pode devolver, além da tabela, um bloco `chart` montado no **servidor** com os mesmos números do banco; o modelo nunca desenha nem descreve o gráfico. Tipos: barras (vertical ou horizontal, até 10 itens, com a série "Planejado" quando há), rosca (com o total no centro) e meio-velocímetro do orçamento. Barra acima do planejado sai na cor de alerta.

| Ferramenta | Gráfico |
|---|---|
| `resumo_financeiro` | por mês: barras; Receitas e despesas: rosca Despesas × Disponível (ou barras se a despesa passou da receita); uma categoria com planejamento: velocímetro "Orçamento: …"; demais: ranking Gasto × Planejado |
| `saldo_contas` | ranking do saldo por conta |
| `resumo_carteira` | rosca Ocupados × Disponíveis com a vacância no centro |
| `receita_por_imovel`, `carteira_agrupada`, `alugueis_em_atraso` (agrupado) | ranking |
| `resumo_investimentos` | rosca por tipo de produto |
| `comparar_periodos` | barras período A × B |

Gráfico com menos de dois itens (ou orçamento sem valor planejado) não é gerado. O gráfico aparece antes da tabela da mesma consulta.

Limites: 50 linhas por resposta, período de até 24 meses, 20 mil linhas lidas para somar (acima disso recusa), 3 s por consulta, 7 rodadas e 10 consultas por pergunta, 800 tokens de saída.

O modelo às vezes escreve a chamada de ferramenta como **texto** (marcação `DSML`) em vez de chamada estruturada. O orquestrador segura os primeiros caracteres de cada rodada, descarta essa marcação, pede ao modelo que refaça a rodada e nunca a mostra ao usuário; na última rodada, cai na mensagem padrão.

## Regras de negócio adotadas
Foram escolhas nossas, a partir das perguntas da diretoria; confirme com o cliente se alguma não bater com o que ele espera.
- **Patrimônio em imóveis** = soma do **valor de compra** (campo "Valor de compra"). O valor venal (`market_value`, rotulado "Valor Venal" no sistema) vai ao lado. Imóveis vendidos ficam de fora, salvo pedido explícito. Imóvel sem valor cadastrado não entra na soma e é contado à parte, e a resposta avisa.
- **Imóvel vago** = situação "disponível" pela regra do Dashboard: ocupado com todos os contratos não cancelados já encerrados também é vago.
- **Média mensal** = total do período ÷ número de meses do período (`monthsInPeriod`: dias ÷ 30,4375, arredondado, mínimo 1). Seis meses de 11/06 a 11/12 dão 6.
- **Repasse para a imobiliária** = comissão da imobiliária no contrato: o valor gravado em `Lease.commission_amount`, ou, se for zero, aluguel × `Lease.agency_commission` (%). A imobiliária do imóvel é a do cadastro do imóvel; a do contrato aparece junto.
- **Planejado do período** = um valor do Planejamento por mês do período (FIXO: valor padrão; VARIÁVEL: valor do mês), mesma função da tela (`core/utils/planned-amount.ts`). Planejado da categoria = o dela mais o das subcategorias ativas. Só entra com Despesas ou Receitas, sem filtro de imóvel, centro ou fornecedor, e sem situação Pendente.
- **IPTU**: valor base de referência do imóvel (`PropertyValue.property_tax`) e, por ano, a forma de pagamento escolhida e os valores/vencimentos (`PropertyIptu`).

## Segurança
- Isolamento: sessão → `runWithTenant` em cada consulta → `company_id` explícito → usuário de banco somente leitura.
- Permissões: o modelo só recebe as ferramentas permitidas e a permissão é relida antes de cada consulta. `calcular` só aparece para quem consulta algum módulo; contratos e comissão da ficha do imóvel só com `leases`.
- Entrada: CPF, CNPJ, RG, e-mail e telefone são removidos da pergunta. Nomes **cadastrados** (inquilino, proprietário, fornecedor, imobiliária e imóvel) que o usuário digitar viram referência antes do envio (`pseudonymizeNames`, com a lista de `infra/ai/name-directory.ts`): nome completo ou uma palavra que identifica um só cadastro, sem diferenciar acento nem maiúsculas; só entram os módulos que o usuário pode ver. Nomes não cadastrados, endereços e palavras genéricas seguem como digitados; os que vêm do banco vão só como referência. A tela e o histórico mostram o texto como a pessoa escreveu.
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
