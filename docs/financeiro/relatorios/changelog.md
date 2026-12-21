# Relatórios financeiros — Histórico

### 2026-12-21 — Seleção de período (correções 59)
- **Arquivos** — `src/app/dashboard/(financeiro)/relatorios/_components/ReportsTopBar.tsx` e `src/components/ui/CalendarPicker`.
- **Razão** — facilitar a escolha de períodos comuns e personalizados.
- **Impacto** — o calendário oferece oito atalhos e duas datas digitáveis. O período só muda ao aplicar.

### 2026-11-03 — Percentuais de receita no Demonstrativo
- **Arquivos:** `src/app/dashboard/(financeiro)/relatorios/_components/DemonstrativoView.tsx`.
- **Razão:** atender ao item 1 do documento 54.
- **Impacto:** linhas de receita e grupos mostram o percentual sobre a Receita Bruta, inclusive 100,00% na própria Receita Bruta; base zero mostra travessão.

### 2026-10-31 — Alinhamento do Demonstrativo (correções 53)
- **Arquivos:** `src/app/dashboard/(financeiro)/relatorios/_components/DemonstrativoView.tsx`.
- **Razão:** as linhas sintéticas tinham uma coluna física excedente em relação aos lançamentos expandidos.
- **Impacto:** cabeçalho, grupos e detalhes usam 13 colunas; preservadas as 12 colunas de dados e o percentual de comprometimento. Carregamento assíncrono compatível com a regra de efeitos do ESLint.

Atualize aqui a cada alteração no módulo. Mais recente primeiro.

### 2026-10-21 — Extrato bancário
- Formato bancário e ordem pela sequência de conclusão.

### 2026-10-02 — Correções 44
- Impressão/PDF com UTF-8 e numeração de páginas; cores no extrato, receitas/despesas e demonstrativo; totais únicos.

### 2026-10-30 — Documentação inicial
- **Arquivos:** esta pasta. **Razão:** economizar leitura de código em futuras sessões.
