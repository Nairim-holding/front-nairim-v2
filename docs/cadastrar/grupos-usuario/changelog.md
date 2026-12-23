# Grupos de usuário — Histórico

Atualize aqui a cada alteração no módulo. Mais recente primeiro.

### 2026-12-22 — Bancos por empresa
- **Arquivos** — `src/infra/repositories/prisma-user-groups-repository.ts` e `prisma-user-group-permissions-repository.ts`.
- **Razão** — grupos continuam no banco central mesmo quando a empresa tem banco próprio.
- **Impacto** — nenhum na tela. As transações deste módulo usam `runOnCentralDatabase`.

### 2026-12-21 — Seleção múltipla no filtro (correções 59)
- **Arquivos** — `src/infra/repositories/prisma-user-groups-repository.ts` e `src/components/filters/DynamicFilterModal`.
- **Razão** — consultar várias opções de descrições de grupos na mesma lista.
- **Impacto** — alternativas do mesmo campo são combinadas por OU. Texto digitado sem escolha continua fazendo busca parcial.

### 2026-10-30 — Documentação inicial
- **Arquivos:** esta pasta. **Razão:** economizar leitura de código em futuras sessões.
