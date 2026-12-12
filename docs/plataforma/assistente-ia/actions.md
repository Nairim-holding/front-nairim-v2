# Actions e rotas

## `src/server/actions/ai-chat.ts`
| Action | Quem | Efeito |
|---|---|---|
| `getAiChatStatusAction()` → `{ visible }` | sessão | decide se o botão aparece |
| `getAiChatBootstrapAction()` | `ai-assistant:view` | habilitado, empresa, sugestões, cota esgotada |
| `acceptAiTermsAction(versao)` | admin + `ai-assistant:view` | habilita o assistente na empresa |
| `disableAiAssistantAction()` | admin | desliga na empresa |
| `listMyAiConversationsAction()` | sessão + permissão do assistente | últimas 30 conversas do próprio usuário (título e data) |
| `openMyAiConversationAction(id)` | sessão + permissão do assistente | pergunta e resposta final de uma conversa do usuário, com nomes e tabelas como foram exibidos; de outro usuário ou empresa dá "não encontrada" |
| `deleteMyAiConversationAction(id)` | sessão | apaga uma conversa do próprio usuário |
| `deleteMyAiConversationsAction()` | sessão | apaga as próprias conversas na empresa |

## `POST /api/ai/chat`
Corpo (`shared/validators/ai-chat.ts`): `{ conversationId?, message, clientMessageId }`. Repetir o `clientMessageId` devolve a resposta já gravada, sem nova cobrança.

Antes do stream, erros voltam como `{ error: { code, message, retryable, resetAt? } }`: 400/413/415 inválida, 401 sem sessão, 403 sem permissão, origem errada ou empresa não habilitada, 404 recurso desligado no ambiente, 409 resposta em andamento, 429 limite.

Eventos SSE (`core/ai/types.ts`): `meta`, `status`, `data` (tabela ou indicadores), `delta`, `final`, `error`; comentário `: ping` a cada 15 s. Uma consulta pode emitir mais de um `data`: o primeiro leva o id da chamada e os seguintes `<id>-2`, `<id>-3`… A voz não tem rota: o navegador transcreve e a pergunta vai como texto, igual à digitada.

## `GET|POST /api/cron/ai-retention`
`Authorization: Bearer $CRON_SECRET`. Apaga conversas mais antigas que `retention_days`. Agendar uma vez por dia.
