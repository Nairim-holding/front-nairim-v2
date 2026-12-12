# Histórico

### 2026-12-12 — Nomes digitados viram referência e termos citam a voz
**Arquivos:** `src/core/ai/pseudonymizer.ts` (`pseudonymizeNames`), `use-cases/send-chat-message.ts`, `src/infra/ai/name-directory.ts` (novo), `src/infra/factories/ai-chat-factory.ts`, `src/shared/data/ai-chat-terms.ts`, testes e `ai-chat.eval.test.ts`.
**Razão:** dois pontos que estavam em aberto: o provedor recebia os nomes que a pessoa digitava na pergunta, e os termos não citavam o ditado por voz.
**Impacto:**
- Nome cadastrado digitado na pergunta é trocado por referência (`[INQ-1]`, `[IMV-2]`…) antes de ir ao provedor; a tela mostra o texto original. Custa uma leitura de nomes por pergunta (até 5 mil por tipo).
- **Termos novos (versão 2026-12-12): cada empresa precisa aceitar de novo** — até lá o assistente fica desligado para ela (a tela mostra os termos ao administrador). Texto novo: seção "Comando por voz" e a regra dos nomes. Continua sendo minuta, a revisar pelo jurídico.
- Eval com o modelo real: 18 cenários, e a checagem de privacidade agora falha se qualquer nome cadastrado chegar ao provedor, inclusive os digitados.

### 2026-12-12 — Cobertura de perguntas e Next 16.4.6
**Arquivos:** `package.json` (Next e eslint-config-next 16.4.6); `src/infra/ai/tools/{iptu,compare,portfolio-groups,repairs,income-by-property,cards,investments}.ts` (novos); `leases.ts`, `financial.ts`, `portfolio.ts`, `properties.ts`, `property-data.ts`, `directory.ts`, `tool-registry.ts`; `src/core/ai/pseudonymizer.ts` (referência `CAR`), `use-cases/send-chat-message.ts`; `scripts/ai-readonly-grants.sql`; testes de integração e `ai-chat.eval.test.ts`.
**Razão:** o Next 16.4.3 fazia o build falhar na primeira tentativa por um aviso de segurança; e o objetivo é a pessoa perguntar qualquer coisa sobre os dados e a IA saber responder. Foram levantadas perguntas ainda sem resposta (inadimplência por inquilino, vencimentos de IPTU, comparação entre períodos) e outras por exploração com o modelo real.
**Impacto:**
- Ferramentas novas: `vencimentos_iptu`, `comparar_periodos`, `carteira_agrupada`, `listar_reparos`, `receita_por_imovel`, `faturas_cartao`, `resumo_investimentos`. Ampliadas: `alugueis_em_atraso` (ranking por inquilino ou imóvel), `listar_contratos` (índice de reajuste), `listar_imoveis`/`detalhe_imovel` (características, área, vacância), `resumo_financeiro` (por subcategoria, centro, fornecedor ou mês), `listar_lancamentos`/`buscar_cadastro` (fornecedor), `resumo_carteira` (contagem de cadastros).
- **Banco: grants novos** em `ai-readonly-grants.sql` (`PropertyType`, `Repair`, `AdjustmentIndex`, `invoices`, `Investment`, `InvestmentTransaction`, `InvestmentMonthBalance`). Aplicar em cada ambiente **antes** do deploy; sem eles, só as ferramentas novas falham. Sem migration.
- Orquestrador: até 7 rodadas e 10 consultas por pergunta (antes 4 e 6), e a chamada de ferramenta escrita como texto pelo modelo é descartada e refeita.
- Avaliação com o modelo real (dados fictícios): 16 cenários passam e as perguntas livres de exploração foram lidas uma a uma. O que a pessoa digita continua indo ao provedor; a checagem de privacidade só conta nomes que o usuário não digitou.
- Fora do alcance por enquanto: saldo bancário, planejamento × realizado, datas de reajuste (o sistema guarda só o índice do contrato) e ROI.

### 2026-12-12 — Histórico de conversas
**Arquivos:** `src/components/chat/HistoryList.tsx` (novo), `ChatPanel.tsx`, `src/hooks/useChatStream.ts`, `src/server/actions/ai-chat.ts`, `src/infra/repositories/prisma-ai-chat-repository.ts`, `src/core/ai/types.ts`.
**Razão:** o diretor perguntou como ver as conversas anteriores; elas já eram gravadas, mas não havia tela.
**Impacto:** três ações novas (listar, reabrir, apagar uma). Sem migration e sem mudança de permissões no banco. Conversa de outro usuário ou empresa não abre.

### 2026-12-11 — Perguntas da diretoria: contas, imóveis, IPTU, comissão e voz
**Arquivos:** `src/core/ai/calc.ts`, `grounding.ts`, `pseudonymizer.ts`, `system-prompt.ts`, `ports.ts`, `use-cases/send-chat-message.ts`; `src/infra/ai/tools/{calculator,properties,property-data,financial,directory,portfolio,shared}.ts`, `tool-registry.ts`; `src/components/chat/ChatInput.tsx`, `src/hooks/useSpeechInput.ts`, `src/shared/utils/speech-recognition.ts`; `scripts/ai-readonly-grants.sql` (novo), `scripts/ai-readonly-role.sql`, `scripts/test-ai-chat-ui.mjs`; `src/infra/ai/ai-chat.eval.test.ts` (novo).
**Razão:** o diretor testou o assistente e seis perguntas dele falharam: média das receitas dos últimos 6 meses (recusou dividir), imóveis vagos e quais, último imóvel comprado, patrimônio em imóveis, IPTU de um imóvel pelo endereço e repasse/imobiliária de um imóvel. Ele também pediu comando por voz.
**Impacto:**
- Ferramentas novas `listar_imoveis`, `patrimonio_imoveis`, `detalhe_imovel` e `calcular`; `resumo_financeiro` devolve a média mensal; `buscar_cadastro` acha imóvel por endereço; referência nova `IMB` (imobiliária); `resumo_carteira` usa a regra de vago do Dashboard.
- **Banco: novo arquivo de grants** (`ai-readonly-grants.sql`): `PropertyIptu` e as colunas de rua, número e bairro de `Address`. Aplicar em cada ambiente **antes** do deploy ([operação](operacao.md)). Sem migration.
- `PROMPT_VERSION` `2026-12-11.2` (regras sobre contas, referência de contrato e não anunciar consulta). Quebra o cache do provedor uma vez.
- **Conferência relaxada:** números de consultas de turnos anteriores da conversa passam a valer. Antes, a explicação correta de um valor já mostrado ("só dividir por 6") saía como "não verificada".
- Voz: ditado pelo navegador, com aviso de privacidade no primeiro uso. Os termos **não foram alterados** (mudar a versão exigiria novo aceite de todas as empresas); a minuta precisa citar a voz na próxima revisão jurídica.
- Verificado com o modelo real sobre dados fictícios: as seis perguntas passam, 3 execuções seguidas, sem nome cadastrado nos pedidos ao provedor.

### 2026-12-11 — Primeira versão (MVP)
**Arquivos:** `src/core/ai/`, `src/infra/ai/`, `src/components/chat/`, `src/app/api/ai/chat/`, `src/app/api/cron/ai-retention/`, `src/server/actions/ai-chat.ts`, migration `20261211000000_ai_chat_assistant`, `scripts/ai-readonly-role.sql`.
**Razão:** perguntar em linguagem natural sobre os dados da própria empresa.
**Impacto:** novas tabelas `Ai*`; permissão "Assistente de IA"; `findOverdueLeasesForCompany` e `PrismaFinancialReportsRepository` aceitam outro client; a regra de situação da locação foi para `shared/utils/lease-status.ts`; "Exclusão de dados da empresa" ganhou o grupo das conversas. O assistente fica invisível até ser ligado, mas a migration precisa estar aplicada antes de ele ser ligado (ver [operação](operacao.md)).

**Ainda não feito:** RLS no banco, regeneração automática quando a conferência falha, avaliação 👍/👎, tela de limites e consumo (nomes digitados e voz nos termos: feitos em 12/12/2026).
