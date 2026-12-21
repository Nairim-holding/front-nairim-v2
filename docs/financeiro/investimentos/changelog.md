# Meus investimentos — Histórico

### 2026-12-21 — Filtros e períodos (correções 59)
- **Arquivos** — `src/app/dashboard/(financeiro)/investimentos/content.tsx`, `src/infra/repositories/prisma-investments-repository.ts` e `src/components/ui/CalendarPicker`.
- **Razão** — combinar opções no mesmo campo e escolher datas rapidamente.
- **Impacto** — Sim e Não juntos incluem liquidados e não liquidados. Os atalhos e a digitação de datas mantêm a grade mensal.

### 2026-11-04 — Base inicial com meses legados zerados (#54)

**Arquivos:** `src/core/use-cases/investment/dashboard-math.ts`, `src/components/investimentos/InvestmentsTable.tsx` e testes de cálculo/repositório.

**Razão:** zeros anteriores à aplicação iniciavam o histórico antecipadamente e sobrescreviam o capital inicial, fazendo o primeiro saldo positivo aparecer integralmente como rendimento. O zero também era apresentado como célula vazia.

**Impacto:** zeros anteriores não iniciam o histórico; movimentos e saldos não zero anteriores continuam considerados. Zero informado durante o histórico permanece válido e visível como `0,00`. Sem alterações de banco ou migrações.

### 2026-11-03 — Consistência das recargas (correções 54)
- **Arquivos:** `src/app/dashboard/(financeiro)/investimentos/content.tsx`, `scripts/test-investments-ui.mjs`.
- **Razão:** uma consulta antiga podia chegar depois da mais recente e substituir seus indicadores.
- **Impacto:** somente a última consulta atualiza dados, erro e carregamento; requisições invalidadas na troca de filtros ou desmontagem são ignoradas. Regressão de respostas fora de ordem e exemplos numéricos do documento.

### 2026-10-31 — Verificação do item 4 das correções 53
- **Arquivos:** `src/infra/repositories/prisma-investments-repository.test.ts`; documentação do módulo.
- **Razão:** confirmar os exemplos do documento e a continuidade dos cálculos nos meses subsequentes.
- **Impacto:** teste adicional seleciona apenas fevereiro e usa janeiro como saldo anterior, sem repetir o capital inicial em Aplicado. A regra existente e o teste de interface reproduzem R$ 18.998,32 e 94,99% em janeiro.

Atualize aqui a cada alteração no módulo. Mais recente primeiro.

### 2026-10-21 — Capital inicial (correções 51)
- Capital inicial separado dos aportes líquidos; Aplicado/Total aplicado não repetem o saldo inicial; base do rendimento preservada fora do período exibido.

### 2026-10-09 — Saldos e aportes iniciais
- Saldo informado com edição e exclusão explícita; aporte inicial sincronizado com o Valor Investido.

### 2026-08-27 — Módulo criado
- Migration `20260827000000_add_investments`; rodada de 01/09/26 com filtro de 1 ano, modal de Resgate e multi-mês.

### 2026-10-30 — Documentação inicial
- **Arquivos:** esta pasta. **Razão:** economizar leitura de código em futuras sessões.
