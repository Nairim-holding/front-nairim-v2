# Operação e ativação

## Antes de ligar em um ambiente
1. **Jurídico/encarregado:** o texto em `src/shared/data/ai-chat-terms.ts` é uma minuta. O provedor trata os dados na China: revise a base legal, o contrato com os clientes e a necessidade de relatório de impacto.
2. Confirme que a porta do PostgreSQL não está exposta na internet e que a senha do banco é forte. Um usuário novo de banco aumenta o que há para proteger.

## Antes do push em `main`
Aplique a migration no banco de produção **antes** de o código subir, mesmo que o assistente vá ficar desligado. O deploy não roda migrations. Sem as tabelas, o resto do sistema continua funcionando (a exclusão de dados ignora o grupo das conversas), mas o assistente não.

## Ativação (nesta ordem)
1. Backup e `prisma migrate diff` somente leitura contra o banco do ambiente.
2. Aplicar a migration: `npx prisma migrate deploy` (o deploy **não** roda migrations).
3. Criar o usuário somente leitura com `scripts/ai-readonly-role.sql` (instruções no próprio arquivo).
4. No `.env` do servidor: `DEEPSEEK_API_KEY`, `AI_DATABASE_URL`, `AI_CACHE_KEY_SECRET` e `AI_CHAT_ENABLED=true` (ver `ENV.md`).
5. Testar a chave com dados fictícios: `node --env-file=.env scripts/ai-smoke-test.mjs`.
6. Recriar o container para reler o `.env`.
7. Um administrador abre o assistente e aceita os termos da empresa.
8. Dar a permissão "Assistente de IA" aos grupos que podem usar (admin sem grupo já tem).
9. Agendar `/api/cron/ai-retention` uma vez por dia.
10. Conferir o streaming através do proxy (a resposta deve chegar aos poucos) e fazer a mesma pergunta em duas empresas.

**Desligar:** `AI_CHAT_ENABLED=false` (ambiente inteiro) ou o botão de desativar no painel (uma empresa). A migration é só aditiva.

## Chave da API
Só no `.env` do servidor, uma por ambiente. Nunca em `NEXT_PUBLIC_*`, build-arg, log ou Git. Para trocar: gere a nova, atualize o `.env`, recrie o container e revogue a antiga.

## Modelo, custo e limites
- `deepseek-flash` com raciocínio desligado. Os nomes `deepseek-chat`/`deepseek-reasoner` foram descontinuados pelo provedor; acompanhe o changelog dele.
- Preços em `src/infra/ai/pricing.ts` (com a data da conferência). O valor gravado é estimativa; a cobrança real está no painel do provedor.
- Limites por empresa ficam em `AiSettings` (ainda sem tela).
- Erro 402 (sem saldo) ou 401 aparece para o usuário como indisponibilidade; veja o log `[ai-chat]`.

## Acompanhamento
`AiMessage.grounding`, `answer_kind`, `error_code`, `latency_ms` e `AiUsageDaily` (tokens com e sem cache, custo).
