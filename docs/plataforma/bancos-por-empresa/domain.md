# Bancos por empresa — Como funciona

## O que fica em cada banco
| Banco | Conteúdo |
|---|---|
| Central (`DATABASE_URL`) | `Company`, `CompanyBranding`, `CompanyDatabase`, `User`, `UserGroup`, `UserGroupPermission`, `UserAccessSchedule`, `WhatsappConnection` (lista em `CENTRAL_MODELS`). Também os dados das empresas que ainda não mudaram |
| Da empresa (`<central>_<slug>_<início do id>`) | Todo o resto, com a mesma estrutura. De empresa e usuário há só uma cópia mínima, sem senha, para as chaves estrangeiras e a auditoria |

O nome do banco não muda quando o slug é editado.

## `CompanyDatabase`
- `company_id` (chave), `database_name` (único), `status` (`MIGRATING` ou `ACTIVE`), `created_at`, `activated_at`.
- Só `ACTIVE` muda o destino das leituras e escritas. `MIGRATING` é uma cópia em andamento: a leitura segue no central e a escrita fica travada.
- Cada processo guarda o registro em memória por 5 segundos.

## Escolha do banco (`routed-prisma.ts`)
- **Models do central:** sempre no central.
- **Demais models, `$transaction` e SQL direto:** no banco da empresa do contexto (`runWithTenant`).
- **Leitura consolidada** (`runWithReportingCompanies`): roda em cada banco envolvido e junta o resultado (`merge-reads.ts`), com a mesma ordenação do PostgreSQL. Não suporta `_avg`, `cursor`, ordenação por campo de outra tabela nem `count` com `take`: lança erro em vez de devolver número errado.
- **Dentro da transação de uma empresa,** ler usuário ou empresa vai ao central; gravar é erro (`use runOnCentralDatabase`), porque não teria como ser desfeito junto.
- **Assistente de IA:** mesma escolha, com o usuário somente leitura (`src/infra/ai/ai-readonly-prisma.ts`).

## Empresa nova
O banco é criado antes do cadastro. Se a criação falhar, nada é cadastrado e a tela mostra o erro. Se o cadastro falhar, o banco é apagado. Vale para o formulário e para a importação de empresas por JSON.

Com `COMPANY_DATABASES_ENABLED=false`, a empresa nova fica no banco central. As que já têm banco próprio continuam nele.

## Empresa antiga (mover)
1. Cria o banco e registra `MIGRATING`: a partir daí o banco central recusa escrita nos dados daquela empresa.
2. Espera as transações que já estavam abertas terminarem (até 60 s).
3. Copia tudo e confere quantidade, conteúdo e vínculos de cada tabela.
4. Registra `ACTIVE`. Qualquer falha antes disso desfaz tudo, e a empresa continua onde estava.

A cópia antiga fica parada no central até alguém rodar `purge`. Se o processo morrer no meio, a próxima operação ou escrita desfaz a cópia.

Um registro de outra empresa que esta cite (vínculo cruzado antigo) é copiado junto, com aviso.

## Trava de escrita
O trigger `nairim_company_database_guard`, em todas as tabelas de negócio, recusa no banco central qualquer escrita nos dados de quem já mudou. É o que impede um processo desatualizado, um script ou uma versão antiga de gravar na cópia parada. O sistema traduz a recusa em erro 503, relê o registro e a tentativa seguinte funciona.

## Usuários e empresas nos bancos das empresas
Antes de gravar no banco de uma empresa, o sistema leva para lá as cópias mínimas que faltarem (`identity-sync.ts`). Sem mudança em usuário ou empresa, é só uma consulta em memória.

## Estrutura
- `prisma/company-database.sql` é a estrutura inicial e **não muda mais**. Mudança de estrutura é sempre uma migration normal.
- O banco de uma empresa recebe as migrations que faltam no deploy e, por segurança, no primeiro uso de cada processo.
- O banco central segue o caminho de sempre: aplique a migration **antes** do push.

## Erros
| Classe | Mensagem | Quando |
|---|---|---|
| UnavailableError (503) | Não foi possível criar o banco de dados da empresa. Nada foi cadastrado... | Servidor sem espaço, permissão ou conexão |
| UnavailableError (503) | Os dados desta empresa estão sendo movidos para outro banco de dados... | Escrita durante a mudança |
| ConflictError | ... já usa o banco ... | Mover duas vezes |
| ConflictError | Já existe uma operação de banco em andamento para esta empresa. | Duas operações ao mesmo tempo |
| ConflictError | O banco central está desatualizado. Aplique as migrations nele antes... | Mover com migration pendente no central |
| ConflictError | Há transação aberta há mais de 60s no banco... | Transação esquecida aberta; a mensagem traz o processo |

## Testes
`src/infra/company-databases/__tests__/`: `routing.test.ts` e `structure.test.ts` rodam em qualquer máquina. `engine.integration.test.ts` e `routing.integration.test.ts` precisam de um PostgreSQL descartável em `COMPANY_DATABASE_TEST_URL` (instruções em `lab.ts`); sem a variável são pulados. No GitHub Actions rodam sempre.
