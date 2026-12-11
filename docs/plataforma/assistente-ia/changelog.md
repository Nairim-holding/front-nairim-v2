# Histórico

### 2026-12-11 — Primeira versão (MVP)
**Arquivos:** `src/core/ai/`, `src/infra/ai/`, `src/components/chat/`, `src/app/api/ai/chat/`, `src/app/api/cron/ai-retention/`, `src/server/actions/ai-chat.ts`, migration `20261211000000_ai_chat_assistant`, `scripts/ai-readonly-role.sql`.
**Razão:** perguntar em linguagem natural sobre os dados da própria empresa.
**Impacto:** novas tabelas `Ai*`; permissão "Assistente de IA"; `findOverdueLeasesForCompany` e `PrismaFinancialReportsRepository` aceitam outro client; a regra de situação da locação foi para `shared/utils/lease-status.ts`; "Exclusão de dados da empresa" ganhou o grupo das conversas. O assistente fica invisível até ser ligado, mas a migration precisa estar aplicada antes de ele ser ligado (ver [operação](operacao.md)).

**Ainda não feito:** RLS no banco, regeneração automática quando a conferência falha, pseudonimizar nomes digitados, lista de conversas anteriores, avaliação 👍/👎, avaliação automática com o modelo real, tela de limites e consumo.
