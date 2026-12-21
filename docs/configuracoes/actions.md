# Configurações — Server Actions

Retornam `ActionResult<T>` (`{ ok: true, data } | { ok: false, error, status }`) via `runAction`.

| Função | Retorno | Permissão | Validação | Descrição |
|---|---|---|---|---|
| `getAiModelsAction()` | modelos e escolha atual | settings:view + ai-assistant:view | sessão | Só SUPER_ADMIN recebe o consumo da empresa. |
| `chooseAiModelAction(id)` | null | settings:view + ai-assistant:view | profileId | Escolha pessoal na empresa atual. |
| `registerAiModelAction(input)` | null | SUPER_ADMIN | registration | Valida com a DeepSeek e cadastra o modelo. |
| `removeAiModelAction(id)` | null | SUPER_ADMIN | UUID | Remove o cadastro e as preferências associadas. |
| `getDeepSeekBalanceAction(id)` | saldo por moeda | SUPER_ADMIN | profileId | Consulta a conta da credencial selecionada. |
| `exportBackupAction()` | — | sessão (superAdmin) | — |  |
| `restoreBackupAction(input: { backupJson: string; confirmationName: string; })` | — | sessão (superAdmin) | — |  |
| `listAutoBackupsAction()` | — | sessão (superAdmin) | — |  |
| `downloadAutoBackupAction(filename: string,)` | — | sessão (superAdmin) | — |  |
| `exportTableDataAction(key: string, scope: 'current' / 'all' = 'current')` | — | herdada da query | — |  |
| `previewTableImportAction(key: string, form: FormData)` | — | herdada da query | — |  |
| `importTableDataAction(key: string, form: FormData)` | — | herdada da query | — |  |
| `previewCompanyDataDeletionAction(input: unknown)` | — | herdada da query | — |  |
| `deleteCompanyDataAction(input: unknown)` | — | herdada da query | — |  |
| `logStorageStatusAction()` | — | audit-logs:view | — |  |
| `previewLogPurgeAction(input: unknown)` | — | audit-logs:delete | logSelectionSchema |  |
| `purgeLogsAction(input: unknown)` | — | audit-logs:delete | — |  |
