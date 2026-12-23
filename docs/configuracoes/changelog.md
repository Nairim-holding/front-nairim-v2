# Configurações — Histórico

Atualize aqui a cada alteração no módulo. Mais recente primeiro.

### 2026-12-22 — Backup e transferência com bancos por empresa

**Arquivos** `src/infra/repositories/prisma-backup-repository.ts`, `src/infra/repositories/prisma-table-transfer-repository.ts`, `src/server/services/table-transfer-batch.ts`.

**Razão** Os dados da empresa podem estar no banco dela, e os usuários continuam no banco central.

**Impacto** Exportar, restaurar, importar e exportar em conjunto funcionam nos dois casos, e uma falha desfaz os dois lados. Importar empresas por JSON cria o banco de cada uma. O arquivo de backup não mudou.

### 2026-12-22 — Open Finance grátis ou pago

**Arquivos** `src/app/dashboard/configuracoes/OpenFinanceSettings.tsx`, `src/server/actions/open-finance.ts`, migration `20261222010000_open_finance_settings`.

**Razão** Permitir que cada empresa escolha entre a conexão paga e a gratuita (Meu Pluggy).

**Impacto** Nova seção Open Finance, só para administradores. A troca exige desconectar a conta atual. Ver [open-finance.md](../financeiro/instituicoes-financeiras/open-finance.md).

### 2026-12-18 — Assistente de IA: outros provedores e tela mais enxuta

**Arquivos** `src/app/dashboard/configuracoes/AiModelSettings.tsx`, `src/core/ai/providers.ts` (novo), `src/server/actions/ai-models.ts`, `src/infra/repositories/prisma-ai-model-repository.ts`, migration `20261218020000_ai_model_providers`.

**Razão** A chave e o modelo só aceitavam a DeepSeek. A seção também ocupava muito espaço com tabelas antes do que mais importa, que é o saldo.

**Impacto**
- O cadastro aceita DeepSeek, OpenAI, Google Gemini, OpenRouter, Groq ou outra API compatível com a OpenAI (só URL HTTPS pública). O modelo é um campo livre com sugestões. O cadastro valida com uma chamada de teste que inclui uma ferramenta.
- Preço por 1 milhão de tokens opcional para os outros provedores. Sem preço, o modelo aparece como "Sem preço" e não entra no gasto nem no limite mensal.
- A tela abre com três indicadores: saldo DeepSeek (só aparece se houver modelo DeepSeek), gasto do mês com barra do limite e consumo de hoje. Depois vêm o gráfico dos últimos 30 dias (gasto ou tokens) e a tabela por período, recolhida.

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
