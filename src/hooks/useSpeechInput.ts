'use client';

/**
 * Ditado por voz com o reconhecimento de fala do navegador. Uma pergunta por
 * vez: o navegador encerra sozinho quando a pessoa para de falar.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  getSpeechRecognitionCtor, speechErrorMessage, transcriptOf, type SpeechRecognitionLike,
} from '@/shared/utils/speech-recognition';

interface Options {
  lang?: string;
  /** Tudo o que foi ouvido nesta tentativa; chega várias vezes, cada vez mais completo. */
  onText(spoken: string): void;
  onError(message: string): void;
}

const subscribeNothing = () => () => {};

export function useSpeechInput(options: Options) {
  // No servidor e na hidratação não há navegador: o botão só aparece depois.
  const supported = useSyncExternalStore(subscribeNothing, () => getSpeechRecognitionCtor(window) !== null, () => false);
  const [listening, setListening] = useState(false);
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const latest = useRef(options);

  useEffect(() => {
    latest.current = options;
  });

  const start = useCallback(() => {
    const Recognition = getSpeechRecognitionCtor(window);
    if (!Recognition || recognition.current) return;
    const instance = new Recognition();
    instance.lang = latest.current.lang ?? 'pt-BR';
    instance.continuous = false;
    instance.interimResults = true;
    instance.maxAlternatives = 1;
    instance.onstart = () => setListening(true);
    instance.onresult = (event) => latest.current.onText(transcriptOf(event));
    instance.onerror = (event) => {
      const message = speechErrorMessage(event.error);
      if (message) latest.current.onError(message);
    };
    instance.onend = () => {
      recognition.current = null;
      setListening(false);
    };
    recognition.current = instance;
    try {
      instance.start();
    } catch {
      recognition.current = null;
      latest.current.onError(speechErrorMessage('start-failed') ?? '');
    }
  }, []);

  const stop = useCallback(() => {
    recognition.current?.stop();
  }, []);

  // Ao sair da tela, solta o microfone sem avisar ninguém.
  useEffect(() => () => {
    const instance = recognition.current;
    if (!instance) return;
    instance.onresult = null;
    instance.onerror = null;
    instance.onend = null;
    instance.abort();
    recognition.current = null;
  }, []);

  return { supported, listening, start, stop };
}
