'use server';

import { type ActionResult, runAction } from '@/shared/actions/action-result';
import {
  getPublicPropertiesData,
  getPublicPropertyByIdData,
  getPublicPropertyTypesData,
} from '@/server/queries/public';
import type {
  PublicPaginated,
  PublicProperty,
  PublicPropertyType,
} from '@/core/entities/public-property';

/**
 * Server Actions da vitrine PÚBLICA (para Client Components).
 * Substituem o `fetch` ao `/public/:companySlug/*` do Express — sem token,
 * sem CORS: a empresa é definida no servidor. Tudo aqui é chamável por qualquer visitante.
 *
 * Camada: server. Origem: PublicController.
 */

export async function getPublicPropertiesAction(
  raw?: Record<string, unknown>,
): Promise<ActionResult<PublicPaginated<PublicProperty>>> {
  return runAction(() => getPublicPropertiesData(raw ?? {}));
}

export async function getPublicPropertyByIdAction(
  id: string,
): Promise<ActionResult<PublicProperty | null>> {
  return runAction(() => getPublicPropertyByIdData(id));
}

export async function getPublicPropertyTypesAction(
  raw?: Record<string, unknown>,
): Promise<ActionResult<PublicPaginated<PublicPropertyType>>> {
  return runAction(() => getPublicPropertyTypesData(raw ?? {}));
}