# Vitrine pública de imóveis — Padrões de código

## Server Action (`src/server/actions/public.ts`)
```ts
export async function getPublicPropertiesAction(
  raw?: Record<string, unknown>,
): Promise<ActionResult<PublicPaginated<PublicProperty>>> {
  return runAction(() => getPublicPropertiesData(raw ?? {}));
}
```

## Chamada no cliente (`src/components/filters/PropertyFilter/index.tsx`)
```tsx
      try {
        const result = await getPublicPropertiesAction({ limit: 100 });
        if (!result.ok || !Array.isArray(result.data?.items)) throw new Error("empty");
        const seen = new Set<string>();
        const types: PropertyTypeOption[] = [];
```
