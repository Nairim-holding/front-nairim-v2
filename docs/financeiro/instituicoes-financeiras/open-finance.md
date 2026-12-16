# Open Finance da Pluggy

1. Crie uma aplicação de **Dados** na Pluggy e habilite os conectores brasileiros de **Open Finance** PF e PJ com os produtos Contas e Transações. Configure o domínio do Nairim entre os domínios permitidos do widget, se a aplicação usar essa restrição. Solicite à Pluggy a aprovação para contas reais e a configuração do **Auto-sync** na aplicação. [Conectores Open Finance](https://v2.docs.pluggy.ai/en/docs/open-finance/overview) · [Auto-sync](https://docs.pluggy.ai/en/docs/connections/item#auto-sync)
2. Configure `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET` e `PLUGGY_OAUTH_REDIRECT_URL` no ambiente do servidor. A URL de retorno deve ser pública, usar HTTPS e apontar para `/dashboard/instituicoes-financeiras?openFinance=1`. [Variáveis de ambiente](../../../ENV.md) · [Retorno OAuth](https://docs.pluggy.ai/en/docs/connect-widget/oauth-support)
3. Aplique a migration `20261130000000_open_finance_connection` seguindo o procedimento do ambiente.
4. Em **Financeiro → Instituições Financeiras → Open Finance**, escolha PF ou PJ, autorize no seu banco e selecione uma das contas compartilhadas. Se o navegador for fechado antes de registrar o vínculo, use **Retomar com o código da autorização** e informe o `itemId` da conexão criada no Dashboard da Pluggy. O código só é aceito para a mesma autorização iniciada na empresa.
5. Em **Financeiro → Lançamentos → Extrato bancário**, o Nairim exibe os movimentos efetivados. A Pluggy atualiza a origem em segundo plano. O Nairim consulta a versão mais recente quando o extrato é aberto e reaproveita páginas por até 15 minutos em memória para reduzir chamadas repetidas. [Atualização da Pluggy](https://docs.pluggy.ai/en/docs/connections/item)

## Permissões e dados

- Quem pode editar `financial-institutions` pode conectar, vincular e desconectar a conta. Quem pode ver `financial-transactions` pode consultar o extrato.
- `OpenFinanceConnection.company_id` é único. O banco guarda o vínculo e a auditoria guarda alterações do vínculo. O extrato exibe data, descrição e valor a partir da API.
- No perfil PJ o fluxo pede o CPF de quem representa a empresa e o CNPJ. Se abrir o login de pessoa física do banco, confira o perfil mostrado na tela.
- O perfil PF ou PJ pode ser trocado enquanto não há autorização na Pluggy. Depois disso é preciso desconectar.
- **Desconectar** encerra a conexão na Pluggy e libera a empresa para vincular outra conta. Desconecte antes de encerrar a integração ou substituir as credenciais da aplicação Pluggy.
