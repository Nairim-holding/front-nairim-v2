# Configurações — Histórico

Atualize aqui a cada alteração no módulo. Mais recente primeiro.

### 2026-12-18 — Modelos e consumo da DeepSeek

**Arquivos** `src/app/dashboard/configuracoes/AiModelSettings.tsx`, `src/server/actions/ai-models.ts`, `src/core/ai/model-profiles.ts`, migration `20261218010000_ai_model_profiles`.

**Razão** Permitir escolha pessoal do modelo e administração das chaves sem abrir o painel do provedor.

**Impacto** A seleção vale para chat e extrato. O SUPER_ADMIN gerencia os modelos da empresa, consulta o saldo da conta e acompanha o consumo local. Novas credenciais exigem [configuração da chave mestra](../../ENV.md).

### 2026-12-18 — Vínculo bancário restrito à conciliação

**Arquivos** `src/infra/repositories/prisma-table-transfer-repository.ts` e `src/shared/data/table-transfer-models.json`.

**Razão** Evitar copiar a referência de um movimento bancário entre empresas ou atribuí-la por arquivo.

**Impacto** A transferência de lançamentos omite `open_finance_movement_id` na exportação e ignora esse campo na importação.

### 2026-10-19 — Exclusão de dados (correções 50)
- Exclusão permanente de grupos operacionais da empresa atual com prévia e confirmação `CONFIRMAR`.

### 2026-10-09 — Transferência de tabelas
- Botões por ícones; root escolhe o escopo (empresa atual/todas) e o modo de importação.

### 2026-10-30 — Documentação inicial
- **Arquivos:** esta pasta. **Razão:** economizar leitura de código em futuras sessões.
