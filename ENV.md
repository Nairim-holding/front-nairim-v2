# ENV.md — Variáveis de ambiente

Referência das variáveis usadas pelo `front-nairim-v2`. O modelo sem segredos é o `.env.example`; o `.env` real **não é versionado** (está no `.gitignore`). Conferido contra o código em 30/10/2026: se mudar uma variável, atualize este arquivo, `.env.example` e `src/infra/config/env.ts`.

> **Segurança:** nunca comite valores reais. Use senhas aleatórias e distintas por ambiente (produção, homologação, teste). `JWT_SECRET`, `DATABASE_URL`, credenciais do MinIO e do MongoDB devem vir de um gestor de segredos ou do `.env` do servidor. Nunca importe `src/infra/config/env.ts` em Client Components.

## Obrigatórias (a aplicação não sobe sem elas)

`src/infra/config/env.ts` lança erro no boot se faltarem.

| Variável | Uso |
|---|---|
| `DATABASE_URL` | Conexão PostgreSQL do Prisma (`prisma.config.ts` e `@prisma/adapter-pg`). Aponta para o banco central; os [bancos das empresas](docs/plataforma/bancos-por-empresa/_index.md) usam o mesmo servidor, usuário e senha. O usuário precisa poder criar bancos. |
| `JWT_SECRET` | Assinatura e verificação dos tokens de sessão. |

## Servidor (nunca expor no cliente)

| Variável | Padrão | Uso | Onde é lida |
|---|---|---|---|
| `JWT_EXPIRES_IN` | `8h` | Expiração absoluta do token de sessão (a inatividade é tratada no front). | `infra/config/env.ts`, `jwt-service.ts`, `server/actions/auth.ts` |
| `NODE_ENV` | `development` | Modo da aplicação. | `env.ts`, Dockerfile |
| `COMPANY_DATABASES_ENABLED` | `true` | Empresa nova ganha banco próprio. `false` cria no banco central; as que já têm banco próprio continuam nele. | `infra/company-databases/company-databases.ts` |
| `COMPANY_DATABASE_POOL_MAX` | `5` | Conexões simultâneas por banco de empresa, em cada processo. | `infra/database/prisma.ts` |
| `MINIO_ENDPOINT` | — | Endpoint S3 do MinIO (uploads de documentos, imagens, backups). | `infra/storage/minio-storage.ts` |
| `MINIO_PUBLIC_URL` | — | Prefixo das URLs de arquivos salvas no banco. Não mude depois de usado. O armazenamento é privado: o navegador abre por `/api/files` ([arquivos](docs/plataforma/arquivos/_index.md)). | `infra/storage/file-url.ts` |
| `MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY` | — | Credenciais do MinIO. | idem |
| `MINIO_BUCKET` | `imagens` | Bucket de destino. | idem |
| `MINIO_REGION` | `us-east-1` | Região S3 (exigida pelo SDK). | idem |
| `GEOAPIFY_API_KEY` | — | Geocodificação de endereço do imóvel; sem ela a sugestão de localização não funciona. | `infra/geocoding/property-suggestion.ts` |
| `CRON_SECRET` | — | Protege `/api/cron/*`; o agendador envia `Authorization: Bearer $CRON_SECRET`. Sem a variável a rota recusa a chamada. | `app/api/cron/adjustment-indexes/route.ts` |
| `MONGODB_LOGS_URI` | — | Conexão do MongoDB de logs de auditoria. | `infra/database/mongodb.ts`, worker, scripts de logs |
| `MONGODB_LOGS_DATABASE` | — | Database dos logs (`audit_logs`). Deve ser exclusivo por ambiente. | idem |

## Assistente de IA (opcional)

O botão do assistente exige `AI_CHAT_ENABLED=true`, `AI_DATABASE_URL`, `AI_CACHE_KEY_SECRET` e uma chave da DeepSeek no ambiente ou cadastrada na empresa. Todas são lidas só no servidor. Nunca use o prefixo `NEXT_PUBLIC_` nem passe segredos como build-arg do Docker.

| Variável | Padrão | Para quê |
| --- | --- | --- |
| `AI_CHAT_ENABLED` | `false` | Liga o recurso no ambiente. Cada empresa ainda precisa aceitar os termos. |
| `DEEPSEEK_API_KEY` | — | Chave padrão da API. Pode ser reutilizada pelos modelos cadastrados em Configurações. |
| `AI_KEYS_ENCRYPTION_KEY` | — | Chave mestra exclusiva por ambiente para as credenciais cadastradas na tela. Gere 32 bytes aleatórios em hexadecimal com `openssl rand -hex 32`. Guarde fora do banco e mantenha o mesmo valor nas réplicas e reinícios. A perda ou troca sem recifrar os dados exige recadastrar as chaves. |
| `AI_DATABASE_URL` | — | Conexão com o usuário somente leitura criado por `scripts/ai-readonly-role.sql`. |
| `AI_CACHE_KEY_SECRET` | — | Segredo do HMAC enviado ao provedor para isolar o cache por empresa. |
| `DEEPSEEK_MODEL` | `deepseek-flash` | Modelo. Os nomes mudam: confira o changelog do provedor. |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com` | Endereço da API. |

### Agente do WhatsApp (opcional)

Exige o assistente de IA ligado e `WHATSAPP_AGENT_ENABLED=true` com as três variáveis abaixo; faltando alguma, o ícone não aparece. Só no servidor. Ver [ativação](docs/plataforma/assistente-ia/whatsapp.md#ativação).

| Variável | Uso |
|---|---|
| `WHATSAPP_AGENT_ENABLED` | Liga o recurso no ambiente (padrão `false`). |
| `EVOLUTION_API_URL` | Endereço da Evolution API visto pelo servidor do Nairim. Na VPS, `http://nairim-evolution-api:8080`. |
| `EVOLUTION_API_KEY` | Chave global da Evolution. O segredo do webhook de cada número é derivado dela: trocar a chave exige que cada pessoa conecte o WhatsApp de novo. |
| `WHATSAPP_WEBHOOK_BASE_URL` | Endereço do Nairim visto pela Evolution. Na VPS, `http://front-nairim-app:3000`. |
| `EVOLUTION_DB_PASSWORD`, `EVOLUTION_PUBLIC_URL` | Lidas só por `docker-compose.evolution.yml`. |
| `BASE_URL` | Endereço público (`https://…`) usado no link da fonte das respostas. Sem `https`, a resposta sai sem link. |

Passo a passo de ativação, rotação da chave e custos: [`docs/plataforma/assistente-ia/operacao.md`](docs/plataforma/assistente-ia/operacao.md).

## Open Finance (opcional)

| Variável | Uso |
|---|---|
| `PLUGGY_CLIENT_ID` | Client ID da aplicação de Dados no Dashboard da Pluggy. |
| `PLUGGY_CLIENT_SECRET` | Client Secret da aplicação. Configure somente no servidor. |
| `PLUGGY_OAUTH_REDIRECT_URL` | URL HTTPS pública de retorno. Exemplo `https://app.exemplo.com.br/dashboard/instituicoes-financeiras?openFinance=1`. |

Veja a [configuração e o fluxo da conta](docs/financeiro/instituicoes-financeiras/open-finance.md).

## Cliente (`NEXT_PUBLIC_*`, embutidas no build)

São resolvidas **no build** da imagem (ARG no `Dockerfile`, `deploy.yml`); alterar exige novo build.

| Variável | Uso |
|---|---|
| `NEXT_PUBLIC_URL_API` | URL da API legada (Express). Ainda usada em `app/api/lead/route.ts` e no `FetchInterceptor`; a maior parte do app já usa Server Actions. |
| `NEXT_PUBLIC_COMPANY_SLUG` | Slug padrão da empresa. |
| `NEXT_PUBLIC_COMPANY_NAME` | Nome de exibição de reserva (`layout.tsx`, `BrandingContext`, `fetchBranding`). |
| `NEXT_PUBLIC_CARTO_API_KEY` | Chave dos tiles CARTO. Sem ela o mapa mostra marca d'água e cai no OpenStreetMap. É pública por natureza; restrinja por domínio no painel do CARTO. |

## Infraestrutura de logs e Docker (não lidas pelo Next)

Usadas por `docker-compose.yml`, `docker-compose.logs.yml` e `worker/logs`. Ver `docs/auditoria/logs/operacao.md`.

| Variável | Uso |
|---|---|
| `POSTGRES_PASSWORD_PROD`, `POSTGRES_PASSWORD_TEST2`, `POSTGRES_PASSWORD_HOMOLOG` | Senha de criação do PostgreSQL de cada ambiente (só vale ao criar o volume; padrão `nairim`, **apenas para desenvolvimento**). A senha em uso é a das `DATABASE_URL`: ao trocá-la, rode `ALTER USER nairim PASSWORD ...` no banco e recrie os serviços que o usam. As portas do Postgres (5432, 5434, 5436) são publicadas só em `127.0.0.1`. |
| `MONGODB_LOGS_USER`, `MONGODB_LOGS_PASSWORD`, `MONGODB_LOGS_PORT` | Credenciais e porta do MongoDB de **produção** (`mongodb-logs-prod`). |
| `LOGS_WORKER_DATABASE_URL` | PostgreSQL de onde o worker lê a fila `AuditLogOutbox` (mesmo banco do `DATABASE_URL`; no Docker local use `host.docker.internal`). |
| `MONGODB_LOGS_STAGING_USER`, `MONGODB_LOGS_STAGING_PASSWORD`, `MONGODB_LOGS_STAGING_PORT` | MongoDB de teste/homologação. A senha **deve ser diferente** da de produção. |
| `MONGODB_LOGS_TEST_DATABASE`, `MONGODB_LOGS_HOMOLOG_DATABASE` | Databases de logs de teste e homologação. |
| `LOGS_WORKER_TEST_DATABASE_URL`, `LOGS_WORKER_HOMOLOG_DATABASE_URL` | PostgreSQL de cada ambiente (um worker por banco). |
| `FRONT_NAIRIM_IMAGE`, `FRONT_NAIRIM_TEST_IMAGE`, `FRONT_NAIRIM_HOMOLOG_IMAGE` | Imagens Docker de cada ambiente. |
| `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD` | Administrador do serviço MinIO do compose (distintas das chaves de acesso da aplicação). |

## Scripts e testes de interface (opcionais)

Lidas só por `scripts/*.mjs`: `SEED_COMPANY_SLUG`, `SEED_ADMIN_PASSWORD`, `SEED_YEAR` (seeds), `NAIRIM_STATEMENT_ORDER_SQL`, `NAIRIM_VALIDATION_BACKUP`, `CENTER_IMPORT_REFERENCE`, `COMPANY_DATABASE_TEST_URL` (PostgreSQL descartável dos testes de banco por empresa) e variáveis `*_SCREENSHOT` (caminho de captura dos testes `test:*-ui`). Os scripts de manutenção de banco (`audit:lease-cancellations`, `logs:*`) usam `node --env-file=.env`.

## Declaradas mas sem efeito hoje

Confirmado por busca no código; não removi nada, são candidatas a limpeza.

| Variável | Situação |
|---|---|
| `DEFAULT_DB_QUOTA_MB` | Definida em `env.ts`, sem uso: a cota agora vem só de `Company.db_quota_mb` (nulo = sem limite, ver `server/queries/dashboard-usage.ts`). |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX_REQUESTS` | Definidas em `env.ts`, sem uso: `infra/security/login-rate-limiter.ts` usa constantes próprias (5 tentativas). |
| `BLOB_READ_WRITE_TOKEN`, `MEDIA_CALLBACK_TOKEN` | Presentes no `.env` local, sem referência no código (restos do backend/Vercel Blob). |
| `EVOLUTION_INSTANCE` | Sobra da integração antiga (um número para todo o sistema). Hoje cada pessoa conectada tem a própria instância, com nome gerado. |

## Build e CI

- O `Dockerfile` recebe `DATABASE_URL` e `JWT_SECRET` apenas como **placeholders** no estágio de build (o Next importa o Prisma ao coletar rotas); os segredos reais entram em runtime pelo `.env`. O argumento `ENV_FILE` permite copiar outro arquivo (ex.: `.env.test`) para o build.
- `.github/workflows/validation.yml` usa valores falsos (`postgresql://build:build@127.0.0.1:5432/build`, `ci-placeholder-without-production-access`); não são segredos.
- `deploy.yml` repassa as `NEXT_PUBLIC_*` como build args. Push em `main` publica produção **sem** rodar as migrations do banco central; só os bancos por empresa são preparados e atualizados.

## Notas por runtime

- Todo Route Handler que ler `env`, usar Prisma multi-tenant ou `AsyncLocalStorage` deve declarar `export const runtime = 'nodejs'` (não roda no Edge). Hoje isso vale para `api/cron/adjustment-indexes` e `api/logs/export`.
- Variáveis `NEXT_PUBLIC_*` são lidas no cliente; todas as demais ficam restritas ao servidor.
