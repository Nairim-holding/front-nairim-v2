# Vitrine pública de imóveis — Histórico

Atualize aqui a cada alteração no módulo. Mais recente primeiro.

### 2026-12-23 — Sem imóveis fictícios
- **Arquivos:** `PropertyList`. **Razão:** se a busca falhasse, o visitante via imóveis inventados com preço. Agora aparece um aviso com "Tentar novamente".

### 2026-12-23 — Alugar exige valor de aluguel
- **Arquivos:** `infra/repositories/prisma-public-repository.ts`, `shared/validators/public.ts`, `PropertyList`. **Razão:** imóvel sem valor aparecia como R$ 0/mês. O servidor filtra situação, valor e tipo antes de paginar: filtrar na tela escondia disponíveis fora da primeira página.

### 2026-12-23 — Só imóveis disponíveis da empresa do site
- **Arquivos:** `server/queries/public.ts`, `public-site.ts`, `file-access.ts`, `infra/repositories/prisma-public-repository.ts`. **Razão:** o visitante escolhia a empresa e recebia imóveis ocupados com observações internas.

### 2026-10-30 — Documentação inicial
- **Arquivos:** esta pasta. **Razão:** economizar leitura de código em futuras sessões.
