FROM node:20-alpine AS base

# 1. Instala as dependências
FROM base AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci

# 2. Constrói o projeto (Build)
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Declara argumentos de build para variáveis públicas
ARG NEXT_PUBLIC_URL_API
ARG NEXT_PUBLIC_COMPANY_SLUG
ARG NEXT_PUBLIC_COMPANY_NAME
ARG NEXT_PUBLIC_CARTO_API_KEY

# O Next coleta rotas no build e importa o Prisma. Estes valores são placeholders
# usados apenas no estágio builder; os segredos reais entram em runtime pelo .env.
ARG DATABASE_URL
ARG JWT_SECRET

# Expõe como variáveis de ambiente para o Next.js no momento do build
ENV NEXT_PUBLIC_URL_API=${NEXT_PUBLIC_URL_API}
ENV NEXT_PUBLIC_COMPANY_SLUG=${NEXT_PUBLIC_COMPANY_SLUG}
ENV NEXT_PUBLIC_COMPANY_NAME=${NEXT_PUBLIC_COMPANY_NAME}
ENV NEXT_PUBLIC_CARTO_API_KEY=${NEXT_PUBLIC_CARTO_API_KEY}

# Permite usar um arquivo .env específico para o build (ex: .env.test).
# Os valores não informados ao Dockerfile são carregados do arquivo escolhido.
ARG ENV_FILE
RUN if [ -n "$ENV_FILE" ] && [ -f "$ENV_FILE" ] && [ "$ENV_FILE" != ".env" ] && [ "$ENV_FILE" != "./.env" ]; then cp "$ENV_FILE" .env; fi

# O runner do Actions passa placeholders para compilar sem acesso ao banco.
# Em builds locais, deixa o Next.js carregar os valores do .env.
RUN if [ -z "${DATABASE_URL:-}" ]; then unset DATABASE_URL; fi && \
    if [ -z "${JWT_SECRET:-}" ]; then unset JWT_SECRET; fi && \
    npm run build

# 3. Imagem de Produção (Roda o app)
FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production

# Cria usuário sem privilégios root por segurança
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# Copia os arquivos gerados no build
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/scripts/audit-lease-cancellations.mjs ./scripts/audit-lease-cancellations.mjs
# Bancos por empresa pelo terminal. A estrutura (prisma/) já vem no standalone, por outputFileTracingIncludes.
COPY --from=builder --chown=nextjs:nodejs /app/scripts/company-databases.mjs ./scripts/company-databases.mjs
COPY --from=builder --chown=nextjs:nodejs /app/src/infra/company-databases/engine ./src/infra/company-databases/engine

USER nextjs

EXPOSE 3000
ENV PORT=3000

CMD ["node", "server.js"]
