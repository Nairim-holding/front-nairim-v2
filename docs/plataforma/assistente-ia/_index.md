# Assistente de IA (chat de dados)

Chat em todas as telas de `/dashboard` que responde perguntas sobre os dados da empresa da sessão, **somente leitura**, usando a DeepSeek com chamada de ferramentas. Aceita pergunta digitada ou falada (ditado do navegador).

| | |
|---|---|
| Rotas | `POST /api/ai/chat` (SSE) · `/api/cron/ai-retention` · `POST /api/whatsapp/webhook/[instance]` |
| Permissão | `ai-assistant` (`view`) + o recurso de cada consulta · opt-in por empresa |
| Modelos | `AiSettings`, `AiModelProfile`, `AiModelPreference`, `AiConversation`, `AiMessage`, `AiEntityRef`, `AiUsageDaily`, `WhatsappConnection` |
| Core | `src/core/ai/` (orquestrador, prompt, referências, conferência, contas) |
| Infra | `src/infra/ai/` (DeepSeek, ferramentas, banco somente leitura, limites) |
| Interface | `src/components/chat/`, `src/hooks/useChatStream.ts`, `src/hooks/useSpeechInput.ts` |

Arquivos: [domain](domain.md) · [actions](actions.md) · [telas](telas.md) · [WhatsApp](whatsapp.md) · [operação e ativação](operacao.md) · [changelog](changelog.md)

## Para mexer neste módulo, saiba que...
- Tela e WhatsApp passam pela mesma porta, `openChatTurn` (`infra/factories/ai-chat-factory.ts`): permissão, opt-in, uma resposta por vez, cotas e modelo. Regra nova de acesso entra ali.
- A empresa vem **só da sessão**. Nenhuma ferramenta aceita empresa ou ID; toda consulta leva `company_id` explícito.
- Cada ferramenta tem dois canais: `llm` (referências como `[INQ-2]`, sem nomes nem texto livre) e `block` (nomes e valores reais, só para a tela). Não misture. Uma consulta pode devolver mais de um bloco (`extraBlocks`).
- Ferramenta nova: declare o recurso de permissão (`resources: []` só para quem não lê tabela, como `calcular`), use o client somente leitura, acrescente o `GRANT` em `scripts/ai-readonly-grants.sql` e uma chamada em `src/infra/ai/ai-chat.integration.test.ts`. **Aplique o arquivo de grants em cada ambiente antes do deploy** ([operação](operacao.md)).
- Models fora de `TENANT_MODELS` (`PropertyValue`, `PropertyAddress`, `PropertyIptu`, `Address`) só são lidos por relação com o `Property` da empresa.
- Conta aritmética não é do modelo: ele chama `calcular` (`core/ai/calc.ts`), que só aceita números que já apareceram na conversa. Médias mensais vêm prontas em `resumo_financeiro`.
- O system prompt e a ordem das ferramentas são fixos (cache do provedor). Ao mudar o texto, mude `PROMPT_VERSION`.
- Descrições de lançamentos e outros textos livres nunca vão ao modelo (dado pessoal e injeção de instruções).
- O histórico reenviado ao modelo é o `llm_payload` gravado, byte a byte.
- A conferência (`grounding`) aceita qualquer número que a conversa já trouxe, inclusive de turnos anteriores; ver [domain](domain.md).
- Avaliação com o modelo real, sobre dados fictícios: `AI_EVAL=1 DEEPSEEK_API_KEY=… npx vitest run src/infra/ai/ai-chat.eval.test.ts` (não roda no CI; gasta centavos). Rode depois de mudar prompt ou descrição de ferramenta.
