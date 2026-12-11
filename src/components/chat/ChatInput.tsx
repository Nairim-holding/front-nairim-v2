'use client';

import { useEffect, useState, type KeyboardEvent, type RefObject } from 'react';
import { SendHorizontal, Square } from 'lucide-react';
import TextArea from '@/components/ui/TextArea';
import { AI_CHAT_MAX_INPUT } from '@/core/ai/types';
import { FOCUS_RING } from './styles';

interface Props {
  streaming: boolean;
  disabled: boolean;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onSubmit(text: string): void;
  onStop(): void;
}

const SEND_BUTTON = `flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand text-white transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-offset-2 ${FOCUS_RING}`;

export default function ChatInput({ streaming, disabled, inputRef, onSubmit, onStop }: Props) {
  const [value, setValue] = useState('');

  // O campo cresce com o texto, até um teto.
  useEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight + 4, 132)}px`;
  }, [value, inputRef]);

  const submit = () => {
    if (!value.trim() || streaming || disabled) return;
    onSubmit(value);
    setValue('');
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // `isComposing`: Enter que só confirma a composição do teclado não envia.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  };

  return (
    <div className="shrink-0 border-t border-ui-border-soft bg-surface px-3 pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)]">
      <div className="flex items-end gap-2">
        <TextArea
          id="ai-chat-input"
          label="Mensagem para o assistente"
          labelHidden
          hideCounter
          rows={1}
          maxLength={AI_CHAT_MAX_INPUT}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Escreva sua pergunta"
          disabled={disabled}
          inputRef={inputRef}
          className="!py-2"
        />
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
      <p className="mt-1.5 text-[11px] text-content-muted">
        Enter envia · Shift+Enter quebra linha
        {value.length > AI_CHAT_MAX_INPUT * 0.8 && ` · ${value.length}/${AI_CHAT_MAX_INPUT}`}
      </p>
      <p className="text-[11px] text-content-muted">
        Respostas geradas por IA a partir dos dados do Nairim. Podem conter erros; confira na fonte.
      </p>
    </div>
  );
}
