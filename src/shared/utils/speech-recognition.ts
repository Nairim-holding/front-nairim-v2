/**
 * Ditado por voz do assistente, com o reconhecimento de fala do navegador
 * (Web Speech API). O áudio NÃO passa pelo servidor do Nairim: o navegador
 * transcreve e entrega só o texto. No Chrome e no Edge, quem transcreve é o
 * serviço de voz do fornecedor do navegador (Google ou Microsoft).
 *
 * Camada: shared (funções puras, sem React).
 */

export interface SpeechResultLike {
  readonly length: number;
  readonly isFinal: boolean;
  readonly [index: number]: { readonly transcript: string };
}

export interface SpeechResultEventLike {
  readonly results: ArrayLike<SpeechResultLike>;
}

export interface SpeechErrorEventLike {
  readonly error: string;
}

export interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechResultEventLike) => void) | null;
  onerror: ((event: SpeechErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

/** O reconhecimento do navegador, ou `null` onde não existe (ex.: Firefox). */
export function getSpeechRecognitionCtor(win: object | undefined): SpeechRecognitionCtor | null {
  const scope = win as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown } | undefined;
  const ctor = scope?.SpeechRecognition ?? scope?.webkitSpeechRecognition;
  return typeof ctor === 'function' ? (ctor as SpeechRecognitionCtor) : null;
}

/** Tudo o que foi ouvido até agora (trechos já fechados e o que ainda está sendo reconhecido). */
export function transcriptOf(event: SpeechResultEventLike): string {
  let text = '';
  for (let index = 0; index < event.results.length; index++) {
    text += event.results[index]?.[0]?.transcript ?? '';
  }
  return text.replace(/\s+/g, ' ').trim();
}

/** Acrescenta o que foi falado ao texto que já estava no campo, respeitando o limite. */
export function appendSpoken(base: string, spoken: string, max: number): string {
  if (!spoken) return base;
  const joiner = base && !/\s$/.test(base) ? ' ' : '';
  return `${base}${joiner}${spoken}`.slice(0, max);
}

/** Mensagem para o usuário; `null` quando o erro não merece aviso (ex.: ele mesmo parou). */
export function speechErrorMessage(code: string): string | null {
  switch (code) {
    case 'aborted':
      return null;
    case 'not-allowed':
    case 'service-not-allowed':
      return 'O navegador bloqueou o microfone. Libere o acesso nas configurações do site e tente de novo.';
    case 'no-speech':
      return 'Não ouvi nada. Tente de novo, falando mais perto do microfone.';
    case 'audio-capture':
      return 'Não encontrei um microfone neste dispositivo.';
    case 'network':
      return 'O serviço de voz do navegador está sem conexão. Digite a pergunta ou tente de novo.';
    case 'language-not-supported':
      return 'O navegador não reconhece português neste dispositivo.';
    default:
      return 'Não foi possível usar o microfone agora.';
  }
}
