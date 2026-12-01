# Instituições financeiras — Histórico

Atualize aqui a cada alteração no módulo. Mais recente primeiro.

### 2026-12-01 — Open Finance na iholding

**Arquivos** `docker-compose.iholding.yml`, `.env.iholding.example` e `deploy/iholding/init-database.mjs`.

**Razão** Integrar a atualização da main ao ambiente da iholding.

**Impacto** O front lê as configurações da Pluggy de `.env.iholding`. A inicialização de um banco vazio também registra as restrições e o trigger de auditoria da conexão.

### 2026-11-30 — Conexão Open Finance

**Arquivos** `src/server/actions/open-finance.ts`, `src/infra/open-finance/pluggy.ts`, `src/components/domain/financial/OpenFinance/` e a migration `20261130000000_open_finance_connection`.

**Razão** Ler os movimentos de uma conta bancária autorizada por empresa.

**Impacto** A tela oferece conexão PF ou PJ, seleção da conta e desconexão pela Pluggy. O vínculo pertence à empresa da sessão.

### 2026-10-30 — Documentação inicial
- **Arquivos:** esta pasta. **Razão:** economizar leitura de código em futuras sessões.
