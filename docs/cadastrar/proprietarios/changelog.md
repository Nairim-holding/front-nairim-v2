# Proprietários — Histórico

Atualize aqui a cada alteração no módulo. Mais recente primeiro.

### 2026-12-21 — Seleção múltipla no filtro (correções 59)
- **Arquivos** — `src/infra/repositories/prisma-owners-repository.ts` e `src/components/filters/DynamicFilterModal`.
- **Razão** — consultar várias opções de nomes, dados cadastrais, endereços e contatos na mesma lista.
- **Impacto** — alternativas do mesmo campo são combinadas por OU. Texto digitado sem escolha continua fazendo busca parcial.

### 2026-10-17 — Cadastros rápidos
- Proprietário digitável no cadastro de imóveis (permissão `create` em proprietários).

### 2026-10-30 — Documentação inicial
- **Arquivos:** esta pasta. **Razão:** economizar leitura de código em futuras sessões.
