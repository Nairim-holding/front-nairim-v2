# Inquilinos — Histórico

Atualize aqui a cada alteração no módulo. Mais recente primeiro.

### 2026-12-21 — Seleção múltipla no filtro (correções 59)
- **Arquivos** — `src/infra/repositories/prisma-tenants-repository.ts` e `src/components/filters/DynamicFilterModal`.
- **Razão** — consultar várias opções de nomes, dados cadastrais, cidades, estados e contatos na mesma lista.
- **Impacto** — alternativas do mesmo campo são combinadas por OU. Texto digitado sem escolha continua fazendo busca parcial.

### 2026-10-17 — Cadastros rápidos
- Inquilino digitável no cadastro e na edição de locações; mensagens de validação em português.

### 2026-10-30 — Documentação inicial
- **Arquivos:** esta pasta. **Razão:** economizar leitura de código em futuras sessões.
