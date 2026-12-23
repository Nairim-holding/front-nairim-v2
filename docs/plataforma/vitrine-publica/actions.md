# Vitrine pública de imóveis — Server Actions

Retornam `ActionResult<T>` (`{ ok: true, data } | { ok: false, error, status }`) via `runAction`.

| Função | Retorno | Permissão | Validação | Descrição |
|---|---|---|---|---|
| `getPublicPropertiesAction(raw?: Record<string, unknown>)` | PublicPaginated<PublicProperty> | herdada da query | — | Server Actions da vitrine PÚBLICA (para Client Components). Substituem o `fetch` ao `/public/:companySlug/*` do Express — sem toke |
| `getPublicPropertyByIdAction(id: string,)` | PublicProperty / null | herdada da query | — |  |
| `getPublicPropertyTypesAction(raw?: Record<string, unknown>,)` | PublicPaginated<PublicPropertyType> | herdada da query | — |  |
