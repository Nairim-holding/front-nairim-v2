# Evolution API preparada para o agente do Nairim: só lê a conversa da pessoa
# com ela mesma. Ver docs/plataforma/assistente-ia/whatsapp.md
FROM evoapicloud/evolution-api:v2.3.7
COPY patch.mjs /tmp/patch.mjs
RUN node /tmp/patch.mjs && rm /tmp/patch.mjs
