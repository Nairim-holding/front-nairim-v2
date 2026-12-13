import { describe, expect, it } from 'vitest';
import { checkGrounding, type GroundingInput } from './grounding';

const base: GroundingInput = {
  answer: '',
  toolPayloads: [{
    fonte: { rotulo: 'Contratos de locação: término até 09/01/2027', modulo: 'Locações' },
    total: 3,
    dados: { soma_dos_alugueis_formatado: 'R$ 7.800,00', itens: [{ aluguel_formatado: 'R$ 2.600,00', termino: '31/12/2026' }] },
  }],
  question: 'Quais contratos vencem nos próximos 30 dias?',
  today: new Date('2026-12-11T00:00:00.000Z'),
  unknownRefs: [],
};
const check = (answer: string, extra: Partial<GroundingInput> = {}) => checkGrounding({ ...base, ...extra, answer });

describe('conferência dos números citados', () => {
  it('aceita valores, datas e contagens que vieram das consultas', () => {
    expect(check('São 3 contratos, somando R$ 7.800,00. O primeiro, de R$ 2.600,00, termina em 31/12/2026.'))
      .toEqual({ status: 'VERIFIED', issues: [] });
    expect(check('Em 30 dias há 3 contratos, até 09/01.').status).toBe('VERIFIED');
  });
  it('reprova valor inventado, data inventada e abreviação', () => {
    expect(check('O total é R$ 8.000,00.')).toEqual({ status: 'UNVERIFIED', issues: ['8.000,00'] });
    expect(check('Termina em 15/03/2027.').issues).toEqual(['15/03/2027']);
    expect(check('Somam cerca de 7,8 mil reais.').status).toBe('UNVERIFIED');
  });
  it('reprova número que nenhuma consulta da conversa trouxe', () => {
    expect(check('A soma é R$ 7.800,00.', { toolPayloads: [] })).toEqual({ status: 'UNVERIFIED', issues: ['7.800,00'] });
  });
  it('aceita a pergunta e a data de hoje mesmo sem consultas', () => {
    expect(check('Em 11/12/2026 você perguntou sobre 30 dias.', { toolPayloads: [] }).status).toBe('VERIFIED');
  });
  it('reprova referência que não existe na conversa', () => {
    expect(check('O contrato é de [INQ-9].', { unknownRefs: ['INQ-9'] })).toEqual({ status: 'UNVERIFIED', issues: ['[INQ-9]'] });
  });
  it('não se aplica a texto sem números, ignorando refs e marcadores de lista', () => {
    expect(check('Não consigo consultar isso pelo assistente.').status).toBe('NOT_APPLICABLE');
    expect(check('1. [IMV-4] com [INQ-2]\n2. [IMV-7] com [INQ-3]').status).toBe('NOT_APPLICABLE');
  });
});
