import { describe, expect, it } from 'vitest';
import {
  appendSpoken, getSpeechRecognitionCtor, speechErrorMessage, transcriptOf, type SpeechResultLike,
} from './speech-recognition';

const result = (transcript: string, isFinal: boolean): SpeechResultLike => ({ length: 1, isFinal, 0: { transcript } });

describe('suporte do navegador', () => {
  it('usa o reconhecimento padrão ou o da Apple/Google com prefixo; sem ele, não há botão', () => {
    class Fake {}
    expect(getSpeechRecognitionCtor({ SpeechRecognition: Fake })).toBe(Fake);
    expect(getSpeechRecognitionCtor({ webkitSpeechRecognition: Fake })).toBe(Fake);
    expect(getSpeechRecognitionCtor({})).toBeNull();
    expect(getSpeechRecognitionCtor({ SpeechRecognition: 'não é função' })).toBeNull();
    expect(getSpeechRecognitionCtor(undefined)).toBeNull();
  });
});

describe('texto falado', () => {
  it('junta trechos fechados e o que ainda está sendo reconhecido', () => {
    const event = { results: [result('quais imóveis ', true), result('estão vagos', false)] };
    expect(transcriptOf(event)).toBe('quais imóveis estão vagos');
    expect(transcriptOf({ results: [] })).toBe('');
  });

  it('acrescenta ao que já estava digitado e respeita o limite do campo', () => {
    expect(appendSpoken('', 'qual a média', 100)).toBe('qual a média');
    expect(appendSpoken('Quanto recebi', 'em novembro', 100)).toBe('Quanto recebi em novembro');
    expect(appendSpoken('Quanto recebi ', 'em novembro', 100)).toBe('Quanto recebi em novembro');
    expect(appendSpoken('Quanto', 'em novembro de 2026', 12)).toBe('Quanto em no');
    expect(appendSpoken('texto', '', 100)).toBe('texto');
  });
});

describe('mensagens de erro', () => {
  it('explica o que fazer e ignora quando o próprio usuário parou', () => {
    expect(speechErrorMessage('aborted')).toBeNull();
    expect(speechErrorMessage('not-allowed')).toMatch(/bloqueou o microfone/);
    expect(speechErrorMessage('service-not-allowed')).toMatch(/bloqueou o microfone/);
    expect(speechErrorMessage('no-speech')).toMatch(/Não ouvi nada/);
    expect(speechErrorMessage('audio-capture')).toMatch(/microfone/);
    expect(speechErrorMessage('network')).toMatch(/sem conexão/);
    expect(speechErrorMessage('qualquer-outro')).toMatch(/Não foi possível/);
  });
});
