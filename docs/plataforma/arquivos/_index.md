# Arquivos enviados

Contratos, matrículas, comprovantes, fotos e logos ficam no MinIO, que é **privado**. O navegador só recebe um arquivo pela rota `/api/files/<key>`, que confere a autorização a cada abertura.

## Quem abre o quê
| Arquivo | Quem abre |
|---|---|
| Documentos e fotos de imóvel | Usuário da empresa com permissão de ver Imóveis |
| Documentos de locação | Usuário da empresa com permissão de ver Locações |
| Anexos de lançamento | Usuário da empresa com permissão de ver Lançamentos |
| Mídias de reparo | Usuário da empresa com permissão de ver Reparos |
| Foto de usuário | O próprio, ou quem pode ver Usuários |
| Fotos (`IMAGE`) de imóveis disponíveis da empresa da vitrine | Qualquer pessoa: o site público as exibe |
| Logo, favicon e imagem de compartilhamento | Qualquer pessoa: aparecem no login |

Todo o resto é negado, inclusive arquivo excluído, de imóvel excluído, de outra empresa ou sem cadastro. Sem login a resposta é 401; com login e sem direito, 404.

## Como funciona
- **Banco:** guarda a URL do armazenamento (`MINIO_PUBLIC_URL/bucket/key`), sem mudança.
- **Leitura:** o client Prisma troca essa URL pelo endereço da rota em todo resultado (`presentFileUrls`, `src/infra/storage/file-url.ts`). As telas não precisam saber disso. Consulta com `$queryRaw` não passa pela troca: use `toFileRoute`.
- **Autorização:** `src/server/queries/file-access.ts`. **Entrega:** `src/app/api/files/[...key]/route.ts`, em streaming, com suporte a trechos (vídeo).
- **Cache:** arquivo privado nunca fica em cache (`no-store`).
- **Conteúdo perigoso:** HTML e outros tipos só baixam; SVG abre em `sandbox`.

Tipo novo de arquivo precisa de uma regra em `resolveFileAccess`; sem ela, ninguém abre.

## Histórico
### 2026-12-23 — Armazenamento privado
Antes, quem tivesse o link abria o arquivo sem login, e no Nairim a lista de arquivos era pública. Pedido do cliente (LGPD).
