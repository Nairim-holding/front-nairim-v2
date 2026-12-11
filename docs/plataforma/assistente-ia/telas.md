# Interface

- **Botão** (`ChatLauncher`): canto inferior direito, montado no `DashboardShell`. Com ele visível, o conteúdo ganha folga no rodapé; com o Resumo de Lançamentos aberto, o botão se desloca (`globals.css`, bloco "Assistente de IA").
- **Painel** (`ChatPanel`): balão não modal no computador; abaixo de 640 px, tela cheia com foco preso e campo fixo embaixo. Esc fecha e devolve o foco ao botão. A conversa sobrevive a fechar o painel, não a recarregar a página.
- **Sem opt-in:** o administrador vê os termos (`TermsGate`); os demais não veem o botão.
- **Cabeçalho:** nova conversa, apagar minhas conversas, desativar (admin), fechar.
- **Mensagens:** tabelas e indicadores (`DataBlockView`) com a fonte e "Abrir no Nairim"; texto em markdown mínimo (`MessageContent`).
- **Estados:** vazio com sugestões, consultando, erro com "Tentar de novo", não encontrado, não verificado, interrompido, limite atingido.

## Tema
Só tokens semânticos (o teste `components/chat/theme.test.ts` barra cor fixa). Texto sempre em `text-content*`: o branco sobre a cor de marca padrão não passa em contraste para texto pequeno, então a marca fica em ícones, bordas e sublinhados.

## Teste visual
`node scripts/test-ai-chat-ui.mjs` (depois de `npm run build`): monta os componentes reais com respostas simuladas, em desktop, celular e modo escuro. Não usa banco nem a DeepSeek.
