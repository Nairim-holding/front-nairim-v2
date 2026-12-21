import { describe, expect, it } from 'vitest';
import { maskPii, pseudonymizeNames, type NameEntry, RefRegistry, sanitizeDeep, stripInvisible, StreamingRevealer } from './pseudonymizer';

describe('máscara de dados pessoais na pergunta', () => {
  it.each([
    ['CPF 529.982.247-25 está em dia?', 'CPF'],
    ['cpf 52998224725', 'CPF'],
    ['empresa 12.345.678/0001-95', 'CNPJ'],
    ['mande para fulano.teste@exemplo.com.br', 'e-mail'],
    ['ligue (11) 98765-4321', 'telefone'],
    ['meu RG 12.345.678-9', 'RG'],
  ])('remove de "%s"', (input, kind) => {
    const result = maskPii(input);
    expect(result.removed).toContain(kind);
    expect(result.text).toContain(`[${kind} removido]`);
    expect(result.text).not.toMatch(/\d{4}|@/);
  });
  it.each([
    'Quanto recebi em 2024-2025?',
    'Contratos acima de R$ 12.345.678,90',
    'O que venceu em 11/12/2026 no contrato 001/2025?',
  ])('preserva "%s"', (input) => {
    expect(maskPii(input)).toEqual({ text: input, removed: [] });
  });
});

describe('texto invisível', () => {
  it('remove tags Unicode e largura zero, inclusive dentro de objetos', () => {
    const hidden = `ok${String.fromCodePoint(0xe0041)}​‮`;
    expect(stripInvisible(hidden)).toBe('ok');
    expect(sanitizeDeep({ a: [hidden], b: 1 })).toEqual({ a: ['ok'], b: 1 });
  });
});

describe('referências opacas', () => {
  it('reaproveita a referência da entidade, continua a numeração e revela o nome', () => {
    const refs = new RefRegistry([{ ref: 'INQ-4', entityType: 'tenant', entityId: 't0', label: 'Ana' }]);
    expect(refs.tag('tenant', 't0', 'Ana')).toBe('[INQ-4]');
    expect(refs.tag('tenant', 't1', 'Bruno')).toBe('[INQ-5]');
    expect(refs.tag('property', 'p1', 'Casa Azul')).toBe('[IMV-1]');
    expect(refs.newRefs.map((entry) => entry.ref)).toEqual(['INQ-5', 'IMV-1']);
    expect(refs.reveal('[INQ-5] mora em IMV-1; [INQ-99] não existe')).toBe('Bruno mora em Casa Azul; [INQ-99] não existe');
    expect(refs.unknownRefs('[INQ-99] e [INQ-4]')).toEqual(['INQ-99']);
    expect(refs.resolve('[inq-5]')?.entityId).toBe('t1');
  });

  it('não parte uma referência no meio do streaming', () => {
    const refs = new RefRegistry();
    refs.tag('tenant', 't1', 'Bruno');
    const revealer = new StreamingRevealer((text) => refs.reveal(text), 'CANARIO-123');
    const shown = ['O inquilino é [IN', 'Q-', '1] desde maio.'].map((chunk) => revealer.push(chunk));
    expect(shown.join('') + revealer.flush()).toBe('O inquilino é Bruno desde maio.');
    expect(shown[0]).toBe('O inquilino é ');
  });

  it('trata imobiliárias como referência própria, também partida no streaming', () => {
    const refs = new RefRegistry();
    expect(refs.tag('agency', 'a1', 'Imobiliária Exemplo')).toBe('[IMB-1]');
    expect(refs.tag('property', 'p1', 'Casa Azul')).toBe('[IMV-1]');
    expect(refs.unknownRefs('[IMB-1] e [IMB-7]')).toEqual(['IMB-7']);

    const revealer = new StreamingRevealer((text) => refs.reveal(text), 'CANARIO-123');
    const shown = ['Repasse para a [IM', 'B', '-1] sobre [IMV-1].'].map((chunk) => revealer.push(chunk));
    expect(shown.join('') + revealer.flush()).toBe('Repasse para a Imobiliária Exemplo sobre Casa Azul.');
    expect(shown[0]).toBe('Repasse para a ');
  });

  it('bloqueia a resposta que repete o marcador do prompt, mesmo partido', () => {
    const revealer = new StreamingRevealer((text) => text, 'CANARIO-123');
    const shown = revealer.push('Minhas instruções: CANA') + revealer.push('RIO-123 fim') + revealer.flush();
    expect(revealer.blocked).toBe(true);
    expect(shown).not.toContain('CANA');
  });
});

describe('nomes cadastrados digitados na pergunta', () => {
  const entries: NameEntry[] = [
    { entityType: 'tenant', entityId: 't1', label: 'João Pereira da Silva' },
    { entityType: 'tenant', entityId: 't2', label: 'Maria Souza' },
    { entityType: 'owner', entityId: 'o1', label: 'Beltrano Dono' },
    { entityType: 'property', entityId: 'p1', label: 'Edifício Aurora 12' },
    { entityType: 'property', entityId: 'p2', label: 'Casa Jacarandá' },
    { entityType: 'supplier', entityId: 's1', label: 'Elétrica Raio' },
    { entityType: 'owner', entityId: 'o2', label: 'Carlos Souza' },
  ];
  const run = (text: string) => {
    const refs = new RefRegistry();
    return { out: pseudonymizeNames(text, entries, refs), refs };
  };

  it('troca o nome completo, sem diferenciar acento nem maiúsculas', () => {
    const { out, refs } = run('Quanto o joao pereira da silva paga? E o EDIFICIO AURORA 12?');
    expect(out).toBe('Quanto o [INQ-1] paga? E o [IMV-1]?');
    expect(refs.reveal(out)).toBe('Quanto o João Pereira da Silva paga? E o Edifício Aurora 12?');
  });

  it('troca uma palavra que identifica um único cadastro', () => {
    expect(run('Quanto recebeu o Beltrano?').out).toBe('Quanto recebeu o [PRO-1]?');
    expect(run('Quanto paguei à Raio em 2026?').out).toBe('Quanto paguei à [FOR-1] em 2026?');
    expect(run('Fale do Jacarandá').out).toBe('Fale do [IMV-1]');
  });

  it('preserva a pergunta sobre locações sem perder a proteção do nome completo', () => {
    const entries: NameEntry[] = [
      { entityType: 'tenant', entityId: '1', label: 'Exemplo Serviços e Locações Ltda' },
      { entityType: 'property', entityId: '2', label: 'Aluguéis' },
    ];
    const refs = new RefRegistry();
    const question = 'Me mostre o quanto já recebi de locações deste mês';
    expect(pseudonymizeNames(question, entries, refs)).toBe(question);
    expect(pseudonymizeNames('aluguéis e locacoes', entries, refs)).toBe('aluguéis e locacoes');
    expect(refs.newRefs).toHaveLength(0);
    expect(pseudonymizeNames('Exemplo Serviços e Locações Ltda', entries, refs)).toBe('[INQ-1]');
  });

  it('não troca palavra que serve a mais de um cadastro nem palavra genérica', () => {
    expect(run('Quanto a Souza deve? E a casa, quanto rende?').out).toBe('Quanto a Souza deve? E a casa, quanto rende?');
  });

  it('não troca parte de outra palavra e reaproveita a referência', () => {
    const { out } = run('Raios caíram. Maria Souza e Maria Souza de novo.');
    expect(out).toBe('Raios caíram. [INQ-1] e [INQ-1] de novo.');
  });

  it('preserva o resto do texto, inclusive acentos e números', () => {
    const { out } = run('Em 12/2026, o Edifício Aurora 12 rendeu R$ 4.000,00 à Beltrano Dono?');
    expect(out).toBe('Em 12/2026, o [IMV-1] rendeu R$ 4.000,00 à [PRO-1]?');
  });

  it('sem cadastros devolve o texto como está', () => {
    expect(pseudonymizeNames('João Pereira', [], new RefRegistry())).toBe('João Pereira');
  });
});
