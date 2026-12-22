import { describe, expect, it } from 'vitest';
import type { DataBlock } from '@/core/ai/types';
import { parseCommand, parseConnectionChange, parseIncomingMessage, phoneFromJid, signed } from './incoming';
import { renderAnswer, toWhatsappText, type Answer } from './render';

const JID = '5514999990000@s.whatsapp.net';
const event = (key: object = {}, message: object = { conversation: ' Oi ' }, data: object = {}) => ({
  event: 'messages.upsert', instance: 'x',
  data: { key: { remoteJid: JID, fromMe: true, noteToSelf: true, id: '3EB0AA', ...key }, message, messageTimestamp: 1_800_000_000, ...data },
});

describe('mensagem recebida', () => {
  it('lê texto direto, texto longo e mensagem temporária da conversa consigo mesmo', () => {
    expect(parseIncomingMessage(event())).toEqual({ id: '3EB0AA', text: 'Oi', sentAt: 1_800_000_000_000 });
    expect(parseIncomingMessage(event({}, { extendedTextMessage: { text: 'longo' } }))?.text).toBe('longo');
    expect(parseIncomingMessage(event({}, { ephemeralMessage: { message: { extendedTextMessage: { text: 'some' } } } }))?.text).toBe('some');
    expect(parseIncomingMessage(event({}, { audioMessage: { seconds: 3 } }))).toMatchObject({ text: null });
  });

  it.each([
    // O remoteJid traz o próprio número: só a marca da nossa imagem distingue.
    ['para outra pessoa, com o próprio número no remoteJid', event({ noteToSelf: false })],
    ['de uma Evolution sem a marca', event({ noteToSelf: undefined })],
    ['com a marca em texto', event({ noteToSelf: 'true' })],
    ['recebida de alguém', event({ fromMe: false })],
    ['escrita pelo próprio agente', event({}, { conversation: signed('Há 1 contrato.') })],
    ['encaminhada', event({}, undefined, { contextInfo: { isForwarded: true } })],
    ['só com um link', event({}, { conversation: 'https://exemplo.invalid/x?y=1' })],
    ['com foto', event({}, { imageMessage: { caption: 'recibo' } })],
    ['reação', event({}, { reactionMessage: { text: '👍' } })],
    ['sem id', event({ id: '' })],
    ['outro evento', { ...event(), event: 'messages.update' }],
    ['lixo', null],
  ])('descarta mensagem %s', (_name, body) => expect(parseIncomingMessage(body)).toBeNull());

  it('entende a conexão, sem reagir a oscilação', () => {
    const change = (data: object) => parseConnectionChange({ event: 'connection.update', data });
    expect(change({ state: 'open', wuid: JID })).toEqual({ connected: true, phone: '5514999990000' });
    expect(change({ state: 'close', statusReason: 401 })).toEqual({ connected: false });
    expect(change({ state: 'refused' })).toEqual({ connected: false });
    expect(change({ state: 'connecting' })).toBeNull();
    expect(phoneFromJid('12345678901@lid')).toBeNull();
  });
});

describe('comandos', () => {
  it('reconhece comandos sem confundir com perguntas', () => {
    expect(parseCommand('Nova conversa!')).toBe('new');
    expect(parseCommand('AJUDA')).toBe('help');
    expect(parseCommand('ajuda com os contratos')).toBeNull();
  });
});

describe('resposta em texto', () => {
  const source = { module: 'Locações', label: 'Contratos', href: '/dashboard/locacoes' };
  const table = (rows: number, total = rows): DataBlock => ({
    kind: 'table', id: 't', title: 'Contratos', total, truncated: total > rows, source,
    columns: [{ key: 'nome', label: 'Inquilino', format: 'text' }, { key: 'aluguel', label: 'Aluguel', format: 'currency' }, { key: 'fim', label: 'Término', format: 'date' }],
    rows: Array.from({ length: rows }, (_, index) => ({ id: String(index), cells: { nome: `Pessoa *${index}*`, aluguel: 2600, fim: index ? '2026-12-31' : null } })),
  });
  const answer = (over: Partial<Answer> = {}): Answer => ({
    text: 'Há **2 contratos**.', blocks: [], sources: [source], answerKind: 'ANSWER', grounding: 'VERIFIED', maskedInput: [], ...over,
  });

  it('converte o texto do modelo sem deixar endereço com parâmetros', () => {
    expect(toWhatsappText('## Resumo\n- **Saúde** R$ 1\n[Locações](/dashboard/locacoes) ![x](https://mau.invalid/a.png) veja https://mau.invalid/x?d=segredo'))
      .toBe('*Resumo*\n• *Saúde* R$ 1\nLocações x veja mau.invalid');
  });

  it('manda o texto com a fonte e depois a lista com nomes e valores', () => {
    const [main, list] = renderAnswer(answer({ blocks: [table(2)] }), 'https://nairim.test');
    expect(main).toBe('Há *2 contratos*.\n\n_Fonte: Locações · Contratos_\nhttps://nairim.test/dashboard/locacoes');
    expect(list).toBe('*Contratos*\n• *Pessoa 0* — Aluguel: R$ 2.600,00\n• *Pessoa 1* — Aluguel: R$ 2.600,00 · Término: 31/12/2026');
    expect(renderAnswer(answer(), null)[0]).not.toContain('/dashboard');
  });

  it('avisa quando corta a lista, quando não conferiu e quando removeu dado', () => {
    const [main, list] = renderAnswer(answer({ blocks: [table(25, 40)], grounding: 'UNVERIFIED', maskedInput: ['CPF'] }), null);
    expect(main).toContain('Confira os valores na lista enviada em seguida');
    expect(main).toContain('Removido antes do envio à IA: CPF');
    expect(list.split('\n')).toHaveLength(22);
    expect(list).toContain('e mais 20.');
  });

  it('só descreve o gráfico quando não há lista com os mesmos números', () => {
    const chart: DataBlock = { kind: 'chart', id: 'g', title: 'Despesas', source, chart: { type: 'donut', format: 'currency', slices: [{ name: 'Saúde', value: 10, tone: 'expense' }] } };
    expect(renderAnswer(answer({ blocks: [chart, table(1)] }), null)).toHaveLength(2);
    expect(renderAnswer(answer({ blocks: [chart] }), null)[1]).toBe('*Despesas*\n• Saúde: R$ 10,00');
  });

  it('limita o tamanho e o número de mensagens', () => {
    const wide = table(20);
    if (wide.kind === 'table') for (const row of wide.rows) row.cells.nome = 'N'.repeat(900);
    const messages = renderAnswer(answer({ blocks: [wide] }), null);
    expect(messages).toHaveLength(5);
    expect(messages.every((text) => text.length <= 3500)).toBe(true);
    expect(messages[4]).toContain('A resposta é longa');
  });
});
