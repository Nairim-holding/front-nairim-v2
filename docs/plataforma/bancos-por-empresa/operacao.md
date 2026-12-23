# Bancos por empresa — Operação

Os comandos usam a `DATABASE_URL` do ambiente. Na VPS, dentro do container do sistema:

```bash
docker exec front-nairim-app node scripts/company-databases.mjs status
```

Teste e homologação: troque o container por `front-nairim-app-test` ou `front-nairim-app-homolog`. Local: `node --env-file=.env scripts/company-databases.mjs status`.

| Comando | O que faz |
|---|---|
| `status` | Mostra onde estão os dados de cada empresa, o tamanho e as migrations pendentes |
| `migrate` | Prepara o banco central e atualiza os bancos das empresas. O deploy já roda |
| `move <slug>` ou `move --all` | Leva empresas do banco central para um banco próprio |
| `return <slug>` | Volta uma empresa para o banco central |
| `purge <slug> --confirm` | Apaga do banco central a cópia antiga de quem já mudou |
| `drop <banco> --confirm` | Apaga um banco de empresa que ninguém usa mais |

`move`, `return` e `purge` exigem que o usuário de `DATABASE_URL` seja superusuário. Criar empresa exige permissão para criar bancos. O usuário criado pelo compose tem as duas.

## Mover as empresas que já existem
1. Faça o [backup](#backup).
2. Publique a versão e confira: `status` deve listar todas em "banco central".
3. Mova uma empresa pequena: `move <slug>`. Entre nela, consulte e salve um cadastro.
4. Mova as demais: `move --all`.
5. Confira com `status`: todas em "banco próprio", sem migrations pendentes.
6. Dias depois, com tudo em ordem e novo backup, apague as cópias antigas: `purge <slug> --confirm`, uma empresa por vez.

Durante a mudança de uma empresa (segundos, conforme o volume) dá para consultar, mas salvar nela mostra um aviso para tentar de novo. As outras empresas não são afetadas.

O botão **Criar banco próprio**, em Cadastrar > Empresa > Visualizar, faz o mesmo que o `move`.

## Desfazer
`return <slug>` traz os dados atuais de volta para o banco central, com a mesma conferência, inclusive depois do `purge`. O banco da empresa fica travado, como cópia de segurança, até um `drop`.

## Deploy
O passo final de `.github/workflows/deploy.yml` roda `migrate` nos três ambientes. Na primeira vez ele aplica no banco central a migration `20261223000000_company_databases`, que só cria a tabela do registro e as travas. Repetir não tem efeito.

Demais migrations: aplique no banco central antes do push, como sempre. Os bancos das empresas recebem sozinhos.

Se o passo falhar, o sistema continua no ar com os dados onde estão. Corrija a causa e rode `migrate` à mão. A causa mais comum é uma tabela ocupada por mais de 10 segundos.

## Backup
O [backup automático](../backups/_index.md) já copia todos os bancos, todo dia. O que segue é o procedimento manual.

Copiar só o banco central **não basta**. Este laço cobre o central e todas as empresas, um arquivo por banco:

```bash
mkdir -p backups
for db in $(docker exec nairim-postgres psql -U nairim -d nairim_db -Atc \
  'SELECT current_database() UNION ALL SELECT database_name FROM "CompanyDatabase"'); do
  docker exec nairim-postgres pg_dump -U nairim -Fc "$db" > "backups/$db-$(date +%F).dump"
done
```

Restaurar só uma empresa, sem tocar nas outras (pare o uso dela antes):

```bash
docker exec -i nairim-postgres pg_restore -U nairim -d NOME_DO_BANCO \
  --clean --if-exists --single-transaction < backups/ARQUIVO.dump
```

O backup em JSON da tela Configurações continua igual, por empresa.

## Limites
- **Conexões:** cada processo usa até `COMPANY_DATABASE_POOL_MAX` (5) por empresa em uso ao mesmo tempo e solta as paradas em 5 segundos. O PostgreSQL aceita 100 por padrão. Com muitas empresas simultâneas, aumente `max_connections` ou reduza a variável.
- **Espaço:** um banco vazio ocupa cerca de 12 MB.
- **Servidor:** os bancos ficam no mesmo PostgreSQL. A separação é de dados, não de máquina.

## O que acompanha sozinho
- **Logs:** a transferência para o MongoDB visita o banco central e o de cada empresa.
- **Assistente de IA:** o usuário somente leitura recebe acesso a cada banco novo, e o limite de conexões dele sobe para 20.
- **`npm run audit:lease-cancellations`** e `scripts/consolidate-agency-suppliers.mjs` leem cada empresa no banco dela.

`scripts/seed-test2.mjs` grava no banco central: rode antes de mover a empresa de demonstração. Depois disso a trava recusa e nada é gravado.

## Problemas
| Sintoma | O que fazer |
|---|---|
| "Os dados desta empresa estão sendo movidos..." por mais de um minuto | Rode `status`. Se aparecer "mudança em andamento" sem ninguém movendo, a próxima tentativa de salvar desfaz a cópia |
| `status` mostra tamanho "NÃO EXISTE" | O banco registrado foi apagado por fora. Crie um vazio com o mesmo nome (`createdb`) e restaure o backup nele |
| `status` lista "Bancos sem empresa" | Sobra de um `return`. Confira e use `drop` |
| Log `[company-database] ... sem empresa no contexto` | Uma rotina leu sem abrir a empresa. Ver item 2 do [_index.md](_index.md) |
