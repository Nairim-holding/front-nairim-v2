# Resumo — Histórico

Atualize aqui a cada alteração no Resumo. Mais recente primeiro.

### 2026-12-22 — Resumo com bancos por empresa
- **Arquivos** `src/server/queries/dashboard-usage.ts` e `src/infra/repositories/consolidated-financial-aggregates.ts`.
- **Razão** O consolidado pode reunir empresas de bancos diferentes, e o consumo precisa ser medido onde os dados estão.
- **Impacto** Os valores são os mesmos. O consumo de banco soma a parte da empresa e a que fica no banco central.

### 2026-12-04 — Altura do gráfico por centro (correções 57)
- **Arquivos** `CenterIncomeExpenseChart/index.tsx` e `scripts/test-center-income-expense-ui.mjs`.
- **Razão** O gráfico mostrava até 12 centros mesmo quando havia espaço para mais.
- **Impacto** O gráfico ajusta quantos centros exibe à altura disponível no bloco e na tela cheia. A barra vertical aparece quando há mais centros do que cabem na área do gráfico.

### 2026-11-03 — Percentuais das receitas (correções 54)
- **Arquivos:** `DemonstrativoView.tsx`, `scripts/test-correcoes53-ui.mjs`, `correcoes54.md`.
- **Razão:** receitas e seus grupos expandidos ainda não exibiam o percentual em relação à Receita Bruta.
- **Impacto:** Receita Bruta 100,00%; demais receitas calculadas sobre a mesma base, com travessão quando a base é zero. Mesma regra no Resumo e nos relatórios financeiros.

### 2026-10-31 — Complemento e verificação das correções 53
- **Arquivos:** `DemonstrativoView.tsx`, `TaxesWidget.tsx`, `scripts/test-correcoes53-ui.mjs` e documentação do módulo.
- **Razão:** conferir o commit `881fd81` contra o documento 53 e corrigir o desalinhamento entre as linhas sintéticas e os detalhes.
- **Impacto:** tabela com 13 colunas físicas; carregamento do card ao trocar filtros; regressão de arraste persistido, tela cheia, percentuais e detalhes. Catálogo do widget de impostos atualizado para sua fonte DFC.

### 2026-10-30 — Correções de 28/10 (Demonstrativo e Impostos)
- **Demonstrativo (widget-21):** agora é arrastável como os demais (usa `ChartCard`: a barra do título é a alça) e tem botão **Expandir** em tela cheia.
- Ao abrir um grupo (+), os lançamentos aparecem nas mesmas 12 colunas dos demais blocos (Competência, Data efetiva, Descrição, Valor, Tipo, Categoria, Subcategoria, Conta, Cartão, Contato, Centro, Status), em células da mesma tabela (a exportação Excel/PDF continua lendo o DOM).
- Nova coluna **%** após o valor: despesa ÷ Receita Bruta × 100; na linha Resultado, total de despesas ÷ Receita Bruta (acima de 100% = gastou mais do que faturou).
- **Card Total de Impostos e Taxas (widget-13):** deixou de ser a estimativa IPTU+condomínio por imóvel; é a linha **Impostos** do Demonstrativo (categorias classificadas como Impostos no DFC), no período, regime e filtros do Resumo. Clicar abre os lançamentos agrupados por subcategoria (`TaxesWidget.tsx`).

### 2026-10-26 — Cards do Financeiro e Demonstrativo
- **Arquivos:** `components/dashboard/FinancialDashboardGrid/*`, `prisma-dashboard-repository.ts`.
- **Razão:** corrigir o total de aluguéis do resumo e acrescentar o Demonstrativo Financeiro (`widget-21`) ao painel.
- **Impacto:** `widget-21` aparece automaticamente para quem já tinha preferências salvas.

### 2026-10-21 — Correções 51: resumo financeiro
- Carteira considera imóveis cadastrados até o fim do período, inclusive os anteriores ao mês selecionado.
- Aluguéis incluem imóveis ocupados e disponíveis, excluindo vendidos; taxas deixam de ignorar imóveis antigos.
- Aquisição, índice de vacância e meses de vacância foram retirados da aba Financeiro.

### 2026-10-21 — Tooltips (correções 51)
- Gráfico mensal: tooltip mostra **Saldo = Receita − Despesa** no rodapé, com o fundo do cabeçalho; o saldo também aparece nos dados detalhados.
- Centros no tema escuro: tooltip acompanha as cores do tema; controle vertical de navegação mais estreito, sem a faixa roxa.

### 2026-10-09 — Gráfico por centro
- Apenas receitas e despesas; nomes largos quebram linha; separadores entre imóveis; detalhamento por clique preservado; no celular a rolagem fica dentro do gráfico.

### 2026-10-14 — Correções 48
- Receitas e Despesas por Centro: linha **Saldo** no tooltip com o mesmo fundo do título; saldo também na tabela de dados.

### 2026-10-02 — Correções 44
- Gráfico Receitas e Despesas por Centro (verde receitas, vermelho despesas), por data efetiva, período e filtros da aba; exclui transferências; centros homônimos permanecem distintos; lançamentos sem centro em "Sem centro"; disponível em Personalizar Gráficos.

### 2026-09-03 — Correções 39
- Contratos vencidos deixam de manter imóveis ocupados quando não há outra locação não cancelada vigente; recálculo também nos indicadores do Resumo.

### 2026-10-06 — Relatórios consolidados
- Seletor **Empresas** para `SUPER_ADMIN`, consolidação por nome/tipo e agregações no banco (migration `20261006010000_reporting_indexes`).

### 2026-10-30 — Documentação inicial
- **Arquivos:** esta pasta. **Razão:** economizar leitura de código em futuras sessões.
