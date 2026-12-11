# Assistente de IA (chat de dados)

Chat em todas as telas de `/dashboard` que responde perguntas sobre os dados da empresa da sessão, **somente leitura**, usando a DeepSeek com chamada de ferramentas.

| | |
|---|---|
| Rotas | `POST /api/ai/chat` (SSE) · `/api/cron/ai-retention` |
| Permissão | `ai-assistant` (`view`) + o recurso de cada consulta · opt-in por empresa |
| Modelos | `AiSettings`, `AiConversation`, `AiMessage`, `AiEntityRef`, `AiUsageDaily` |
| Core | `src/core/ai/` (orquestrador, prompt, referências, conferência) |
| Infra | `src/infra/ai/` (DeepSeek, ferramentas, banco somente leitura, limites) |
| Interface | `src/components/chat/`, `src/hooks/useChatStream.ts` |

Arquivos: [domain](domain.md) · [actions](actions.md) · [telas](telas.md) · [operação e ativação](operacao.md) · [changelog](changelog.md)

## Para mexer neste módulo, saiba que...
- A empresa vem **só da sessão**. Nenhuma ferramenta aceita empresa ou ID; toda consulta leva `company_id` explícito.
- Cada ferramenta tem dois canais: `llm` (referências como `[INQ-2]`, sem nomes nem texto livre) e `block` (nomes e valores reais, só para a tela). Não misture.
- Ferramenta nova: declare o recurso de permissão, use o client somente leitura, acrescente o `GRANT` em `scripts/ai-readonly-role.sql` e uma chamada em `src/infra/ai/ai-chat.integration.test.ts`.
- O system prompt e a ordem das ferramentas são fixos (cache do provedor). Ao mudar o texto, mude `PROMPT_VERSION`.
- Descrições de lançamentos e outros textos livres nunca vão ao modelo (dado pessoal e injeção de instruções).
- O histórico reenviado ao modelo é o `llm_payload` gravado, byte a byte.
