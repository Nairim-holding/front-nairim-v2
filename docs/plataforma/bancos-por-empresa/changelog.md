# Bancos por empresa — Histórico

### 2026-12-22 — Um banco para cada empresa
- **Arquivos** — `src/infra/company-databases/`, `src/infra/database/{prisma,central-context}.ts`, `scripts/company-databases.mjs`, `prisma/company-database.sql`, migration `20261223000000_company_databases`, `worker/logs/`, `deploy.yml`, tela de Empresas.
- **Razão** — pedido do cliente: a empresa nova deve ganhar um banco próprio, sem passo manual, e as existentes devem poder mudar sem quebrar nada.
- **Impacto** — empresa nova nasce com banco próprio. As antigas continuam no banco central até serem movidas ([operação](operacao.md)). Telas, permissões e login não mudam. O backup do PostgreSQL passa a precisar de todos os bancos.
