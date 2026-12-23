# Open Finance da Pluggy

1. Crie uma aplicação de **Dados** na Pluggy e habilite os conectores brasileiros de **Open Finance** PF e PJ com os produtos Contas e Transações. Configure o domínio do Nairim entre os domínios permitidos do widget, se a aplicação usar essa restrição. Solicite à Pluggy a aprovação para contas reais e a configuração do **Auto-sync** na aplicação. [Conectores Open Finance](https://v2.docs.pluggy.ai/en/docs/open-finance/overview) · [Auto-sync](https://docs.pluggy.ai/en/docs/connections/item#auto-sync)
2. Configure `PLUGGY_CLIENT_ID`, `PLUGGY_CLIENT_SECRET` e `PLUGGY_OAUTH_REDIRECT_URL` no ambiente do servidor. A URL de retorno deve ser pública, usar HTTPS e apontar para `/dashboard/instituicoes-financeiras?openFinance=1`. [Variáveis de ambiente](../../../ENV.md) · [Retorno OAuth](https://docs.pluggy.ai/en/docs/connect-widget/oauth-support)
3. Aplique a migration `20261130000000_open_finance_connection` seguindo o procedimento do ambiente.
4. Em **Financeiro → Instituições Financeiras → Open Finance**, escolha PF ou PJ, autorize no seu banco e selecione uma das contas compartilhadas. Se o navegador for fechado antes de registrar o vínculo, use **Retomar com o código da autorização** e informe o `itemId` da conexão criada no Dashboard da Pluggy. O código só é aceito para a mesma autorização iniciada na empresa.
5. Em **Financeiro → Lançamentos → Open Finance**, o Nairim exibe os movimentos efetivados. A Pluggy atualiza a origem em segundo plano somente com o Auto-sync ativo (aplicação em Produção). Sem ele, use **Atualizar agora** no extrato, liberado uma vez por hora. O Nairim consulta a versão mais recente quando o extrato é aberto e reaproveita páginas por até 15 minutos em memória para reduzir chamadas repetidas. [Atualização da Pluggy](https://docs.pluggy.ai/en/docs/connections/item)

## Modo grátis ou pago

Cada empresa escolhe o modo em **Configurações → Open Finance** (administrador com edição de `settings`). A escolha fica em `OpenFinanceSettings` (migration `20261222010000_open_finance_settings`, aplicar antes do deploy). Sem escolha, vale o pago. Com uma conta conectada, é preciso desconectar antes de trocar.

- **Pago** (`bank`): conexão direta com o banco, com **Atualizar agora**. Exige aplicação da Pluggy com acesso a contas reais.
- **Grátis** (`meu-pluggy`): o titular conecta o banco em [meu.pluggy.ai](https://meu.pluggy.ai) e depois usa **Conectar pelo Meu Pluggy** no Nairim (conector 200).

Os dois modos usam as mesmas credenciais da aplicação. No modo grátis:

- O Meu Pluggy atualiza a cada 24 horas. A Pluggy recusa atualização manual, então **Atualizar agora** não aparece.
- A autorização vale um ano. Para renovar, desconecte e conecte novamente. [Autorização](https://docs.pluggy.ai/en/docs/guides/meu-pluggy-personal-use)
- A Pluggy informa que o acesso gratuito é para uso pessoal e que fins comerciais exigem plano pago. [Guia](https://passport.pluggy.ai/api-guide)

## Conciliação em Lançamentos

Aplique a migration `20261218000000_open_finance_reconciliation` antes do deploy. A coluna opcional `Transaction.open_finance_movement_id` tem índice único com `company_id`. A exclusão lógica preserva o vínculo.

1. Confira a instituição do Nairim. A tela pré-seleciona uma correspondência única pelo nome do banco. Para revisar um movimento, é preciso ver instituições financeiras e lançamentos.
2. Para movimentos em reais, o extrato indica possíveis vínculos por empresa, instituição, tipo, valor exato e data de efetivação até sete dias antes ou depois. Exclui cartões, faturas, cancelados, excluídos e registros com outro vínculo.
3. Ao abrir a revisão, o sistema compara descrições com os últimos 500 lançamentos concluídos da conta e do mesmo tipo até o dia do movimento. A DeepSeek recebe termos de um vocabulário financeiro fechado, diferenças de datas, situação, similaridade e contagens. As descrições, identificadores e nomes ficam no Nairim. A análise usa as permissões, ativação, termos e cotas do assistente. Sem IA, permanecem as sugestões locais.
4. **Vincular** exige edição. Uma pendência passa a concluída na data bancária. Um lançamento já concluído mantém as datas originais. Conclua transferências pendentes pela tela de lançamentos antes de vinculá-las.
5. **Criar e vincular** exige criação. O novo lançamento usa o valor e a efetivação do banco. Revise a descrição, data do evento, categoria, subcategoria, centro e contato. As opções respeitam os cadastros ativos e as permissões de visualização. Havendo candidatos, confirme que o movimento é distinto.
6. **Ignorar** exige edição de lançamentos e vale para movimento "Não lançado" que não terá lançamento próprio (ex.: dois tributos pagos num único DARF, já lançado pelo total). Grava `OpenFinanceIgnoredMovement` (empresa + movimento, migration `20261219000000_open_finance_ignored_movements`). O movimento ignorado não conta como "sem lançamento", não entra na busca do repasse de locação e não pode ser lançado; **Desfazer** apaga a marca.

O extrato abre no mês atual, do dia 1 ao último dia.

## Permissões e dados

- Quem pode editar `financial-institutions` pode conectar, vincular e desconectar a conta. Quem pode ver `financial-transactions` pode consultar o extrato.
- `OpenFinanceConnection.company_id` é único. O banco guarda o vínculo e a auditoria guarda alterações do vínculo. O extrato exibe data, descrição e valor a partir da API.
- No perfil PJ o fluxo pede o CPF de quem representa a empresa e o CNPJ. Se abrir o login de pessoa física do banco, confira o perfil mostrado na tela.
- O perfil PF ou PJ pode ser trocado enquanto não há autorização na Pluggy. Depois disso é preciso desconectar.
- **Desconectar** encerra a conexão na Pluggy e libera a empresa para vincular outra conta. Os lançamentos continuam, mas perdem o vínculo com o extrato, porque uma nova conexão traz outros códigos de movimento; eles voltam como "Já lançado" para vincular de novo. Movimentos ignorados precisam ser ignorados outra vez. Desconecte antes de encerrar a integração ou substituir as credenciais da aplicação Pluggy.
