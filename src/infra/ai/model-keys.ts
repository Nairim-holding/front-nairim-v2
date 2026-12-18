import 'server-only';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { ValidationError } from '@/core/errors/domain-errors';
import { env } from '@/infra/config/env';

export function keyStorageReady() {
  return /^[a-f0-9]{64}$/i.test(env.AI_KEYS_ENCRYPTION_KEY ?? '');
}

function masterKey() {
  if (!keyStorageReady()) throw new ValidationError('Configure AI_KEYS_ENCRYPTION_KEY no servidor para usar chaves cadastradas.');
  return Buffer.from(env.AI_KEYS_ENCRYPTION_KEY, 'hex');
}

function context(companyId: string, profileId: string) {
  return Buffer.from(JSON.stringify(['deepseek-v1', companyId, profileId]));
}

export function sealModelKey(value: string, companyId: string, profileId: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', masterKey(), iv);
  cipher.setAAD(context(companyId, profileId));
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return 'v1.' + Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64');
}

export function openModelKey(value: string, companyId: string, profileId: string): string {
  const key = masterKey();
  try {
    if (!value.startsWith('v1.')) throw new Error();
    const data = Buffer.from(value.slice(3), 'base64');
    const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
    decipher.setAAD(context(companyId, profileId));
    decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    throw new ValidationError('Não foi possível abrir a chave deste modelo. Confira a configuração do servidor.');
  }
}
