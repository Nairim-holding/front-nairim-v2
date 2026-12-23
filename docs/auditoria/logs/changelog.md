# Logs de auditoria — Histórico

Atualize aqui a cada alteração no módulo. Mais recente primeiro.

### 2026-12-22 — Fila em cada banco de empresa
- **Arquivos** — `worker/logs/run.mjs`, `worker/logs/databases.mjs`, `src/server/actions/log-management.ts`, `src/shared/utils/audit-models.ts`.
- **Razão** — a empresa com banco próprio tem a fila de auditoria nele.
- **Impacto** — a transferência e o expurgo olham o banco central e o da empresa. A tela não muda.

### 2026-12-21 — Seleção múltipla nos logs (correções 59)
- **Arquivos** — `src/infra/repositories/mongo-audit-logs-repository.ts` e `src/components/filters/DynamicFilterModal`.
- **Razão** — consultar vários autores, ações e tabelas.
- **Impacto** — cada lista usa `$in` e preserva o escopo da empresa da sessão.

### 2026-12-18 — Modelos de IA

**Arquivos** `src/shared/utils/audit-models.ts` e migration `20261218010000_ai_model_profiles`.

**Razão** Registrar o cadastro de modelos e a seleção pessoal.

**Impacto** Os gatilhos usam a fila existente. O filtro de credenciais exclui `encrypted_api_key` dos registros.

### 2026-10-07 — Cobertura completa
- Migration `20261007000000_complete_audit_coverage`: ações `EXPORT` e `IMPORT`, um gatilho por tabela de reparos, valores de índices, notificações, lembretes, favoritos, colunas e layouts; IP do usuário nas alterações.

### 2026-09-11 — Logs no MongoDB
- Migration `20260911000000_move_logs_to_mongodb`: `AuditLog` virou a fila `AuditLogOutbox`.

### 2026-09-08 — Trilha de auditoria restaurada
- Migration `20260908000000_restore_audit_trail` com triggers e autor por transação.

### 2026-10-30 — Documentação inicial
- **Arquivos:** esta pasta. **Razão:** economizar leitura de código em futuras sessões.
