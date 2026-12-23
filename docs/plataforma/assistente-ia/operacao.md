# Operação e ativação

## Antes de ligar em um ambiente
1. **Jurídico/encarregado:** o texto em `src/shared/data/ai-chat-terms.ts` é uma minuta. O provedor trata os dados na China: revise a base legal, o contrato com os clientes e a necessidade de relatório de impacto. A versão identifica o texto da ativação. Atualizações preservam o aceite registrado por empresa e não reativam o assistente desabilitado. Um novo aceite exige a versão atual.
2. Confirme que a porta do PostgreSQL não está exposta na internet e que a senha do banco é forte. Um usuário novo de banco aumenta o que há para proteger. (Em 12/12/2026 as portas estavam abertas, com a senha padrão e sob tentativas de força bruta: hoje o compose publica só em `127.0.0.1` e as senhas foram trocadas. Reteste de fora com `Test-NetConnection <ip-da-vps> -Port 5432`; deve falhar.)

## Antes do push em `main`
O deploy **não roda** migrations nem SQL de banco. Aplique em produção **antes** de o código subir:
- a migration, mesmo que o assistente vá ficar desligado. Sem as tabelas, o resto do sistema continua funcionando (a exclusão de dados ignora o grupo das conversas), mas o assistente não;
- o arquivo `scripts/ai-readonly-grants.sql` sempre que ele mudar (ferramenta nova; a rodada de 12/12/2026 acrescentou sete tabelas, ver o [histórico](changelog.md)). É idempotente e só concede `SELECT`. Sem o `GRANT`, a consulta daquela ferramenta falha (o log `[ai-chat]` mostra "permission denied") e o assistente responde que não conseguiu consultar. Confira com `\dp "NomeDaTabela"` ou `information_schema.role_table_grants` para o usuário `nairim_ai_ro`. Exceção: sem `GRANT` em `Planning`/`PlanningMonth` (acrescentadas em 19/12/2026) o resumo financeiro continua respondendo, só sem o planejado, e o log mostra `[ai] planejamento indisponível para o assistente`.

```
psql "$URL_DE_ADMIN" -v ON_ERROR_STOP=1 -f scripts/ai-readonly-grants.sql
```

Isso vale para o banco central. Os [bancos por empresa](../bancos-por-empresa/_index.md) recebem o arquivo sozinhos, no deploy e no primeiro uso.

## Ativação (nesta ordem)
1. Backup e `prisma migrate diff` somente leitura contra o banco do ambiente.
2. Aplicar a migration: `npx prisma migrate deploy` (o deploy **não** roda migrations).
3. Criar o usuário somente leitura com `scripts/ai-readonly-role.sql` (instruções no próprio arquivo; ele já aplica `ai-readonly-grants.sql`). Em ambiente que já tem o usuário, aplique só o `ai-readonly-grants.sql`.
4. Configure `AI_DATABASE_URL`, `AI_CACHE_KEY_SECRET` e `AI_CHAT_ENABLED=true` no servidor. Use `DEEPSEEK_API_KEY` como padrão ou cadastre um modelo na empresa com chave própria (ver `ENV.md`).
5. Testar a chave com dados fictícios: `node --env-file=.env scripts/ai-smoke-test.mjs`.
6. Recriar o container para reler o `.env`.
7. Um administrador abre o assistente e aceita os termos da empresa.
8. Dar a permissão "Assistente de IA" aos grupos que podem usar (admin sem grupo já tem).
9. Agendar `/api/cron/ai-retention` uma vez por dia.
10. Conferir o streaming através do proxy (a resposta deve chegar aos poucos) e fazer a mesma pergunta em duas empresas.

**Desligar:** `AI_CHAT_ENABLED=false` (ambiente inteiro) ou o botão de desativar no painel (uma empresa). A migration é só aditiva.

## Instalação da iHolding (branch `iholding`)
Projeto separado na VPS (`/var/www/iholding`, `docker-compose.iholding.yml`, `.env.iholding`). O deploy da branch **roda a migration sozinho**; o resto é um script, rodado uma vez na VPS depois do deploy:

```bash
cd /var/www/iholding && bash deploy/iholding/setup-ai.sh
```

Ele cria o usuário somente leitura no `iholding_postgres`, pede a chave da DeepSeek sem mostrar na tela (de preferência uma chave própria deste ambiente), grava as variáveis e recria o front. Pode ser repetido. Depois, um administrador aceita os termos no sistema.

- Quando `ai-readonly-grants.sql` mudar (ferramenta nova), rode o script de novo: ele reaplica as permissões. O deploy não faz isso.
- O expurgo diário das conversas é feito pelo `iholding-scheduler`.
- Os textos do assistente dizem "o sistema" em vez do nome da plataforma. Preserve isso nos merges de `main`.

## Chave da API
Após a migration `20261218010000_ai_model_profiles`, o SUPER_ADMIN pode cadastrar modelos em **Configurações → Assistente de IA**. Cada perfil tem um nome público e usa a credencial do ambiente ou uma chave própria. O cadastro confere o modelo com [GET /models](https://api-docs.deepseek.com/api/list-models/). As chaves próprias usam AES-256-GCM, com empresa e perfil autenticados, e exigem `AI_KEYS_ENCRYPTION_KEY` de 64 caracteres hexadecimais no servidor. Guarde a chave mestra separada do banco. Nunca em `NEXT_PUBLIC_*`, build-arg, log ou Git.

A preferência pessoal é por empresa. A próxima solicitação do chat, da busca ou do Open Finance resolve a credencial no servidor. Remover um perfil apaga as preferências correspondentes e mantém a chave válida no provedor. O padrão é o modelo do ambiente ou, sem ele, o primeiro cadastro disponível.

O saldo vem de [GET /user/balance](https://api-docs.deepseek.com/api/get-user-balance/) por conta e moeda. Não some saldos de chaves da mesma conta. Para USD, a tela estima cenários separados de entrada sem cache e saída pela [tarifa atual](https://api-docs.deepseek.com/quick_start/pricing/). Consumo e custo estimado vêm de `AiUsageDaily` da empresa, em todos os modelos, com datas de São Paulo. O limite mensal local é independente do saldo.

## Modelo, custo e limites
- `deepseek-flash` com raciocínio desligado. Os nomes `deepseek-chat`/`deepseek-reasoner` foram descontinuados pelo provedor; acompanhe o changelog dele.
- Preços em `src/infra/ai/pricing.ts` (com a data da conferência). O valor gravado é estimativa; a cobrança real está no painel do provedor.
- Limites por empresa ficam em `AiSettings` (ainda sem tela).
- Erro 402 (sem saldo) ou 401 aparece para o usuário como indisponibilidade; veja o log `[ai-chat]`.

## Voz (ditado)
Botão de microfone ao lado do campo, com a Web Speech API do navegador. Não há chave, servidor nem custo do nosso lado, e o Nairim **não recebe nem guarda áudio**: só o texto que o usuário envia.
- No Chrome e no Edge o áudio vai ao serviço de voz do Google ou da Microsoft para virar texto; isso é dito ao usuário no primeiro uso (aviso lembrado em `localStorage`, chave `nairim.ai-chat.voice-notice-v1`). Para exigir o aviso de novo, troque o sufixo da chave.
- No Firefox e em navegadores sem a API o botão não aparece; o chat segue só digitado.
- O texto falado passa pelos mesmos filtros da pergunta digitada (mascara CPF, e-mail etc.) e pelas mesmas permissões e limites.

## Avaliação com o modelo real
`src/infra/ai/ai-chat.eval.test.ts` faz as perguntas da diretoria contra dados **fictícios** em PGlite, com a chave real, e confere ferramenta usada, números verificados e que nenhum nome cadastrado chegou ao provedor. Roda só com `AI_EVAL=1` e `DEEPSEEK_API_KEY` (`AI_EVAL_LOG=<arquivo>` guarda as respostas para ler). Não roda no CI. Use depois de mexer em prompt, descrição de ferramenta ou regra de conferência.

## Acompanhamento
`AiMessage.grounding`, `answer_kind`, `error_code`, `latency_ms` e `AiUsageDaily` (tokens com e sem cache, custo).
