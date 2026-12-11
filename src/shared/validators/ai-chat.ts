import { z } from 'zod';
import { AI_CHAT_MAX_INPUT } from '@/core/ai/types';

/** Corpo de `POST /api/ai/chat`. Empresa e usuário NÃO vêm daqui: vêm da sessão. */
export const aiChatRequestSchema = z.object({
  conversationId: z.string().uuid().nullish(),
  message: z.string().trim().min(1).max(AI_CHAT_MAX_INPUT),
  /** Gerado pelo navegador; repetir o mesmo valor não duplica a pergunta. */
  clientMessageId: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
}).strict();

export type AiChatRequest = z.infer<typeof aiChatRequestSchema>;
