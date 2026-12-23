# Instituições financeiras — Histórico

Atualize aqui a cada alteração no módulo. Mais recente primeiro.

### 2026-12-22 — Open Finance grátis ou pago por empresa

**Arquivos** `src/app/dashboard/configuracoes/OpenFinanceSettings.tsx`, `src/infra/open-finance/pluggy.ts`, `src/core/use-cases/open-finance/connection.ts`, `src/infra/repositories/prisma-open-finance-repository.ts`, `src/components/domain/financial/OpenFinance/` e a migration `20261222010000_open_finance_settings`.

**Razão** O período de teste da Pluggy acaba em 29/12 e a conexão direta com o banco passa a exigir plano pago. Cada empresa decide qual usar.

**Impacto** O modo é escolhido em Configurações; sem escolha, continua o pago, como antes. No grátis, a conexão é feita por "Conectar pelo Meu Pluggy", com atualização diária e sem "Atualizar agora". Desconectar solta os vínculos do extrato, para os lançamentos serem reconhecidos na nova conexão em vez de aparecerem como "Não lançado".

### 2026-12-18 — Conciliação no extrato

**Arquivos** `src/server/actions/open-finance.ts`, `src/infra/factories/open-finance-factory.ts` e [open-finance.md](open-finance.md).

**Razão** Identificar a instituição interna correspondente ao extrato e evitar duplicidades.

**Impacto** A seleção de instituição vale para a consulta. O vínculo da conta na Pluggy permanece independente.

### 2026-12-16 — Troca de PF para PJ no Open Finance

**Arquivos** `src/core/use-cases/open-finance/connection.ts` e `src/components/domain/financial/OpenFinance/OpenFinanceConnectionDialog.tsx`.

**Razão** Uma tentativa abandonada em PF escondia o seletor e mantinha a empresa em PF, sem mostrar o perfil.

**Impacto** Enquanto não há autorização na Pluggy, o perfil pode ser trocado na própria tela. Depois disso a tela mostra o perfil e orienta a desconectar.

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
