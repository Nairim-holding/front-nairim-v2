# Lançamentos — Histórico

Atualize aqui a cada alteração no módulo. Mais recente primeiro.

### 2026-12-21 — Períodos predefinidos e personalizados (correções 59)
- **Arquivos** — `src/components/table/InlineEditableTable` e `src/components/ui/CalendarPicker`.
- **Razão** — agilizar a escolha de datas.
- **Impacto** — Aplicar confirma o intervalo e a data de referência juntos. Cancelar descarta ambos e os outros filtros permanecem intactos. A primeira consulta já usa os três meses anteriores até hoje no horário local. A grade combina as dimensões padrão com as preferências de colunas e os ajustes manuais.

### 2026-12-21 — Botão "Extrato bancário" passa a se chamar "Open Finance"

**Arquivos** `src/app/dashboard/(financeiro)/lancamentos/page.tsx`.

**Razão** Pedido do cliente.

**Impacto** Só o nome do botão muda; a janela aberta continua com o título "Extrato bancário".

### 2026-12-21 — Extrato: botão "Atualizar agora"

**Arquivos** `OpenFinanceStatementDialog.tsx`, `src/core/use-cases/open-finance/connection.ts`, `src/infra/open-finance/pluggy.ts`, `src/server/actions/open-finance.ts`.

**Razão** O extrato ficou parado em 17/12: sem o Auto-sync da Pluggy (só em Produção), nada pedia novos dados ao banco.

**Impacto** O botão pede a atualização à Pluggy, acompanha por até dois minutos e recarrega o extrato. A Pluggy aceita uma atualização por hora (`CLIENT_IS_UPDATING_BEFORE_ALLOWED_FREQUENCY`); antes disso, o extrato informa o horário da próxima. O extrato avisa quando está há mais de um dia sem atualizar. Não cria nem altera lançamentos.

### 2026-12-21 — Líquido da locação usa o IRRF lançado

**Arquivos** `src/infra/repositories/prisma-lease-credit-reconciliation-repository.ts`.

**Razão** O crédito de 19.034,79 da Rafael Paes de Barros, 55 seguia como "Não lançado": o imóvel não tem a marcação de IRRF e o lançamento "IRRF retido Aluguel", que está no contrato antigo, era ignorado.

**Impacto** Vale para o extrato e para "Identificar crédito". O IRRF lançado na mesma data entra na conta no lugar do percentual, mesmo sem a marcação no imóvel e mesmo ligado a outro contrato do mesmo imóvel (só quando há um único aluguel naquela data). Ao confirmar, um IRRF pendente do grupo também é concluído.

### 2026-12-19 — Extrato: mês atual, vínculos classificados, busca nos campos e "Ignorar"

**Arquivos** `src/components/domain/financial/OpenFinance/` (`OpenFinanceStatementDialog.tsx`, `MovementReview.tsx`), `src/core/entities/open-finance-reconciliation.ts`, `src/core/use-cases/open-finance/reconciliation.ts`, `src/infra/repositories/prisma-open-finance-reconciliation-repository.ts`, `src/server/actions/open-finance.ts`, `src/components/table/TableTransferActions/index.tsx` e migration `20261219000000_open_finance_ignored_movements`.

**Razão** Pedido do cliente (doc. 58, 19/12/2026, itens 1, 2, 3, 5 e 6).

**Impacto**
- O extrato abre no mês atual (do dia 1 ao último dia), e não mais nos últimos 30 dias.
- Em "Possíveis vínculos", cada lançamento mostra Categoria, Subcategoria, Centro e Contato.
- No novo lançamento, Categoria, Subcategoria, Centro e Contato são campos de busca por digitação, como na tela de Lançamentos. Categoria continua obrigatória.
- Botão **Ignorar** (permissão de editar lançamentos) em movimento "Não lançado" que não terá lançamento próprio, ex.: PIS e COFINS pagos num único DARF. O movimento sai da contagem de "sem lançamento", não entra na busca de repasse de locação e não pode ser lançado até **Desfazer**. Fica gravado em `OpenFinanceIgnoredMovement` (empresa + movimento, auditado). **Aplique a migration antes do deploy.**
- O seletor ao lado dos ícones de exportar/importar ganhou explicação ao passar o mouse: ele escolhe o cadastro (Lançamentos, Faturas, Recorrências, Feriados) que os ícones exportam ou importam em JSON; não filtra a tela.

### 2026-12-19 — Extrato reconhece o repasse líquido da locação

**Arquivos** `src/core/use-cases/open-finance/reconciliation.ts`, `src/infra/repositories/prisma-open-finance-reconciliation-repository.ts`, `src/infra/repositories/prisma-lease-credit-reconciliation-repository.ts` e `src/components/domain/financial/OpenFinance/`.

**Razão** O banco credita o líquido da locação (aluguel + IPTU + condomínio − IRRF − comissão), que não é igual a nenhum lançamento. Pedido do cliente com o exemplo da Av. Rafael Paes de Barros: 22.249,89 − 1.112,49 − 2.102,61.

**Impacto** Crédito sem lançamento de mesmo valor é comparado com o líquido de cada locação, calculado pela regra de "Identificar crédito de locação" (mesma data de repasse e tolerância de R$ 0,02). Entram lançamentos pendentes e concluídos ainda sem vínculo, de qualquer imobiliária. A revisão mostra a conta. Confirmar conclui os pendentes do grupo na data do crédito e vincula o movimento ao aluguel, numa só transação. O servidor recalcula o grupo antes de gravar.

### 2026-12-18 — Extrato já identifica cada movimento

**Arquivos** `src/components/domain/financial/OpenFinance/`, `src/core/entities/open-finance-reconciliation.ts` e `src/core/use-cases/open-finance/`.

**Razão** Ao abrir o extrato, a coluna de conciliação ficava vazia: a instituição só era escolhida se o nome fosse idêntico ao do banco ("Banco do Brasil Empresas" × "BB"). A categoria quase nunca era sugerida e o modal de revisão rolava para o lado.

**Impacto** A instituição vem escolhida pela escolha anterior neste navegador, pelo nome ou sigla do banco ou pela quantidade de lançamentos compatíveis. Cada linha mostra "Já lançado", "N lançamentos possíveis" ou "Não lançado", com o botão da ação, e o topo resume os totais. A revisão já marca o lançamento encontrado. A sugestão de categoria trata plural e compara com o nome de subcategorias e o histórico com sufixos variáveis do banco.

### 2026-12-18 — Conciliação de extrato com sugestões da DeepSeek

**Arquivos** `src/server/actions/open-finance.ts`, `src/core/use-cases/open-finance/`, `src/infra/ai/open-finance-advisor.ts`, `src/infra/repositories/prisma-open-finance-reconciliation-repository.ts`, `src/components/domain/financial/OpenFinance/` e migration `20261218000000_open_finance_reconciliation`.

**Razão** Reaproveitar lançamentos da empresa e reduzir a digitação dos movimentos ainda sem registro.

**Impacto** A confirmação vincula um lançamento ou cria um concluído. A chave única por empresa e movimento impede reutilizar a mesma movimentação. Aplique a migration antes do deploy. [Regras e limites](../instituicoes-financeiras/open-finance.md).

### 2026-11-30 — Extrato bancário via Open Finance

**Arquivos** `src/app/dashboard/(financeiro)/lancamentos/page.tsx`, `src/components/domain/financial/OpenFinance/OpenFinanceStatementDialog.tsx` e `src/server/actions/open-finance.ts`.

**Razão** Consultar os movimentos bancários da conta vinculada à empresa.

**Impacto** O botão **Extrato bancário** carrega os movimentos efetivados dos últimos 30 dias e permite consultar outro período. O extrato é de leitura e mantém o vínculo bancário fora das tabelas de lançamentos.

### 2026-11-15 — Resumo Financeiro e crédito a maior (correções 56)

**Arquivos**  `src/components/domain/financial/SummaryPanel/index.tsx`, `src/components/table/InlineEditableTable/index.tsx` e `src/infra/repositories/prisma-financial-transactions-repository.ts`.

**Razão**  O painel exibia apenas pendências em Previsto, subtraía novamente as baixas e usava esse resultado na previsão de fechamento.

**Impacto**  Previsto soma concluídos e pendentes dentro do período, filtros e pesquisa. A previsão de fechamento soma ao saldo das contas a diferença entre receitas e despesas previstas.

Ao colar a descrição de um aluguel em uma receita avulsa, a tabela oferece **Marcar como crédito a maior**. A opção conserva a descrição do contrato e identifica o crédito como avulso.

### 2026-11-13 — Conciliação e crédito a maior (correções 55)

**Arquivos**  `src/app/dashboard/(financeiro)/lancamentos/page.tsx`, `src/components/table/InlineEditableTable/index.tsx`, `src/hooks/useOptimizedTableData.ts` e `src/core/entities/lease-transaction-kind.ts`.

**Razão**  A confirmação recriava a tabela e zerava os filtros. Informar o contrato na descrição de um crédito a maior podia acionar a validação de parcela duplicada.

**Impacto**  A tabela consulta os dados com a seleção atual após a confirmação. Créditos a maior de aluguel podem ser salvos como lançamentos avulsos vinculados à locação.

### 2026-10-21 — Sequência das baixas (correções 51)
- Migration `20261025000000_transaction_statement_order`; extrato bancário usa a ordem de conclusão; listagem ordenada por data usa o mesmo desempate (invertido no decrescente).

### 2026-10-14 — Duplicidade de parcelas
- Recusa de lançamento que repete parcela gerada; vínculo considera a subcategoria Aluguéis quando a descrição é livre.

### 2026-10-30 — Documentação inicial
- **Arquivos:** esta pasta. **Razão:** economizar leitura de código em futuras sessões.
