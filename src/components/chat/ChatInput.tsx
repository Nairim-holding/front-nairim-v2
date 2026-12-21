'use client';

import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type RefObject } from 'react';
import { Mic, SendHorizontal, Square } from 'lucide-react';
import TextArea from '@/components/ui/TextArea';
import { AI_CHAT_MAX_INPUT } from '@/core/ai/types';
import { useSpeechInput } from '@/hooks/useSpeechInput';
import { appendSpoken } from '@/shared/utils/speech-recognition';
import { TermsContent } from './TermsGate';
import { FOCUS_RING, SECONDARY_BUTTON } from './styles';

interface Props {
  streaming: boolean;
  disabled: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onSubmit(text: string): void;
  onStop(): void;
}

const ROUND_BUTTON = `flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-offset-2 ${FOCUS_RING}`;
const SEND_BUTTON = `${ROUND_BUTTON} bg-brand text-white hover:bg-brand-hover`;
// Cada estado leva o conjunto completo de cores: classes de mesma propriedade no mesmo elemento
// (border-brand x border-ui-border-soft) são decididas pela ordem do CSS gerado, não pela do `class`.
const MIC_BUTTON = `${ROUND_BUTTON} border`;
const MIC_IDLE = 'border-ui-border-soft bg-surface text-content-secondary hover:bg-surface-subtle';
const MIC_LISTENING = 'border-brand bg-brand/10 text-content animate-pulse motion-reduce:animate-none';
const NOTICE_BUTTON = `rounded-full bg-brand px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-hover ${FOCUS_RING}`;

const VOICE_NOTICE_KEY = 'nairim.ai-chat.voice-notice-v1';

function hasSeenVoiceNotice(): boolean {
  try {
    return window.localStorage.getItem(VOICE_NOTICE_KEY) === '1';
  } catch {
    return false;
  }
}

function rememberVoiceNotice(): void {
  try {
    window.localStorage.setItem(VOICE_NOTICE_KEY, '1');
  } catch {
    // Sem armazenamento: o aviso volta na próxima vez.
  }
}

export default function ChatInput({ streaming, disabled, inputRef, onSubmit, onStop }: Props) {
  const [value, setValue] = useState('');
  const [notice, setNotice] = useState(false);
  const [speechError, setSpeechError] = useState('');
  // Texto que já estava no campo quando começou a ditar: o que for falado vai depois dele.
  const spokenBase = useRef('');
  const speech = useSpeechInput({
    onText: (spoken) => setValue(appendSpoken(spokenBase.current, spoken, AI_CHAT_MAX_INPUT)),
    onError: setSpeechError,
  });
  const { listening, stop: stopListening } = speech;

  // O campo cresce com o texto, até um teto.
  useEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight + 4, 132)}px`;
  }, [value, inputRef]);

  // Enviar a pergunta ou bloquear o campo encerra o ditado.
  useEffect(() => {
    if ((streaming || disabled) && listening) stopListening();
  }, [streaming, disabled, listening, stopListening]);

  const submit = () => {
    if (!value.trim() || streaming || disabled) return;
    if (listening) stopListening();
    onSubmit(value);
    setValue('');
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // `isComposing`: Enter que só confirma a composição do teclado não envia.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  const handleChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    // Quem digita assume o campo: o ditado para para não apagar o que foi digitado.
    if (listening) stopListening();
    setValue(event.target.value);
  };

  const beginDictation = () => {
    spokenBase.current = value;
    setSpeechError('');
    speech.start();
    inputRef.current?.focus();
  };

  const toggleDictation = () => {
    if (listening) {
      stopListening();
    } else if (hasSeenVoiceNotice()) {
      beginDictation();
    } else {
      setNotice(true);
    }
  };

  const acceptNotice = () => {
    rememberVoiceNotice();
    setNotice(false);
    beginDictation();
  };

  return (
    <div className="shrink-0 border-t border-ui-border-soft bg-surface px-3 pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
      {notice && (
        <div role="group" aria-labelledby="ai-voice-notice-title" className="mb-2 rounded-xl border border-ui-border-soft bg-surface-subtle p-3 text-xs text-content-secondary">
          <p id="ai-voice-notice-title" className="font-medium text-content">Antes de usar o microfone</p>
          <p className="mt-1">
            A transcrição é feita pelo seu navegador. No Chrome e no Edge, o áudio é enviado ao serviço de voz do Google
            ou da Microsoft para virar texto. O sistema não recebe nem guarda o áudio, só o texto que você enviar.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={acceptNotice} className={NOTICE_BUTTON}>Entendi, usar o microfone</button>
            <button type="button" onClick={() => setNotice(false)} className={SECONDARY_BUTTON}>Agora não</button>
          </div>
        </div>
      )}
      <div className="flex items-end gap-2">
        <TextArea
          id="ai-chat-input"
          label="Mensagem para o assistente"
          labelHidden
          hideCounter
          rows={1}
          maxLength={AI_CHAT_MAX_INPUT}
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          placeholder={listening ? 'Ouvindo… fale sua pergunta' : 'Escreva ou fale sua pergunta'}
          disabled={disabled}
          inputRef={inputRef}
          className="!py-2"
        />
        {speech.supported && !streaming && (
          <button
            type="button"
            onClick={toggleDictation}
            disabled={disabled}
            aria-pressed={listening}
            aria-label={listening ? 'Parar de ouvir' : 'Falar a pergunta'}
            title={listening ? 'Parar de ouvir' : 'Falar a pergunta'}
            data-ai-mic
            className={`${MIC_BUTTON} ${listening ? MIC_LISTENING : MIC_IDLE}`}
          >
            <Mic size={18} aria-hidden="true" />
          </button>
        )}
        {streaming ? (
          <button type="button" onClick={onStop} className={SEND_BUTTON} aria-label="Parar a resposta" title="Parar">
            <Square size={16} aria-hidden="true" />
          </button>
        ) : (
          <button type="button" onClick={submit} disabled={disabled || !value.trim()} className={SEND_BUTTON} aria-label="Enviar pergunta" title="Enviar">
            <SendHorizontal size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      <span role="status" className="sr-only">{listening ? 'Ouvindo. Fale sua pergunta.' : ''}</span>
      {speechError && (
        <p role="alert" className="mt-1.5 text-xs text-red-700 dark:text-red-300">{speechError}</p>
      )}
      <details className="mt-1.5">
        <summary className={`w-fit cursor-pointer rounded text-xs font-medium text-brand hover:underline ${FOCUS_RING}`}>
          Ver termos de uso
        </summary>
        <div tabIndex={0} role="region" aria-label="Termos do assistente" className="mt-2 max-h-[30dvh] space-y-3 overflow-y-auto overscroll-contain rounded-lg bg-surface-subtle p-3">
          <TermsContent />
        </div>
      </details>
      <p className="mt-1.5 text-[11px] text-content-muted">
        Enter envia · Shift+Enter quebra linha
        {value.length > AI_CHAT_MAX_INPUT * 0.8 && ` · ${value.length}/${AI_CHAT_MAX_INPUT}`}
      </p>
      <p className="text-[11px] text-content-muted">
        Respostas geradas por IA a partir dos dados do sistema. Podem conter erros; confira na fonte.
      </p>
    </div>
  );
}
