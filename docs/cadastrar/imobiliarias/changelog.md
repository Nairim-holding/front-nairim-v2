# Imobiliárias — Histórico

Atualize aqui a cada alteração no módulo. Mais recente primeiro.

### 2026-12-21 — Seleção múltipla no filtro (correções 59)
- **Arquivos** — `src/infra/repositories/prisma-agencies-repository.ts` e `src/components/filters/DynamicFilterModal`.
- **Razão** — consultar várias opções de imobiliárias, endereços e contatos na mesma lista.
- **Impacto** — alternativas do mesmo campo são combinadas por OU. Texto digitado sem escolha continua fazendo busca parcial.

### 2026-10-19 — Correções 50
- Gravação de `commission_percentage` na criação e edição; leitura retorna o percentual salvo, inclusive 0%.

### 2026-10-17 — Vínculos financeiros
- Categoria, subcategoria e % de comissão obrigatórios; cadastro rápido de imobiliária no imóvel.

### 2026-09-03 — Consolidação de contatos
- Resolução do espelho AG por CNPJ, serializada por imobiliária; script de consolidação com prévia, `--apply` transacional, sem referências remanescentes ao duplicado.

### 2026-10-30 — Documentação inicial
- **Arquivos:** esta pasta. **Razão:** economizar leitura de código em futuras sessões.
