# Backups automáticos

Todo dia, às 03:30, a VPS copia os dados do Nairim e da iHolding e **testa** se a cópia restaura. O script é `scripts/backup/backup.sh`; o agendamento é o timer `nairim-backup.timer` do systemd.

## O que entra
| Dado | Como |
|---|---|
| PostgreSQL | Um arquivo `.dump` por banco. Os bancos são descobertos na hora: **empresa nova entra sozinha**. Se faltar o de alguma empresa registrada em `CompanyDatabase`, o backup falha |
| Usuários e senhas do PostgreSQL | `usuarios.sql` |
| Logs (MongoDB) | `logs-mongodb.archive.gz` |
| Arquivos enviados (MinIO) | `arquivos/`. O que não mudou é hardlink da cópia anterior e não ocupa espaço de novo |
| Configuração | `configuracao.env`. Sem ela, as chaves cifradas no banco (IA, WhatsApp) não abrem |

Ficam em `/var/backups/nairim-iholding/<data>/<sistema>/`, acessíveis só ao `root`. São guardados os 14 últimos dias e a primeira cópia de cada um dos 6 últimos meses.

## Teste de restauração
Cada arquivo é restaurado em um PostgreSQL descartável, sem rede, e as tabelas são conferidas. Só depois a cópia é publicada e as vencidas são apagadas. Se algo falhar, as cópias anteriores ficam como estão.

## Comandos (na VPS)
```bash
cd /var/www/front-nairim-v2
bash scripts/backup/backup.sh status      # último resultado e cópias guardadas
systemctl start nairim-backup             # fazer um backup agora
journalctl -u nairim-backup -n 50         # detalhes da última execução
systemctl list-timers nairim-backup.timer # próxima execução
```

## Recuperar uma empresa
1. Restaure em um banco **novo**. Os que estão em uso não são tocados:
   ```bash
   bash scripts/backup/backup.sh restore \
     /var/backups/nairim-iholding/DATA/nairim/postgres/nairim-postgres/NOME_DO_BANCO.dump recuperado_empresa
   ```
2. Confira os dados em `recuperado_empresa`.
3. Para recuperar poucos registros, copie-os para o banco em uso. Para trocar o banco inteiro, siga [operação dos bancos por empresa](../bancos-por-empresa/operacao.md#backup).

As outras empresas seguem funcionando durante todo o processo.

## Instalação do agendamento
```bash
cp scripts/backup/nairim-backup.{service,timer} /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now nairim-backup.timer
```

## Limites
- As cópias ficam **na mesma VPS**. Perder o servidor perde as duas coisas; até existir uma cópia externa, a proteção para esse caso é o backup semanal da hospedagem.
- Não há aviso automático de falha: confira com `status`.
- O que for gravado depois das 03:30 só entra na cópia do dia seguinte.

## Histórico
### 2026-12-23 — Criação
Pedido do cliente: com um banco por empresa, o backup precisava ser automático e cobrir todos os bancos.
