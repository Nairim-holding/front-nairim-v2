# Reparos — Histórico

Atualize aqui a cada alteração no módulo. Mais recente primeiro.

### 2026-12-21 — Filtros de imóvel e situação (correções 59)
- **Arquivos** — `src/app/dashboard/reparos/content.tsx`, `src/shared/validators/repair.ts` e `src/infra/repositories/prisma-repairs-repository.ts`.
- **Razão** — acompanhar vários imóveis ou situações de uma vez.
- **Impacto** — listas e valores individuais são aceitos. O calendário preenche as duas datas do evento. Os campos separados ainda permitem filtrar só pelo início ou fim.

### 2026-10-06 — Itens e profissionais
- Migration `20261006000000_repair_items_and_professionals` (múltiplos problemas, profissionais e itens); mantém campos antigos e preenche vínculos dos reparos existentes.

### 2026-10-04 — Vínculo com Contatos
- Migration `20261004010000_repair_supplier_relation`; nomes históricos só são vinculados quando há um único contato ativo com o mesmo nome.

### 2026-10-02 — Módulo criado (correções 44)
- Migration `20261004000000_property_repairs` (Repair, RepairMedia, índices, restrições e triggers de auditoria).

### 2026-10-30 — Documentação inicial
- **Arquivos:** esta pasta. **Razão:** economizar leitura de código em futuras sessões.
