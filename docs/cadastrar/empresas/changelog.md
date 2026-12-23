# Empresas — Histórico

Atualize aqui a cada alteração no módulo. Mais recente primeiro.

### 2026-12-22 — Banco de dados próprio
- **Arquivos** — `src/core/use-cases/company/crud.ts`, `src/infra/company-databases/`, `src/server/actions/company.ts`, telas de lista e visualização.
- **Razão** — separar os dados de cada empresa em um banco só dela, sem passo manual.
- **Impacto** — empresa nova já nasce com o banco. Nas antigas, o cartão "Banco de Dados" da visualização faz a mudança. Criar uma empresa leva cerca de um segundo a mais. Ver [Bancos por empresa](../../plataforma/bancos-por-empresa/_index.md).

### 2026-12-21 — Status no filtro (correções 59)
- **Arquivos** — `src/shared/validators/company.ts` e `src/components/filters/DynamicFilterModal`.
- **Razão** — aceitar as duas opções de status.
- **Impacto** — marcar Ativo e Inativo inclui as empresas inativas. A listagem continua exclusiva do superadministrador.

### 2026-10-09 — Tema
- Botão Desfazer por cor, nos dois modos; alteração só vale ao salvar a empresa.

### 2026-09-03 — Modo escuro
- Classes de tema seguem a seleção do sistema; fundos e textos usam padrões escuros quando só há cores claras; logomarca escura (ou inversão da comum) na barra lateral e no seletor de empresa.

### 2026-09-07 — Revisão de segurança
- Troca de empresa e operações globais passaram a exigir `SUPER_ADMIN` (antes qualquer usuário autenticado podia emitir token de outra empresa).

### 2026-10-30 — Documentação inicial
- **Arquivos:** esta pasta. **Razão:** economizar leitura de código em futuras sessões.
