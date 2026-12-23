# Histórico

### 2026-12-23 — Homologação removida
**Arquivos** `docker-compose.yml`, `docker-compose.logs.yml`, `.github/workflows/deploy.yml`, `scripts/migrate-statement-order.sh`, `.env.example`, `ENV.md`.

**Razão** O ambiente estava sem uso e com a estrutura atrasada.

**Impacto** O deploy publica só produção e teste. O MongoDB de staging atende apenas o teste. Os endereços de homologação deixam de responder.
