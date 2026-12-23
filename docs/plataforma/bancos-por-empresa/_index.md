# Bancos por empresa

Cada empresa guarda os dados de negócio em um banco PostgreSQL só dela, no mesmo servidor. Login, usuários, permissões e marca ficam no **banco central**, comum a todas.

| Aspecto | Detalhe |
|---|---|
| Quando acontece | Empresa nova já nasce com o banco dela. As antigas mudam pelo terminal ou em Cadastrar > Empresa > Visualizar |
| Registro | Tabela `CompanyDatabase`, no banco central. Sem linha ativa, os dados estão no banco central |
| Escolha do banco | `src/infra/company-databases/routed-prisma.ts`: é o `prisma` que todo o sistema importa |
| Criar, mover e atualizar | `src/infra/company-databases/engine/`, usado pelo sistema e por `scripts/company-databases.mjs` |
| Estrutura | `prisma/company-database.sql` mais as migrations seguintes, aplicadas sozinhas |
| Variáveis | `COMPANY_DATABASES_ENABLED`, `COMPANY_DATABASE_POOL_MAX` ([ENV.md](../../../ENV.md)) |

## Arquivos desta pasta
[domain.md](domain.md) (como funciona) · [operacao.md](operacao.md) (mover empresas, deploy, backup) · [changelog.md](changelog.md)

## Para mexer no sistema, saiba que
1. Tela, action, query e repositório continuam iguais: `prisma.<model>` já vai para o banco certo.
2. Rotina sem login (cron, webhook, script) abre a empresa com `runWithTenant`. Sem isso ela lê só o banco central, e o log mostra `sem empresa no contexto`.
3. `$transaction` ou SQL direto sobre usuários, grupos, permissões, horários, marca ou WhatsApp vai dentro de `runOnCentralDatabase` (`src/infra/database/central-context.ts`).
4. Tabela nova de negócio leva, na migration, o trigger de auditoria **e** a trava `nairim_company_database_guard`.
5. Migration que altera **dados** começa com `SET LOCAL nairim.company_database_maintenance = 'on';`. Sem isso ela falha no banco central quando alguma empresa já mudou.
6. SQL direto em relatório consolidado passa por `forEachReportingDatabase` (`src/infra/company-databases/registry.ts`).
7. O backup do PostgreSQL precisa incluir **todos** os bancos ([operação](operacao.md#backup)).

Os itens 4 e 5 são conferidos por `src/infra/company-databases/__tests__/structure.test.ts`.
