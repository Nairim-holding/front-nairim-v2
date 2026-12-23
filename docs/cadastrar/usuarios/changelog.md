# Usuários — Histórico

Atualize aqui a cada alteração no módulo. Mais recente primeiro.

### 2026-12-22 — Bancos por empresa
- **Arquivos** — `src/infra/repositories/prisma-users-repository.ts`.
- **Razão** — usuários continuam no banco central mesmo quando a empresa tem banco próprio.
- **Impacto** — nenhum na tela. As transações deste módulo usam `runOnCentralDatabase`.

### 2026-12-21 — Seleção múltipla no filtro (correções 59)
- **Arquivos** — `src/infra/repositories/prisma-users-repository.ts` e `src/components/filters/DynamicFilterModal`.
- **Razão** — consultar várias opções de nomes, e-mails e gêneros na mesma lista.
- **Impacto** — alternativas do mesmo campo são combinadas por OU. Texto digitado sem escolha continua fazendo busca parcial.

### 2026-09-07 — Revisão de segurança
- Gestão de usuários e grupos passou a exigir administrador e permissão do recurso; solicitar `SUPER_ADMIN` na criação e alterar credenciais de contas privilegiadas ficou restrito a `SUPER_ADMIN`.
- Detalhes em `docs/plataforma/seguranca/`.

### 2026-10-30 — Documentação inicial
- **Arquivos:** esta pasta. **Razão:** economizar leitura de código em futuras sessões.
