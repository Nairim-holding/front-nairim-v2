# ROI por imóvel — Histórico

Atualize aqui a cada alteração no módulo. Mais recente primeiro.

### 2026-12-21 — Seleção de período (correções 59)
- **Arquivos** — `src/app/dashboard/(financeiro)/roi/content.tsx` e `src/components/ui/CalendarPicker`.
- **Razão** — facilitar a escolha de períodos comuns e personalizados.
- **Impacto** — o calendário oferece oito atalhos e duas datas digitáveis. O período só muda ao aplicar.

### 2026-10-17 — Cenário de valorização
- Valor de compra editável por imóvel na simulação, sem gravar.

### 2026-10-14 — Configurações do ROI (correções 48)
- Modal acima do menu e adaptado ao celular; "Não considerar" e "Todas as subcategorias"; erro de carga com Tentar novamente.

### 2026-10-13 — ROI reimplementado
- Reimplementação pela planilha do cliente (migration `20261013010000_property_roi`).

### 2026-10-30 — Documentação inicial
- **Arquivos:** esta pasta. **Razão:** economizar leitura de código em futuras sessões.
