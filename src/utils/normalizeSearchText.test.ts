import { describe, expect, it } from 'vitest';
import { normalizeSearchText } from './normalizeSearchText';

describe('normalizeSearchText', () => {
  it('iguala texto com e sem acento', () => {
    expect(normalizeSearchText('América (CR)')).toContain(normalizeSearchText('America'));
    expect(normalizeSearchText('America (CR)')).toContain(normalizeSearchText('AMÉRICA'));
    expect(normalizeSearchText('Locação')).toBe('locacao');
  });

  it('ignora espaços nas pontas e aceita valores vazios ou numéricos', () => {
    expect(normalizeSearchText('  São Paulo ')).toBe('sao paulo');
    expect(normalizeSearchText(null)).toBe('');
    expect(normalizeSearchText(10)).toBe('10');
  });
});
