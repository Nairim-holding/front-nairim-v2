/**
 * Ajustes na Evolution API v2.3.7 (Baileys 7.0.0-rc.9), aplicados ao construir
 * a imagem. O número conectado é o WhatsApp pessoal de alguém da equipe, então:
 *
 * 1. Só passa a conversa da pessoa com ela mesma, marcada com `key.noteToSelf`.
 *    O resto é confirmado ao WhatsApp e descartado ANTES de ser aberto. A marca
 *    vem do destinatário original: no `remoteJid` do webhook, uma mensagem para
 *    outra pessoa pode aparecer com o número da própria pessoa
 *    (WhiskeySockets/Baileys#3267).
 * 2. O histórico do celular não é baixado.
 * 3. O texto das mensagens não vai para o log nem para a telemetria.
 * 4. Confirma os avisos de status, como a v2.3.8: sem isso a conexão continua
 *    "aberta" e para de receber.
 *
 * Cada trecho precisa existir exatamente uma vez: outra versão da Evolution
 * quebra a construção em vez de subir sem a proteção.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const BAILEYS = '/evolution/node_modules/baileys/lib';

function patch(file, replacements) {
  let content = readFileSync(file, 'utf8');
  for (const [find, replacement] of replacements) {
    const count = content.split(find).length - 1;
    if (count !== 1) throw new Error(`${file}: esperava 1 ocorrência, achei ${count}: ${find.slice(0, 80)}`);
    content = content.replace(find, () => replacement);
  }
  writeFileSync(file, content);
}

patch(`${BAILEYS}/Utils/decode-wa-message.js`, [[
  `        fromMe,
        id: msgId,`,
  `        fromMe,
        noteToSelf: fromMe && Boolean(recipient) && (isMe(recipient) || isMeLid(recipient)),
        id: msgId,`,
]]);

patch(`${BAILEYS}/Socket/messages-recv.js`, [
  [
    '        const alt = msg.key.participantAlt || msg.key.remoteJidAlt;\n',
    `        // Sem destinatário e vinda do próprio número é aviso interno (chaves, sincronização).
        const { id: ownPn, lid: ownLid } = authState.creds.me;
        const internal = !node.attrs.recipient &&
            (areJidsSameUser(node.attrs.from, ownPn) || Boolean(ownLid && areJidsSameUser(node.attrs.from, ownLid)));
        if (!msg.key.noteToSelf && !internal) {
            await sendMessageAck(node);
            return;
        }
        const alt = msg.key.participantAlt || msg.key.remoteJidAlt;
`,
  ],
  [
    '    const handleNotification = async (node) => {\n',
    `    const handleStatus = async (node) => {
        try {
            await sendMessageAck(node);
        }
        catch (error) {
            onUnexpectedError(error, 'acking status');
        }
    };
    const handleNotification = async (node) => {
`,
  ],
  ["            ['notification', handleNotification]\n", "            ['notification', handleNotification],\n            ['status', handleStatus]\n"],
  [
    "    ws.on('CB:notification', async (node) => {\n",
    `    ws.on('CB:status', async (node) => {
        await processNode('status', node, 'handling status', handleStatus);
    });
    ws.on('CB:notification', async (node) => {
`,
  ],
]);

patch(`${BAILEYS}/Socket/index.js`, [[
  '    return makeCommunitiesSocket(newConfig);',
  '    newConfig.shouldSyncHistoryMessage = () => false;\n    return makeCommunitiesSocket(newConfig);',
]]);

patch('/evolution/dist/main.js', [['console.log(c),this.sendDataWebhook("messages.upsert",c)', 'this.sendDataWebhook("messages.upsert",c)']]);

// O Nairim confere este sufixo em GET / e não conecta ninguém em uma Evolution sem os ajustes.
patch('/evolution/package.json', [['"version": "2.3.7"', '"version": "2.3.7-nairim"']]);
