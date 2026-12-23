# Vitrine pública de imóveis — Queries

Leituras no servidor (`'server-only'`), protegidas por `withPermission`/`withTenant`; o `company_id` entra automaticamente pela extensão Prisma.

| Função | Retorno | Permissão | Validação | Descrição |
|---|---|---|---|---|
| `getPublicPropertiesData(raw: Record<string, unknown>)` | PublicPaginated<PublicProperty> | herdada da query | — |  |
| `getPublicPropertyByIdData(id: string)` | PublicProperty / null | herdada da query | — |  |
| `getPublicOwnersData(raw: Record<string, unknown>,)` | PublicPaginated<PublicOwner> | herdada da query | — |  |
| `getPublicPropertyTypesData(raw: Record<string, unknown>,)` | PublicPaginated<PublicPropertyType> | herdada da query | — |  |
| `getPublicAgenciesData(raw: Record<string, unknown>,)` | PublicPaginated<PublicAgency> | herdada da query | — |  |
