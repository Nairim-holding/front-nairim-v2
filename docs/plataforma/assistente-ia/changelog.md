# Histórico

### 2026-12-22 — Consultas no banco de cada empresa
**Arquivos** `src/infra/ai/ai-readonly-prisma.ts`, `scripts/ai-readonly-role.sql`.

**Razão** A empresa pode ter um [banco próprio](../bancos-por-empresa/_index.md).

**Impacto** O assistente lê a empresa no banco dela, com o mesmo usuário somente leitura. O limite de conexões desse usuário passou de 5 para 20 e é ajustado sozinho ao criar ou atualizar um banco de empresa.

### 2026-12-22 — Ativação do WhatsApp na iHolding
**Arquivos** `docker-compose.iholding.yml` (Evolution e Redis próprios, perfil `whatsapp`), `deploy/iholding/setup-whatsapp.sh` (novo), `deploy/iholding/compose.test.mjs`, `deploy/iholding/README.md`.

**Razão** A iHolding é isolada do Nairim e não pode dividir com ele a chave nem as sessões do WhatsApp.

**Impacto** O deploy não muda nada sozinho: o agente só liga depois de rodar o script na VPS. Ver [WhatsApp](whatsapp.md#ativação).

### 2026-12-22 — Agente no WhatsApp (somente leitura)
**Arquivos** `src/core/whatsapp/`, `src/infra/whatsapp/evolution-client.ts`, `src/infra/repositories/prisma-whatsapp-repository.ts`, `src/server/services/whatsapp-agent.ts`, `src/server/actions/whatsapp-agent.ts`, `src/app/api/whatsapp/webhook/[instance]/route.ts`, `src/components/whatsapp/` (novos); `src/infra/factories/ai-chat-factory.ts` (`openChatTurn`), `src/app/api/ai/chat/route.ts`, `src/shared/data/ai-chat-terms.ts`, `docker-compose.evolution.yml` (volta ao repositório) e `docker/evolution/` (imagem com ajustes).

**Razão** Pedido do cliente: conversar com o assistente pelo WhatsApp, usando um número só: o da própria pessoa. Nesta primeira versão, só consulta.

**Impacto**
- Ícone do WhatsApp acima do botão do chat. Cada pessoa conecta o próprio WhatsApp por QR Code e pergunta na conversa com ela mesma.
- A imagem da Evolution descarta as outras conversas sem abri-las, e o Nairim não conecta ninguém na imagem original.
- Mesmas permissões, cotas, ferramentas e histórico do chat. Ver [WhatsApp](whatsapp.md).
- Termos `2026-12-22`: item novo sobre o WhatsApp. O aceite já registrado continua valendo; quem conecta o WhatsApp aceita um aviso próprio. Minuta, a revisar pelo jurídico.
- Desligado por padrão. **Antes do deploy:** migration `20261222000000_whatsapp_agent`. Para ligar: variáveis em `ENV.md`.

### 2026-12-21 — Aceite permanente e receitas de locações (correções 59)
- **Arquivos** — `src/shared/data/ai-chat-terms.ts`, `src/components/chat/`, `src/server/actions/ai-chat.ts`, `src/app/api/ai/chat/route.ts`, `src/infra/ai/open-finance-advisor.ts`, `src/core/ai/pseudonymizer.ts` e `src/core/ai/system-prompt.ts`.
- **Razão** — evitar a repetição do aceite e a associação de “locações” a um inquilino.
- **Impacto** — o aceite da empresa habilitada continua válido nas atualizações. Os termos estão disponíveis abaixo da mensagem. O prompt orienta a consultar o total recebido nos contratos, sem restringir a um inquilino por uma palavra genérica.

### 2026-12-19 — Gráficos nas respostas e planejado nos gastos
**Arquivos** `src/core/ai/charts.ts` (novo), `src/components/chat/ChartBlockView.tsx` (novo), `src/components/chat/DataBlockView.tsx`, `src/core/ai/types.ts`, `src/infra/ai/tools/` (`balances.ts` e `planning.ts` novos; `financial.ts`, `portfolio.ts`, `income-by-property.ts`, `portfolio-groups.ts`, `leases.ts`, `investments.ts`, `compare.ts`), `src/core/ai/system-prompt.ts`, `src/core/ai/pseudonymizer.ts`, `src/core/utils/planned-amount.ts` (movido do repositório de planejamento), `scripts/ai-readonly-grants.sql`.

**Razão** Pedido do cliente (doc. 58, 19/12/2026): respostas mais visuais, com gráficos quando possível, e os exemplos "onde gastei mais este mês" (barras Despesas × Planejado), "total de gastos do mês" (rosca Despesas × Disponível) e "quanto gastei com padaria" (velocímetro do orçamento), além de saldo das contas, imóveis sem locação e vacância.

**Impacto**
- Bloco novo `chart` (barras, rosca, velocímetro), montado no servidor com os números do banco e mostrado antes da tabela. Ver [domínio](domain.md#gráficos-coreaichartsts).
- `resumo_financeiro` traz o planejado por categoria/subcategoria (com `planning`), o percentual de cada grupo, o que excedeu, as planejadas sem lançamento e os dias até o fim do período.
- Ferramenta nova `saldo_contas` (`financial-institutions`), referência `CTA`. `resumo_carteira` traz a taxa de vacância física.
- Prompt `2026-12-19.1`: formato de lista com nome em negrito, valor, percentual, planejado e 🔴/🟢.
- **Antes do deploy:** aplicar `scripts/ai-readonly-grants.sql` (agora com `Planning` e `PlanningMonth`) nos três bancos. Sem ele o planejado não aparece.

### 2026-12-18 — Modelos de outros provedores
**Arquivos** `src/infra/ai/chat-completions-client.ts` (antes `deepseek-client.ts`), `src/infra/ai/model-check.ts` (novo), `src/infra/ai/pricing.ts`, `src/infra/factories/ai-chat-factory.ts`, `src/infra/ai/open-finance-advisor.ts`, `src/shared/data/ai-chat-terms.ts`.

**Razão** Permitir que o chat e o extrato usem modelos de outros provedores compatíveis com a OpenAI.

**Impacto**
- O cliente envia `thinking` e `user_id` só para a DeepSeek. Para a OpenAI envia `max_completion_tokens` e não envia temperatura. Lê os tokens em cache nos dois formatos.
- A pesquisa na internet só existe nos modelos da DeepSeek; nos outros a ferramenta não é oferecida.
- O custo usa o preço do cadastro quando ele existe; senão, a tabela da DeepSeek; senão, zero.
- **Termos novos (versão 2026-12-18): cada empresa precisa aceitar de novo.** O provedor passa a ser o do modelo escolhido. Minuta, a revisar pelo jurídico.
- Migration `20261218020000_ai_model_providers` (aplicar antes do deploy).

### 2026-12-18 — Escolha pessoal de modelo
**Arquivos** `src/infra/factories/ai-model-factory.ts`, `src/infra/ai/model-keys.ts`, `src/infra/ai/deepseek-account.ts`, `src/app/api/ai/chat/route.ts`, `src/infra/ai/open-finance-advisor.ts`.

**Razão** Usar o modelo escolhido em Configurações.

**Impacto** Chat, busca e extrato usam a credencial da preferência atual. Termos, permissões e cotas da empresa continuam valendo. Veja [operação](operacao.md).

### 2026-12-14 — Gastos e receitas de um imóvel
**Arquivos:** `src/infra/ai/tools/transaction-scope.ts` (novo), `financial.ts`, `shared.ts`, `property-data.ts`, `repairs.ts`, `compare.ts`, `system-prompt.ts`, repositório de relatórios, testes.
**Razão:** um cliente perguntou quanto gastou com manutenção no imóvel de um endereço. As consultas financeiras não filtravam por imóvel nem por centro, e a resposta vinha do cadastro de Reparos.
**Impacto:**
- `resumo_financeiro`, `listar_lancamentos` e a comparação de períodos aceitam o imóvel ou o centro de custo (também o endereço), o proprietário e o inquilino. O vínculo com o imóvel é o centro do cadastro, um centro livre com o nome dele e as parcelas dos contratos, inclusive os aluguéis antigos sem vínculo gravado (reconhecidos pela descrição, como nos Relatórios). Centro usado por mais de um imóvel fica fora, com aviso.
- O resumo também agrupa por imóvel ("qual gastou mais") e aceita períodos de até 20 anos.
- O nome do gasto é procurado em categorias **e** subcategorias; se não existir, o assistente recebe a lista e escolhe a equivalente ("luz" → energia elétrica).
- Sem período na pergunta, vale o ano atual. "Gastei"/"recebi" considera só o pago ou recebido; sem situação escolhida, o resultado separa o que ainda falta.
- O verificador aceita os números que a pessoa escreveu nas perguntas anteriores (o número da rua, por exemplo), para não marcar como não conferida a pergunta seguinte.
- `PROMPT_VERSION` `2026-12-14.1`. Sem migration nem `GRANT` novo.

### 2026-12-13 — Assistente na instalação da iHolding
**Arquivos:** `docker-compose.iholding.yml`, `deploy/iholding/setup-ai.sh` (novo), `deploy/iholding/scheduler.mjs`, textos do assistente, testes do deploy.
**Razão:** publicar o assistente em `iholding.com.br`, que tem banco, variáveis e deploy próprios.
**Impacto:** o chat fica oculto até rodar o `setup-ai.sh` na VPS. O agendador da iHolding passa a chamar o expurgo das conversas uma vez por dia. Nessa instalação os textos dizem "o sistema", sem o nome da plataforma.

### 2026-12-13 — Largura ajustável do painel
**Arquivos:** `src/hooks/useResizableWidth.ts` e `src/components/chat/ResizeHandle.tsx` (novos), `ChatPanel.tsx`, `scripts/test-ai-chat-ui.mjs`.
**Razão:** no computador, tabelas e respostas ficavam apertadas nos 400 px.
**Impacto:** a partir de 640 px de tela, o painel pode ser alargado até 1.200 px (ou o que couber), arrastando a borda esquerda, pelo botão do cabeçalho ou pelas setas. A escolha fica no navegador. No celular nada muda.

### 2026-12-13 — Pesquisa na internet
**Arquivos:** `src/infra/ai/tools/web-search.ts` e `deepseek-search-client.ts` (novos), `tool-registry.ts`, `ai-chat-factory.ts`, `src/core/ai/{ports,types,system-prompt}.ts`, `DataBlockView.tsx`, `ai-chat-terms.ts`, testes.
**Razão:** o sistema não tem preços de mercado; para analisar o valor de um imóvel o assistente precisa buscar fora.
**Impacto:**
- Ferramenta nova `pesquisar_na_internet` (Search API da DeepSeek, mesma chave, US$ 0,75 por mil buscas, somada ao custo do assistente). Só funciona com saldo na conta.
- **Termos novos (versão 2026-12-13): cada empresa precisa aceitar de novo.** Bairro e cidade do imóvel passam a ser enviados nas buscas sobre ele. Minuta, a revisar pelo jurídico.
- A tela mostra os links das páginas; o modelo não abre páginas.
- `valor_atualizado_imovel` recebe os anúncios comparáveis (mínimo dois) e devolve a faixa de valor, em vez de o modelo fazer as contas.
- `PROMPT_VERSION` `2026-12-13.2`.

### 2026-12-13 — Valor de venda de um imóvel
**Arquivos:** `src/infra/ai/tools/valuation.ts` (novo), `properties.ts`, `tool-registry.ts`, `src/core/ai/system-prompt.ts`, `scripts/ai-readonly-grants.sql`, testes e `ai-chat.eval.test.ts`.
**Razão:** perguntado sobre o valor de venda de um imóvel, o assistente recusava e citava uma "tela de avaliação/laudo" que não existe.
**Impacto:**
- Ferramenta nova `valor_atualizado_imovel`: valor de compra corrigido pela inflação, valor por m², faixa da carteira e simulação com o m² que o usuário informar. O sistema continua sem dados de mercado: o assistente diz isso e não cita preços de memória.
- **Banco: grant novo** em `AdjustmentIndexValue`. Aplicar em cada ambiente antes do deploy; sem ele, a correção pela inflação falha. Sem migration.
- O assistente não indica mais telas que não vieram de uma consulta. `PROMPT_VERSION` `2026-12-13.1`.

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
