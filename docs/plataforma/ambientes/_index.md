# Ambientes, deploy e validação

Como o sistema é publicado e validado. Variáveis de ambiente estão em `ENV.md` (raiz).

## Ambientes
| Ambiente | Container (compose) | Banco |
|---|---|---|
| Produção | `front-nairim-app` (serviço `front-nairim`) | `nairim-postgres` |
| Teste | `front-nairim-app-test` (perfil `test`) | `nairim-postgres-test-2` (`nairim_test2_db`) |
| Homologação | `front-nairim-app-homolog` (perfil `homolog`) | `nairim-postgres-homolog` |

Cada ambiente usa **sua própria imagem Docker**, porque as variáveis `NEXT_PUBLIC_*` são resolvidas no build. Serviços de apoio: `nairim-minio` (arquivos), MongoDB de logs por ambiente e o worker de logs (`worker/logs`, ver `docs/auditoria/logs/operacao.md`).

## Deploy (`.github/workflows/deploy.yml`)
1. Push em `main` dispara a validação reutilizável (`validation.yml`).
2. Se passar, constrói uma imagem por ambiente (produção, teste, homologação) e publica no registry.
3. Conecta na VPS por SSH, faz `docker compose pull` e `up -d --force-recreate` de cada ambiente.
4. Roda `node scripts/company-databases.mjs migrate` em cada container: prepara o banco central para bancos por empresa e atualiza a estrutura dos bancos das empresas ([detalhes](../bancos-por-empresa/operacao.md#deploy)). Depois atualiza os serviços de logs em uso.
5. **Não roda as demais migrations do banco central.** Aplique `prisma migrate deploy` antes de publicar uma versão que dependa delas. A imagem final não contém a CLI do Prisma; use o checkout/contêiner de migração.

## Validação (`.github/workflows/validation.yml`, também em PRs para `main`/`iholding`)
`npm ci` → `prisma generate` → `generate:table-models` → `build:seed-test2 --check` → `tsc --noEmit` → `npm test` → teste da migration do extrato → `npm run build` → teste do seed → `npm audit` (artefato `security-audit`).

Valores de `DATABASE_URL` e `JWT_SECRET` no CI são placeholders (sem acesso a banco real). O workflow sobe um PostgreSQL descartável para os testes de banco por empresa (`COMPANY_DATABASE_TEST_URL`).

## Comandos úteis
```bash
npx tsc --noEmit
npm test
npm run test:security
npm run build
npm run db:push-check     # somente leitura: o que o db push faria no banco do .env
```
Testes de interface (Playwright): `npm run test:investments-ui`, `test:centers-ui`, `test:roi-ui`, `test:roi-detail-ui`, `test:repair-ui`, `test:table-transfer-ui`, `test:reporting-ui`, `test:correcoes51-ui`. Usam os componentes reais com sessão e ações simuladas e não tocam em banco.

## Seed do Teste 2
Passo a passo em [seed-teste2.md](seed-teste2.md) (script `scripts/seed-test2.mjs`, só aceita o banco `nairim_test2_db`).

## Migrations
- Pasta `prisma/migrations/<timestamp>_nome/migration.sql`; fluxo oficial `prisma migrate deploy`. Não usar `db push`, `migrate dev`, `migrate reset` ou `migrate resolve`.
- Antes de qualquer mudança em banco real: backup e `npm run db:push-check`.
- Migration nova de tabela de negócio inclui trigger de auditoria (padrão em `20261013010000_property_roi`) e a trava de banco por empresa (padrão em `20261223000000_company_databases`).
- Migration que altera dados começa com `SET LOCAL nairim.company_database_maintenance = 'on';`.
- O backup precisa incluir o banco central e o de cada empresa: [comando](../bancos-por-empresa/operacao.md#backup).

## Histórico
### 2026-12-22 — Bancos por empresa
O deploy passou a preparar o banco central e a atualizar os bancos das empresas. A validação ganhou um PostgreSQL descartável.

### 2026-12-18 — Credenciais de IA
O [ENV.md](../../../ENV.md) documenta `AI_KEYS_ENCRYPTION_KEY` para armazenar chaves adicionais da DeepSeek em Configurações.

### 2026-11-15 — Regressões de interface locais
Os cenários de interface com Playwright passaram a ser executados localmente. O workflow reutilizável continua executando a checagem de tipos, os testes Node e o build.

### 2026-11-04 — Integração completa da main na iholding
Merge da main, incluindo correções 53/54 e documentação por módulo. Conflitos de dashboards resolvidos com a versão atual da main; mantidos identidade, site público, infraestrutura e workflow exclusivos da iholding. O script obsoleto `test-sticky-planning.mjs` acompanha a remoção feita na main.

### Integração e implantação da iholding
O deploy próprio (`.github/workflows/deploy-iholding.yml`) aplica migrações pendentes por `iholding-migrate` antes de substituir a aplicação. A instalação vazia cria a sequência, função e trigger do extrato antes do baseline. Não utiliza o preflight dos três ambientes Nairim. A validação reutilizável mantém `node --test deploy/iholding/*.test.mjs`, incluindo o isolamento das variáveis do runner nos testes de Compose. Estas notas foram preservadas do antigo `docs/correcoes-51-2026-10-21.md`.

### 2026-10-21 — Workflow de validação (correções 51)
Workflow reutilizável executa tipos, testes, build e regressões de interface antes de publicar as imagens da `main`; PRs para `main`/`iholding` e pushes em `iholding` também são validados.

### 2026-10-30 — Documentação inicial
