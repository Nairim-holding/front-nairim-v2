import { expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/infra/config/env', () => ({ env: { AI_KEYS_ENCRYPTION_KEY: '42'.repeat(32) } }));

import { openModelKey, sealModelKey } from '@/infra/ai/model-keys';
import { estimateTokenCapacity } from '@/infra/ai/pricing';

it('protege cada credencial com IV próprio e autentica a empresa, o perfil e o conteúdo', () => {
  const key = 'test-value';
  const encrypted = sealModelKey(key, 'a', 'profile');
  expect(sealModelKey(key, 'a', 'profile')).not.toBe(encrypted);
  expect(openModelKey(encrypted, 'a', 'profile')).toBe(key);
  expect(() => openModelKey(encrypted, 'b', 'profile')).toThrow('Não foi possível');
  expect(() => openModelKey(encrypted, 'a', 'another')).toThrow('Não foi possível');
  const bytes = Buffer.from(encrypted.slice(3), 'base64');
  bytes[bytes.length - 1] ^= 1;
  expect(() => openModelKey('v1.' + bytes.toString('base64'), 'a', 'profile')).toThrow('Não foi possível');
});

it('separa estimativas de entrada e saída e diferencia modelo e horário', () => {
  const peak = new Date('2026-12-18T07:00:00Z');
  const offPeak = new Date('2026-12-18T17:00:00Z');
  expect(estimateTokenCapacity(1.2, 'deepseek-flash', peak)).toEqual({ input: 4000000, output: 1000000 });
  expect(estimateTokenCapacity(1.2, 'deepseek-flash', offPeak)?.output).toBe(2000000);
  expect(estimateTokenCapacity(3.96, 'deepseek-v4-pro', peak)?.output).toBe(1000000);
  expect(estimateTokenCapacity(0, 'deepseek-flash', offPeak)?.input).toBe(0);
  expect(estimateTokenCapacity(1, 'unknown', peak)).toBeNull();
});
