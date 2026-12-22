# Agente no WhatsApp

O mesmo assistente da tela, respondendo no WhatsApp da própria pessoa. **Um número só**: ela conecta o WhatsApp dela, pergunta na conversa com ela mesma ("Mensagens para mim") e recebe a resposta ali. **Somente leitura**: consulta, não cadastra, altera nem exclui.

Usa a [Evolution API](https://github.com/EvolutionAPI/evolution-api) v2.3.7 com ajustes nossos (`docker/evolution`). Ela entra como um aparelho conectado do WhatsApp; não é a API oficial da Meta.

| | |
|---|---|
| Rota | `POST /api/whatsapp/webhook/[instance]` (chamada pela Evolution) |
| Actions | `src/server/actions/whatsapp-agent.ts` |
| Serviço | `src/server/services/whatsapp-agent.ts` |
| Core | `src/core/whatsapp/` (`incoming.ts` lê a mensagem, `render.ts` escreve a resposta) |
| Infra | `src/infra/whatsapp/evolution-client.ts`, `src/infra/repositories/prisma-whatsapp-repository.ts` |
| Interface | `src/components/whatsapp/` |
| Imagem da Evolution | `docker/evolution/` (`patch.mjs` explica cada ajuste) |

## Como funciona
1. **Conectar.** Ícone do WhatsApp → aceitar o aviso → "Conectar meu WhatsApp" → ler o QR Code com o celular. Cada pessoa tem a própria instância (`WhatsappConnection`), com nome aleatório trocado a cada pareamento. Ao conectar, ela recebe uma mensagem de boas-vindas na conversa certa.
2. **Perguntar.** A Evolution chama o webhook, que responde na hora e trabalha depois (`after`). A empresa e o usuário vêm da instância: é o WhatsApp de quem leu o QR Code na própria sessão. O serviço revalida a conta, chama `openChatTurn` + `sendChatMessage` e escreve a resposta.

## Regras
- **O que vira pergunta:** todo texto que a pessoa escreve na conversa com ela mesma, inclusive anotações. Foto, documento, link solto, mensagem encaminhada e mensagem com mais de 10 minutos são ignorados. Áudio recebe um aviso.
- **Assinatura:** toda resposta começa com `*Nairim*`. Nessa conversa os dois lados saem do mesmo número: a assinatura mostra quem escreveu e impede o agente de responder a si mesmo.
- **Acesso:** a cada mensagem vale a mesma checagem da sessão da tela (`validateLiveSession`: conta ativa, empresa liberada, horário permitido) e a permissão de cada consulta. Retirar o acesso no Nairim corta o WhatsApp na mensagem seguinte.
- **Um telefone, uma conexão:** se o mesmo número for conectado por outro usuário ou em outra empresa, vale a última e a anterior é encerrada. Quem usa duas empresas consulta uma de cada vez.
- **Cotas:** as mesmas do chat, somadas.
- **Conversa:** continua por até 6 horas sem uso e aparece em "Conversas anteriores" da tela. "Nova conversa" começa outra; "ajuda" mostra exemplos. Mensagens seguidas são respondidas em ordem (até 3 na fila).
- **Resposta:** texto, fonte e depois a lista com nomes e valores (até 20 linhas). O gráfico não vai: os números dele estão na lista. Endereço externo escrito pelo modelo perde o caminho e os parâmetros.
- **Sem notificação:** as mensagens saem do próprio número, então o celular não costuma avisar. A pessoa precisa olhar a conversa.
- **Desconectar:** cada um desconecta o próprio número; o administrador, o de qualquer pessoa da empresa. Também dá para remover o aparelho no celular.

## Por que uma imagem própria da Evolution
O número é o WhatsApp pessoal de alguém. A Evolution original abre todas as conversas, envia cada mensagem ao webhook e a escreve no log. Além disso, a biblioteca dela ([Baileys, #3267](https://github.com/WhiskeySockets/Baileys/pull/3267)) pode trocar o destinatário: uma mensagem para outra pessoa chega com o número de quem escreveu, igual a uma "mensagem para mim", e o telefone da pessoa fica associado ao contato errado.

A nossa imagem:
- confirma e **descarta sem abrir** tudo que não é a conversa da pessoa com ela mesma, e marca o que passa com `key.noteToSelf`;
- não baixa o histórico do celular e não escreve o texto das mensagens no log;
- confirma os avisos de status, correção que a v2.3.8 trouxe para conexões "abertas" que param de receber.

O Nairim só lê mensagem com a marca e **se recusa a conectar** se a versão da Evolution não terminar em `-nairim`. Para atualizar a Evolution, ajuste `patch.mjs`: se um trecho não existir exatamente uma vez, a construção da imagem falha.

## Segurança
- O webhook exige `Authorization: Bearer <segredo>`, derivado por HMAC da chave global e do nome da instância: o segredo de uma conexão não serve para outra.
- O agente só escreve para o número conectado, nunca para terceiros. Isso reduz muito o risco de bloqueio, mas não o elimina: a conexão não é oficial.
- Os logs do Nairim (`[whatsapp]`) trazem empresa, etapa e tipo do erro; nunca telefone, pergunta ou resposta.
- As respostas ficam no WhatsApp da pessoa e nos backups dela, fora do controle do Nairim. O aviso aceito ao conectar diz isso; quem aceitou e quando ficam em `WhatsappConnection`.

## Ativação
O código sobe desligado. Nesta ordem, em cada ambiente:
1. Aplicar a migration `20261222000000_whatsapp_agent` **antes** do deploy (ele não roda migrations).
2. Construir e subir a Evolution: `docker compose -f docker-compose.evolution.yml up -d --build`.
3. No `.env`: `WHATSAPP_AGENT_ENABLED=true`, `EVOLUTION_API_URL`, `EVOLUTION_API_KEY`, `WHATSAPP_WEBHOOK_BASE_URL` e `BASE_URL` (ver `ENV.md`). O Nairim e a Evolution precisam se enxergar nos dois sentidos; na VPS os dois ficam na rede padrão do projeto.
4. Recriar o contêiner do Nairim.
5. Cada pessoa conecta o próprio WhatsApp.

**iHolding:** tem Evolution própria, só na rede interna dela. O deploy já aplica a migration; para ligar, rode uma vez `bash deploy/iholding/setup-whatsapp.sh` em `/var/www/iholding`.

Não conecte o mesmo telefone em dois ambientes (ex.: produção e teste): os dois responderiam. Se copiar o banco de produção para outro ambiente, apague lá as linhas de `WhatsappConnection`: elas apontam para as instâncias de produção.

**Desligar:** `WHATSAPP_AGENT_ENABLED=false` (ambiente) ou "Desconectar" no painel (pessoa).

## Problemas comuns
| Sintoma | Causa provável |
|---|---|
| Ícone não aparece | Variáveis ausentes (o log mostra `[whatsapp] desligado: faltam…`), grupo sem "Assistente de IA", ou assistente não habilitado na empresa (só o administrador vê antes disso) |
| "O serviço do WhatsApp não respondeu" | Evolution fora do ar, `EVOLUTION_API_URL` errada ou imagem original em vez da nossa (o log do Nairim mostra `conferir a imagem`) |
| QR Code lido, mas nada chega | A Evolution não alcança `WHATSAPP_WEBHOOK_BASE_URL`; veja o log do contêiner `nairim-evolution-api` |
| O agente responde duas vezes | O mesmo telefone está conectado em dois ambientes |

## Testes
- `src/core/whatsapp/whatsapp.test.ts` e `src/server/services/whatsapp-agent.integration.test.ts` (conexão, mensagem para terceiros, laço de respostas, isolamento entre empresas e perda de acesso, com banco em memória).
- `node scripts/test-whatsapp-agent-ui.mjs` depois de `npm run build`. Capturas: `WHATSAPP_UI_SCREENSHOTS=<pasta>`.
