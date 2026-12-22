# Interface

- **Botão** (`ChatLauncher`): canto inferior direito, montado no `DashboardShell`. Com ele visível, o conteúdo ganha folga no rodapé; com o Resumo de Lançamentos aberto, o botão se desloca (`globals.css`, bloco "Assistente de IA").
- **Ícone do WhatsApp** (`WhatsappLauncher`): logo acima do botão do assistente, com um ponto que indica se o WhatsApp da pessoa está conectado. Ver [WhatsApp](whatsapp.md).
- **Painel** (`ChatPanel`): balão não modal no computador; abaixo de 640 px, tela cheia com foco preso e campo fixo embaixo. Esc fecha e devolve o foco ao botão. A conversa sobrevive a fechar o painel, não a recarregar a página.
- **Ver termos de uso** abre o texto vigente abaixo do campo de mensagem sem apagar o rascunho nem pedir novo aceite.
- **Sem opt-in:** o administrador vê os termos (`TermsGate`); os demais não veem o botão.
- **Cabeçalho:** conversas anteriores, nova conversa, apagar minhas conversas, desativar (admin), fechar.
- **Histórico** (`HistoryList`): o ícone de relógio troca a conversa pela lista das últimas 30 conversas do usuário (título e data). Clicar reabre a conversa, com tabelas e fontes, e a próxima pergunta continua nela; a lixeira de cada linha apaga só aquela, com confirmação. Só aparece o que o próprio usuário perguntou: nada do que foi trocado com o modelo.
- **Mensagens:** tabelas e indicadores (`DataBlockView`) com a fonte e "Abrir no Nairim"; texto em markdown mínimo (`MessageContent`). Uma pergunta pode trazer várias tabelas (ex.: a ficha de um imóvel mostra valores, IPTU e contratos).
- **Gráficos** (`ChartBlockView`, carregado sob demanda): barras, rosca e meio-velocímetro em ECharts modular, com as cores do tema (claro, escuro e marca da empresa) e redesenho quando o tema muda. Rótulos em R$ abreviados no eixo e completos no tooltip; total da rosca e texto do velocímetro em HTML sobre o gráfico. A lista de valores vai para leitor de tela; respeita "reduzir movimento". Os números vêm prontos do servidor ([domínio](domain.md#gráficos-coreaichartsts)).
- **Estados:** vazio com sugestões, consultando, erro com "Tentar de novo", não encontrado, não verificado, interrompido, limite atingido.

## Voz (`ChatInput`, `useSpeechInput`, `shared/utils/speech-recognition.ts`)
- Botão de microfone (`data-ai-mic`, `aria-pressed`) ao lado do campo. Só aparece onde o navegador expõe `SpeechRecognition` ou `webkitSpeechRecognition` (Chrome e Edge; no Safari depende da versão; no Firefox não) e some enquanto a resposta chega.
- **Primeiro uso:** aviso "Antes de usar o microfone" explica que o áudio vai ao serviço de voz do navegador (Google ou Microsoft) e que o Nairim só recebe o texto. "Entendi" abre o microfone e lembra a escolha; "Agora não" fecha sem abrir.
- Ouvindo, o botão ganha a cor da marca e pulsa (sem pulsar com "reduzir movimento"); o campo mostra "Ouvindo… fale sua pergunta" e o texto aparece enquanto a pessoa fala. O que for falado entra **depois** do que já estava digitado.
- Termina sozinho quando a pessoa para de falar. Digitar, enviar ou clicar no botão encerra o ditado. Nada é enviado sem a pessoa apertar Enter ou o botão de enviar: a pergunta falada pode ser corrigida antes.
- Erros viram um aviso com o que fazer (microfone bloqueado, sem microfone, sem conexão com o serviço de voz, idioma não suportado).
- Idioma fixo `pt-BR`.

## Tema
Só tokens semânticos (o teste `components/chat/theme.test.ts` barra cor fixa). Texto sempre em `text-content*`: o branco sobre a cor de marca padrão não passa em contraste para texto pequeno, então a marca fica em ícones, bordas e sublinhados. Num mesmo elemento, não combine duas classes da mesma propriedade para estados diferentes (`border-brand` com `border-ui-border-soft`): quem vence é a ordem no CSS gerado. Troque o conjunto inteiro por estado, como no botão do microfone.

## Teste visual
`node scripts/test-ai-chat-ui.mjs` (depois de `npm run build`): monta os componentes reais com respostas simuladas, em desktop, celular e modo escuro, e uma seção de voz com um reconhecimento de fala simulado (aviso, ditado, acréscimo, digitar assume o campo, erro, navegador sem suporte). Não usa banco nem a DeepSeek. Capturas: `AI_CHAT_UI_SCREENSHOTS=<pasta>`.
