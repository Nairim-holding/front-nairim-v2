# Nairim Holding

Sistema web de gestão imobiliária e financeira para holdings e imobiliárias. Reúne em um só lugar imóveis, contratos de locação, contas, investimentos e reparos, com um assistente de IA que responde perguntas sobre os dados da empresa.

É **multiempresa**: cada empresa tem seus usuários, suas permissões, sua identidade visual e o próprio banco de dados.

- [O que o sistema faz](#o-que-o-sistema-faz)
- [Tecnologias](#tecnologias)
- [Arquitetura](#arquitetura)
- [Como rodar na sua máquina](#como-rodar-na-sua-máquina)
- [Configuração](#configuração)
- [Comandos](#comandos)
- [Banco de dados](#banco-de-dados)
- [Testes](#testes)
- [Publicação](#publicação)
- [Segurança e privacidade](#segurança-e-privacidade)
- [Documentação](#documentação)

## O que o sistema faz

### Resumo
Tela inicial com indicadores e gráficos em quatro abas: **Financeiro**, **Portfólio**, **Clientes** e **Mapa**. Tem filtros por período e pode consolidar mais de uma empresa.

### Cadastros
| Módulo | Para que serve |
|---|---|
| Imóveis | Dados, endereço no mapa, valores, IPTU, fotos e documentos |
| Proprietários e inquilinos | Pessoas físicas e jurídicas, com endereço e contatos |
| Imobiliárias | Parceiras e a comissão usada nas locações |
| Tipos de imóvel | Casa, apartamento, sala comercial e outros |
| Índices de reajuste | IGP-M, IPCA e outros, com atualização pelo Banco Central |
| Usuários e grupos | Acesso por permissão e por horário |
| Empresas | Empresas do sistema e identidade visual de cada uma (só `SUPER_ADMIN`) |

### Locações
- **Contratos:** cadastro em etapas, documentos, cancelamento e geração dos lançamentos mensais.
- **Alertas de atrasos:** aluguéis vencidos e repasses pendentes, com cobrança manual por WhatsApp.
- **Relatórios:** uma linha por contrato e competência, com quadros fiscais.

### Financeiro
| Módulo | Para que serve |
|---|---|
| Lançamentos | Receitas, despesas, transferências, parcelas, recorrências e anexos |
| Instituições financeiras | Contas, saldos e conexão com o banco (Open Finance) |
| Cartões de crédito | Cartões, faturas, limite e gastos por categoria |
| Categorias e centros | Classificação de receitas e despesas |
| Contatos | Fornecedores e prestadores |
| Planejamento e controle | Valor planejado comparado ao realizado |
| Meus investimentos | Aportes, resgates, saldos mensais e rendimento |
| Relatórios | Agrupado, extrato, receitas e despesas e demonstrativo (DFC), em tela, PDF e Excel |

### Reparos, auditoria e configurações
- **Reparos:** serviços, materiais, profissionais, custos e fotos ou vídeos de antes e depois.
- **Auditoria:** conferência de IPTU, ROI por imóvel e histórico de quem alterou o quê.
- **Configurações:** backup e restauração por empresa, transferência de cadastros, modelos de IA e Open Finance.

### Assistente de IA
Chat presente em todas as telas do painel. A pessoa pergunta, digitando ou falando, e recebe a resposta com tabelas e gráficos. Ele **só consulta**: não cadastra, altera nem exclui. Respeita as permissões de quem pergunta e precisa ser habilitado em cada empresa.

O mesmo assistente atende pelo **WhatsApp**: cada pessoa conecta o próprio número por QR Code e pergunta na conversa consigo mesma.

### Vitrine pública
Site aberto, sem login, com os imóveis disponíveis para alugar ou comprar e formulário de contato.

## Tecnologias

| Área | Ferramentas |
|---|---|
| Aplicação | Next.js 16 (App Router), React 19, TypeScript 5 |
| Interface | Tailwind CSS 4, Framer Motion, ECharts, Leaflet |
| Dados | PostgreSQL 16 com Prisma 7; MongoDB 8 para os logs de auditoria |
| Arquivos | MinIO (compatível com S3) |
| Validação | Zod |
| Testes | Vitest, PGlite (PostgreSQL em memória) e Playwright |
| Infraestrutura | Docker Compose, Traefik, GitHub Actions |

**Serviços externos, todos opcionais:** DeepSeek e outros provedores de modelos (assistente), Pluggy (Open Finance), Evolution API (WhatsApp), Geoapify (localização de endereços) e CARTO (mapas).

## Arquitetura

```mermaid
flowchart LR
  U[Navegador] --> N[Nairim<br/>Next.js]
  W[WhatsApp] <--> E[Evolution API]
  E <--> N
  N --> C[(Banco central<br/>login, usuários, permissões)]
  N --> D[(Um banco por empresa<br/>dados de negócio)]
  N --> M[MinIO<br/>arquivos]
  C & D --> K[Worker de logs]
  K --> G[(MongoDB<br/>auditoria)]
  G --> N
  N --> X[IA, Open Finance<br/>e mapas]
```

O código é dividido em camadas, e cada uma só depende das mais internas:

```
tela (app) → server/actions ou server/queries → infra/factories → core/use-cases
                                                                       ↓
                        infra/repositories (Prisma)  implementa  core/repositories
```

`core/` guarda as regras de negócio e não conhece Next.js, Prisma nem a camada `infra/`.

### Pastas
```
src/
├── app/           Rotas: vitrine, login, dashboard/ e api/
├── components/    Componentes React
├── contexts/      Estado global (sessão, tema, permissões, filtros, avisos)
├── hooks/         Hooks React
├── server/        actions/ (escrita), queries/ (leitura) e services/
├── core/          Regras de negócio: entities/, use-cases/, repositories/, ai/, whatsapp/
├── infra/         Banco, autenticação, arquivos, IA, Open Finance, WhatsApp
├── shared/        Validadores, dados e utilitários de todas as camadas
├── lib/           Relatórios em PDF e Excel e apoio às telas
├── generated/     Cliente do Prisma (gerado; não edite)
└── middleware.ts  Proteção das rotas e endereço por empresa
prisma/            Schema, migrations e estrutura do banco de cada empresa
worker/logs/       Leva os logs de auditoria do PostgreSQL para o MongoDB
docker/evolution/  Imagem ajustada da Evolution API
scripts/           Manutenção, backup, dados fictícios e testes de interface
docs/              Documentação por módulo
```

### Conceitos importantes
- **Um banco por empresa.** Login, usuários e permissões ficam no banco central; o restante, no banco da empresa. O `prisma` usado no código escolhe o banco sozinho, pela empresa da sessão. [Como funciona](docs/plataforma/bancos-por-empresa/_index.md)
- **Permissões no servidor.** Toda escrita passa por `withPermission`, que confere empresa, grupo e ação.
- **Auditoria automática.** Gatilhos do PostgreSQL registram cada alteração na mesma transação. [Detalhes](docs/auditoria/logs/_index.md)
- **Endereço por empresa.** `/<empresa>/dashboard` abre o painel e `/<empresa>/login` mostra o login com a marca dela.

## Como rodar na sua máquina

**Você precisa de:** Node.js 20 ou mais novo, Docker e um terminal Bash (no Windows, use o Git Bash).

> Use sempre um banco local. Não aponte o `.env` da sua máquina para um servidor com dados reais.

**1. Instale as dependências**
```bash
git clone https://github.com/Nairim-holding/front-nairim-v2.git
cd front-nairim-v2
npm ci
```

**2. Suba um PostgreSQL local**
```bash
docker run -d --name nairim-local \
  -e POSTGRES_USER=nairim -e POSTGRES_PASSWORD=local -e POSTGRES_DB=nairim_test2_db \
  -p 127.0.0.1:5432:5432 postgres:16-alpine
```
Mantenha o nome `nairim_test2_db`: o passo 5 só aceita esse banco. Se a porta 5432 estiver ocupada, troque a primeira (`127.0.0.1:5433:5432`) e use a mesma na `DATABASE_URL`.

**3. Crie o arquivo `.env`** na raiz do projeto
```bash
DATABASE_URL=postgresql://nairim:local@127.0.0.1:5432/nairim_test2_db
JWT_SECRET=troque-por-um-texto-longo-e-aleatorio
```
Essas duas são as únicas obrigatórias. As demais ligam recursos opcionais ([Configuração](#configuração)).

**4. Crie as tabelas**
```bash
# Estrutura base
docker exec -i nairim-local psql -U nairim -d nairim_test2_db -q -1 -v ON_ERROR_STOP=1 \
  < prisma/company-database.sql

# Marca como aplicadas as migrations que a estrutura base já contém (leva cerca de 2 minutos)
for m in $(sed -n 's/^-- migration: //p' prisma/company-database.sql | tr -d '\r'); do
  npx prisma migrate resolve --applied "$m"
done

# Aplica as migrations mais novas
npx prisma migrate deploy
npx prisma generate
```
Em banco vazio, `prisma migrate deploy` sozinho falha, porque o histórico antigo de migrations é incompleto. O `migrate resolve` acima serve **só** para criar um banco local novo; nunca use em banco com dados.

**5. Preencha com dados fictícios**
```bash
node --env-file=.env scripts/seed-test2.mjs
```
O script cria a empresa `nairim`, imóveis, contratos, lançamentos e um administrador. O e-mail e a senha aparecem **uma única vez** no terminal: guarde-os.

**6. Inicie**
```bash
npm run dev
```
Abra <http://localhost:3000/login> e entre com o usuário do passo 5.

Sem MinIO, o envio de arquivos não funciona. Sem MongoDB, a tela de Logs não mostra o histórico.

## Configuração

As variáveis ficam no `.env`, que não vai para o Git. O modelo é o [`.env.example`](.env.example) e a explicação de cada uma está no [`ENV.md`](ENV.md).

| Recurso | Variáveis principais |
|---|---|
| Básico (obrigatório) | `DATABASE_URL`, `JWT_SECRET` |
| Arquivos | `MINIO_ENDPOINT`, `MINIO_PUBLIC_URL`, `MINIO_ACCESS_KEY`, `MINIO_SECRET_KEY` |
| Logs de auditoria | `MONGODB_LOGS_URI`, `MONGODB_LOGS_DATABASE` |
| Assistente de IA | `AI_CHAT_ENABLED`, `AI_DATABASE_URL`, `AI_CACHE_KEY_SECRET`, `AI_KEYS_ENCRYPTION_KEY`, `DEEPSEEK_API_KEY` |
| WhatsApp | `WHATSAPP_AGENT_ENABLED`, `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`, `WHATSAPP_WEBHOOK_BASE_URL` |
| Open Finance | `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET`, `PLUGGY_OAUTH_REDIRECT_URL` |
| Mapas | `GEOAPIFY_API_KEY`, `NEXT_PUBLIC_CARTO_API_KEY` |
| Rotinas agendadas | `CRON_SECRET` |

As variáveis `NEXT_PUBLIC_*` são gravadas no build e ficam visíveis no navegador. Nunca coloque segredos nelas.

Para ligar os recursos opcionais: [assistente de IA](docs/plataforma/assistente-ia/operacao.md) · [WhatsApp](docs/plataforma/assistente-ia/whatsapp.md#ativação) · [Open Finance](docs/financeiro/instituicoes-financeiras/open-finance.md) · [logs de auditoria](docs/auditoria/logs/operacao.md).

### Rotinas agendadas
Um agendador externo chama estas rotas com o cabeçalho `Authorization: Bearer <CRON_SECRET>`:

| Rota | O que faz |
|---|---|
| `/api/cron/adjustment-indexes` | Atualiza os índices de reajuste pelo Banco Central |
| `/api/cron/ai-retention` | Apaga conversas vencidas do assistente. Uma vez por dia |

## Comandos

| Comando | O que faz |
|---|---|
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` | Build de produção |
| `npm start` | Executa o build |
| `npx tsc --noEmit` | Confere os tipos |
| `npm run lint` | Análise do código. Já existem avisos antigos; não aumente |
| `npm test` | Todos os testes |
| `npm run test:security` | Testes de sessão, permissão e isolamento entre empresas |
| `npm run db:push-check` | Mostra as diferenças entre o schema e o banco, sem alterar nada |
| `npm run generate:table-models` | Atualiza o catálogo usado na transferência de tabelas |
| `npm run logs:up` | Sobe o MongoDB e o worker de logs |

## Banco de dados

- **Mudança de estrutura** é sempre uma migration escrita à mão em `prisma/migrations/<data>_<nome>/migration.sql`.
- **Não use** `prisma db push`, `migrate dev` nem `migrate reset`. Eles não preservam gatilhos e regras que só existem nas migrations.
- **Tabela nova de negócio** precisa do gatilho de auditoria, da trava de banco por empresa e de entrar em `TENANT_MODELS`.
- **Depois de alterar o schema,** rode `npx prisma generate` e `npm run generate:table-models`.
- **Bancos das empresas** recebem as migrations sozinhos no deploy. O banco central, não.

Para ver, mover ou devolver o banco de uma empresa, use `scripts/company-databases.mjs`: [operação](docs/plataforma/bancos-por-empresa/operacao.md).

## Testes

- **Unidade e integração:** arquivos `*.test.ts` ao lado do código. Os de integração usam um PostgreSQL em memória e não dependem do seu banco.
- **Bancos por empresa:** precisam de um PostgreSQL descartável em `COMPANY_DATABASE_TEST_URL`. Sem ele são pulados na sua máquina; no GitHub rodam sempre.
- **Interface:** cenários com Playwright, como `npm run test:roi-ui` e `npm run test:investments-ui`. Usam sessão simulada e não tocam em banco.

No Windows, rode `npm test` pelo PowerShell com a pasta aberta como `C:\` (letra maiúscula). Com `c:\`, os testes falham ao carregar.

## Publicação

| Branch | Destino |
|---|---|
| `main` | Nairim: produção e teste |
| `iholding` | iHolding, instalação independente com a própria configuração |

Um push em qualquer uma delas valida o código (tipos, testes e build), cria as imagens Docker e **publica em produção automaticamente**.

> **Atenção:** na `main`, o deploy não aplica as migrations do banco central. Faça backup e aplique-as **antes** do push.

Os bancos, os arquivos e a configuração têm backup diário, com teste de restauração.

[Ambientes e deploy](docs/plataforma/ambientes/_index.md) · [Backups e recuperação](docs/plataforma/backups/_index.md)

## Segurança e privacidade

- Sessão com prazo, conferida a cada acesso: conta, grupo e horário permitido.
- Dados de negócio separados em um banco por empresa.
- Arquivos em armazenamento privado, entregues só a quem tem permissão.
- Assistente de IA com acesso somente leitura ao banco. Nomes cadastrados são trocados por códigos antes de ir ao provedor.
- No WhatsApp, só é lida a conversa da pessoa com ela mesma; as demais são descartadas sem abrir.

Este repositório é público. **Nunca** inclua senhas, chaves, endereços de servidores ou dados de clientes em código, documentação, issues ou commits. Se encontrar uma falha de segurança, avise a equipe em particular, sem abrir issue.

## Documentação

| Onde | Conteúdo |
|---|---|
| [`docs/README.md`](docs/README.md) | Índice por módulo, na ordem do menu |
| [`ENV.md`](ENV.md) | Variáveis de ambiente |
| [`AGENTS.md`](AGENTS.md) | Regras do projeto para pessoas e agentes de IA |
| [Estrutura do projeto](.agents/skills/nairim-project-structure/SKILL.md) | Camadas, padrões e passo a passo de um módulo novo |

---

Desenvolvido para a Nairim Holding. O repositório não tem licença de uso publicada.
