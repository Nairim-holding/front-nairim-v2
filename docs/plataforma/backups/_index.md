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

## Cópia externa (Bunny Storage)
Quando o backup termina bem, `scripts/backup/externo.sh` envia a cópia do dia para o Bunny, criptografada, com uma pasta para cada sistema: `nairim/<data>-nairim.tar.gpg` e `iholding/<data>-iholding.tar.gpg`. A cópia da VPS continua igual. O envio confere tamanho e SHA-256, e a validade é a mesma: 14 dias e 6 meses.

**A chave:** `scripts/backup/chave-publica.asc` só tranca. A que abre fica com o responsável, fora da VPS, do Bunny e deste repositório. **Sem ela, as cópias externas não abrem.** Para trocar, gere outro par e substitua a pública; guarde a antiga enquanto houver cópias feitas com ela.

**Configuração:** `/etc/nairim-backup/bunny.env`, só do `root` (`chmod 600`). Sem o arquivo, o envio não acontece e o backup local segue normal.

| Variável | Valor |
|---|---|
| `BUNNY_ENDPOINT` | Endereço da região da zona, com `https://` |
| `BUNNY_ZONE` | Nome da Storage Zone |
| `BUNNY_PASSWORD` | Senha de escrita da zona (não é a chave da conta) |

```bash
bash scripts/backup/externo.sh status     # último envio e o que está no Bunny
systemctl start nairim-backup-externo     # enviar agora a última cópia
journalctl -u nairim-backup-externo -n 50
```

Abrir uma cópia externa, em um computador com a chave privada:
```bash
gpg --import chave-privada-backup.asc
gpg --decrypt DATA-nairim.tar.gpg | tar -xf -
```
A pasta tem a mesma estrutura da cópia local e serve no `restore` abaixo.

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
cp scripts/backup/nairim-backup{.service,.timer,-externo.service} /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now nairim-backup.timer
```

## Limites
- Quem invadir a VPS não lê as cópias do Bunny, mas consegue apagá-las: a senha de escrita também exclui.
- Não há aviso automático de falha: confira com `status` dos dois scripts.
- O que for gravado depois das 03:30 só entra na cópia do dia seguinte.

## Histórico
### 2026-12-23 — Cópia externa
Perder a VPS perdia também os backups. Pedido do cliente: manter a cópia local e enviar outra, criptografada, para o Bunny.

### 2026-12-23 — Criação
Pedido do cliente: com um banco por empresa, o backup precisava ser automático e cobrir todos os bancos.
