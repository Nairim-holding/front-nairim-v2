import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
vi.mock('@/infra/config/env', () => ({ env: { DATABASE_URL: 'postgresql://x:x@127.0.0.1:5432/x', NODE_ENV: 'test' } }));

import { effectiveStatus, matchProperties, searchTokens, toPropertyRecord, type PropertyRow } from './property-data';

const today = new Date('2026-12-11T00:00:00.000Z');
const day = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

const row = (id: string, title: string, street: string, number: string, extra: Partial<PropertyRow> = {}): PropertyRow => ({
  id,
  title,
  values: [{ status: 'AVAILABLE', purchase_date: null, purchase_value: null, market_value: null }],
  leases: [],
  addresses: [{ address: { street, number, district: 'Centro', city: 'Bauru', state: 'SP' } }],
  ...extra,
});

const records = [
  row('1', 'Casa Alcides', 'Rua Alcides Ângelo Gamba', '61'),
  row('2', 'Sobrado Gamba', 'Rua Alcides Ângelo Gamba', '161'),
  row('3', 'Galpão Alemanha', 'Rua Alemanha', '280'),
  row('4', 'Apartamento 61', 'Avenida Nações Unidas', '5-50'),
].map((item) => toPropertyRecord(item, today));

describe('situação do imóvel', () => {
  it('ocupado com todos os contratos encerrados vira disponível; cancelados não contam', () => {
    const ended = [{ status: 'ACTIVE', end_date: day('2026-11-30') }];
    expect(effectiveStatus('OCCUPIED', ended, today)).toBe('AVAILABLE');
    expect(effectiveStatus('OCCUPIED', [...ended, { status: 'ACTIVE', end_date: day('2027-01-01') }], today)).toBe('OCCUPIED');
    expect(effectiveStatus('OCCUPIED', [{ status: 'CANCELED', end_date: day('2026-11-30') }], today)).toBe('OCCUPIED');
    expect(effectiveStatus('OCCUPIED', [], today)).toBe('OCCUPIED');
    expect(effectiveStatus('SOLD', ended, today)).toBe('SOLD');
    expect(effectiveStatus(undefined, [], today)).toBe('AVAILABLE');
  });
});

describe('vacância', () => {
  const vacant = (leases: { status: string; end_date: Date }[], status: 'AVAILABLE' | 'OCCUPIED' = 'AVAILABLE') =>
    toPropertyRecord(row('v', 'Casa', 'Rua A', '1', { values: [{ status, purchase_date: null, purchase_value: null, market_value: null }], leases }), today);

  it('conta a partir do dia seguinte ao fim do último contrato não cancelado', () => {
    const record = vacant([
      { status: 'ACTIVE', end_date: day('2026-06-30') },
      { status: 'ACTIVE', end_date: day('2026-11-30') },
      { status: 'CANCELED', end_date: day('2026-12-05') },
    ]);
    expect(record.vacantSince).toEqual(day('2026-12-01'));
  });

  it('sem contrato anterior, ou com o imóvel ocupado, não há data', () => {
    expect(vacant([]).vacantSince).toBeNull();
    expect(vacant([{ status: 'ACTIVE', end_date: day('2027-05-01') }], 'OCCUPIED').vacantSince).toBeNull();
  });
});

describe('ficha lida do banco', () => {
  it('converte valores e monta o endereço só para a tela', () => {
    const record = toPropertyRecord(row('9', 'Loja', 'Rua A', '10', {
      values: [{ status: 'SOLD', purchase_date: day('2026-03-12'), purchase_value: '500000.50', market_value: 420000 }],
      leases: [{ status: 'ACTIVE', end_date: day('2027-01-01') }, { status: 'CANCELED', end_date: day('2027-01-01') }],
    }), today);
    expect(record).toMatchObject({
      status: 'SOLD', purchaseValue: 500000.5, assessedValue: 420000, activeLeases: 1,
      address: 'Rua A, 10 – Centro – Bauru/SP',
    });
    expect(record.purchaseDate).toEqual(day('2026-03-12'));
    expect(toPropertyRecord(row('8', 'Sem nada', 'R', '1', { values: [], addresses: [] }), today))
      .toMatchObject({ status: 'AVAILABLE', address: '', purchaseValue: null, purchaseDate: null });
  });
});

describe('busca por nome ou endereço', () => {
  it('ignora "Rua", acento e vírgula', () => {
    expect(searchTokens('Rua Alemanha, 280')).toEqual(['alemanha', '280']);
    expect(searchTokens('Av. Nações Unidas')).toEqual(['nacoes', 'unidas']);
    expect(searchTokens('rua')).toEqual(['rua']);
  });

  it('acha pelo endereço completo, com número exato', () => {
    expect(matchProperties(records, 'Rua Alcides Angelo Gamba, 61').map((item) => item.id)).toEqual(['1']);
    expect(matchProperties(records, 'rua alemanha 280').map((item) => item.id)).toEqual(['3']);
    expect(matchProperties(records, 'Alemanha, 28')).toEqual([]);
  });

  it('acha pelo nome e lista os parecidos em ordem', () => {
    expect(matchProperties(records, 'gamba').map((item) => item.id)).toEqual(['1', '2']);
    expect(matchProperties(records, 'galpao').map((item) => item.id)).toEqual(['3']);
    expect(matchProperties(records, '61').map((item) => item.id)).toEqual(['4', '1']);
    expect(matchProperties(records, 'inexistente')).toEqual([]);
  });
});
