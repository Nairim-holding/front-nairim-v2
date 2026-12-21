/**
 * Interface do assistente de IA com os componentes REAIS e respostas simuladas
 * (sem banco, sem DeepSeek): desktop, celular e modo escuro.
 *
 * Precisa de `npm run build` antes (usa o CSS gerado). Capturas de tela:
 * AI_CHAT_UI_SCREENSHOTS=<pasta> node scripts/test-ai-chat-ui.mjs
 */
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync, realpathSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname, basename } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const root = realpathSync(process.cwd());
const fixture = mkdtempSync(join(root, '.ai-chat-ui-'));
const shots = process.env.AI_CHAT_UI_SCREENSHOTS ? resolve(process.env.AI_CHAT_UI_SCREENSHOTS) : null;
let server; let browser;

try {
  writeFileSync(join(fixture, 'mocks.tsx'), `
    const state = (window.__state ??= { enabled: false, calls: [], messages: [], failures: 0 });
    export const useAuth = () => ({ user: { id: 'user', company_id: 'company' } });
    export const useMessageContext = () => ({ showMessage: (text) => state.messages.push(text) });
    export const getAiChatStatusAction = async () => ({ ok: true, data: { visible: true } });
    export const getAiChatBootstrapAction = async () => ({ ok: true, data: {
      enabled: state.enabled, isAdmin: true, companyName: 'Imobiliária Exemplo', limit: null,
      suggestions: ['Quais contratos vencem nos próximos 30 dias?', 'Quais aluguéis estão em atraso?'],
    } });
    export const acceptAiTermsAction = async () => { state.enabled = true; return { ok: true, data: null }; };
    export const disableAiAssistantAction = async () => { state.enabled = false; return { ok: true, data: null }; };
    export const deleteMyAiConversationsAction = async () => ({ ok: true, data: { deleted: 1 } });
    state.history ??= [
      { id: 'c1', title: 'Quais contratos vencem nos próximos 30 dias?', lastMessageAt: '2026-12-11T14:00:00.000Z' },
      { id: 'c2', title: 'Quanto recebi em novembro?', lastMessageAt: '2026-12-10T09:30:00.000Z' },
    ];
    export const listMyAiConversationsAction = async () => ({ ok: true, data: [...state.history] });
    export const openMyAiConversationAction = async (id) => {
      state.opened = id;
      return { ok: true, data: [
        { id: 'u1', role: 'user', text: 'Quais contratos vencem nos próximos 30 dias?', blocks: [], sources: [], clientMessageId: 'h1' },
        { id: 'a1', role: 'assistant', text: 'Há 1 contrato reaberto do histórico.', blocks: [block], sources: [source], answerKind: 'ANSWER', grounding: 'VERIFIED', clientMessageId: 'h1' },
      ] };
    };
    export const deleteMyAiConversationAction = async (id) => { state.history = state.history.filter((item) => item.id !== id); return { ok: true, data: null }; };

    const source = { module: 'Locações', label: 'Contratos de locação: não cancelados', href: '/dashboard/locacoes' };
    const block = { kind: 'table', id: 'call-1', title: 'Contratos de locação', total: 3, truncated: true, source,
      columns: [
        { key: 'contrato', label: 'Contrato', format: 'text' }, { key: 'imovel', label: 'Imóvel', format: 'text' },
        { key: 'inquilino', label: 'Inquilino', format: 'text' }, { key: 'aluguel', label: 'Aluguel', format: 'currency' },
        { key: 'termino', label: 'Término', format: 'date' },
      ],
      rows: [{ id: 'l1', href: '/dashboard/locacoes/visualizar/l1', cells: { contrato: '001/2024', imovel: 'Apartamento Jardim das Acácias', inquilino: 'Joao Inquilino', aluguel: 2600, termino: '2026-12-31' } }],
    };
    const answer = 'Há **3 contratos**. O primeiro termina em 31/12/2026.\\n\\n- Aluguel de R$ 2.600,00\\n- Veja em [Locações](/dashboard/locacoes)\\n\\n![x](https://atacante.invalid/a.png) [fora](https://atacante.invalid)';
    const wait = (ms) => new Promise((done) => setTimeout(done, ms));

    window.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      state.calls.push(body);
      const question = body.message;
      if (question.includes('cota')) {
        return Response.json({ error: { code: 'QUOTA_EXCEEDED', message: 'Você atingiu o limite de 40 perguntas por hoje.', retryable: false, resetAt: '2027-01-01T03:00:00.000Z' } }, { status: 429 });
      }
      if (question.includes('gastei')) {
        const spent = { module: 'Relatórios financeiros', label: 'Lançamentos de 01/12/2026 a 31/12/2026', href: '/dashboard/relatorios' };
        const ranking = { kind: 'chart', id: 'call-g-2', title: 'Despesas vs planejado', subtitle: 'Dezembro/2026', source: spent,
          chart: { type: 'bar', orientation: 'horizontal', format: 'currency',
            categories: ['Gastos Extras', 'Saúde', 'Alimentação', 'Animais de Estimação'],
            series: [
              { name: 'Gasto', tone: 'expense', values: [5029.9, 3552.39, 1719.66, 0], tones: ['alert', null, null, null], notes: ['251,5%', '65,8%', '31,3%', '0%'] },
              { name: 'Planejado', tone: 'muted', values: [2000, 5400, 5500, 950] },
            ] } };
        const donut = { kind: 'chart', id: 'call-h-2', title: 'Despesas no período', subtitle: 'Dezembro/2026', source: spent,
          chart: { type: 'donut', format: 'currency', center: { value: 13153.27, label: 'total gasto', format: 'currency' },
            slices: [{ name: 'Despesas', value: 13153.27, tone: 'expense' }, { name: 'Disponível', value: 3781.82, tone: 'income' }] } };
        const gauge = { kind: 'chart', id: 'call-i-2', title: 'Orçamento: Alimentação › Padaria', subtitle: 'Dezembro/2026', source: spent,
          chart: { type: 'gauge', percent: 37.2, label: 'utilizado', detail: 'R$ 148,91 de R$ 400,00', tone: 'expense' } };
        const table = { kind: 'table', id: 'call-g', title: 'Resumo financeiro', total: 1, truncated: false, source: spent,
          columns: [{ key: 'grupo', label: 'Categoria', format: 'text' }, { key: 'despesas', label: 'Despesas', format: 'currency' }],
          rows: [{ id: 'x', cells: { grupo: 'Gastos Extras', despesas: 5029.9 } }] };
        const text = 'Em Dezembro/2026 o total gasto é R$ 13.230,74.\\n\\n- 🔴 **Gastos Extras** — R$ 5.029,90 (38%), planejado R$ 2.000,00, excedeu R$ 3.029,90\\n- 🟢 **Saúde** — R$ 3.552,39 (26,9%), planejado R$ 5.400,00\\n\\nFaltam 12 dias para o fim do período.';
        const events = [
          { type: 'meta', conversationId: '00000000-0000-4000-8000-000000000001', messageId: 'g', maskedInput: [] },
          ...[ranking, table, donut, gauge].map((block) => ({ type: 'data', block })),
          { type: 'final', answerKind: 'ANSWER', grounding: 'VERIFIED', sources: [spent], text },
        ];
        return new Response(events.map((event) => 'event: ' + event.type + '\\ndata: ' + JSON.stringify(event) + '\\n\\n').join(''), { headers: { 'Content-Type': 'text/event-stream' } });
      }
      if (question.includes('internet')) {
        const web = { kind: 'table', id: 'call-web', title: 'Páginas encontradas na internet', total: 1, truncated: false,
          source: { module: 'Internet', label: 'Pesquisa por "apartamento à venda"' },
          columns: [{ key: 'titulo', label: 'Página', format: 'text' }, { key: 'url', label: 'Abrir', format: 'link' }],
          rows: [{ id: 'w1', cells: { titulo: 'Apartamento à venda em Bauru, 60 m²', url: 'https://www.anuncios.exemplo/apartamento-60m2' } }],
        };
        const events = [
          { type: 'meta', conversationId: '00000000-0000-4000-8000-000000000001', messageId: 'w', maskedInput: [] },
          { type: 'data', block: web },
          { type: 'final', answerKind: 'ANSWER', grounding: 'VERIFIED', sources: [web.source], text: 'Há um anúncio em anuncios.exemplo.' },
        ];
        return new Response(events.map((event) => 'event: ' + event.type + '\\ndata: ' + JSON.stringify(event) + '\\n\\n').join(''), { headers: { 'Content-Type': 'text/event-stream' } });
      }
      const stream = new ReadableStream({
        async start(controller) {
          const send = (event) => controller.enqueue(new TextEncoder().encode('event: ' + event.type + '\\ndata: ' + JSON.stringify(event) + '\\n\\n'));
          init.signal.addEventListener('abort', () => { try { controller.error(new DOMException('abort', 'AbortError')); } catch {} });
          try {
            send({ type: 'meta', conversationId: '00000000-0000-4000-8000-000000000001', messageId: 'm', maskedInput: question.includes('CPF') ? ['CPF'] : [] });
            send({ type: 'status', phase: 'tool', toolLabel: 'Consultando locações' });
            await wait(question.includes('lenta') ? 60000 : 150);
            if (question.includes('falha') && state.failures++ === 0) {
              send({ type: 'error', code: 'PROVIDER_UNAVAILABLE', message: 'O assistente está indisponível agora. Nenhum dado foi alterado.', retryable: true });
            } else if (question.includes('nada')) {
              send({ type: 'delta', text: 'Não encontrei registros.' });
              send({ type: 'final', answerKind: 'NOT_FOUND', grounding: 'NOT_APPLICABLE', sources: [source], text: 'Não encontrei registros.' });
            } else {
              send({ type: 'data', block });
              send({ type: 'status', phase: 'writing' });
              for (const part of answer.match(/.{1,20}/gs)) { send({ type: 'delta', text: part }); await wait(5); }
              send({ type: 'final', answerKind: 'ANSWER', grounding: question.includes('incerta') ? 'UNVERIFIED' : 'VERIFIED', sources: [source], text: answer });
            }
            controller.close();
          } catch {}
        },
      });
      return new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } });
    };
  `);
  writeFileSync(join(fixture, 'link.tsx'), `export default function Link(props) { return <a {...props} onClick={(event) => { event.preventDefault(); props.onClick?.(event); }} />; }`);
  writeFileSync(join(fixture, 'dynamic.tsx'), `
    import React from 'react';
    export default function dynamic(loader) {
      const Component = React.lazy(loader);
      return (props) => <React.Suspense fallback={null}><Component {...props} /></React.Suspense>;
    }
  `);
  writeFileSync(join(fixture, 'main.tsx'), `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import './mocks';
    import ChatLauncher from '@/components/chat/ChatLauncher';
    createRoot(document.getElementById('root')).render(
      <div className="min-h-screen bg-page text-content">
        <main data-dashboard-main className="p-6">
          <h1 className="text-xl font-semibold">Locações</h1>
          <button type="button">Ação da página</button>
        </main>
        <ChatLauncher />
      </div>
    );
  `);

  const findCss = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory()
    ? findCss(join(directory, entry.name))
    : entry.name.endsWith('.css') ? [join(directory, entry.name)] : []));
  const css = findCss(join(root, '.next', 'static')).map((file) => readFileSync(file, 'utf8')).join('\n');
  assert.ok(css.includes('data-ai-launcher'), 'CSS do build sem as regras do assistente: rode npm run build.');
  writeFileSync(join(fixture, 'style.css'), css);
  writeFileSync(join(fixture, 'index.html'), '<html lang="pt-BR"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><link rel="stylesheet" href="/style.css"/></head><body><div id="root"></div><script type="module" src="/main.tsx"></script></body></html>');

  const mocked = (find, file) => ({ find, replacement: join(fixture, file) });
  server = await createServer({
    configFile: false,
    root: fixture,
    esbuild: { jsx: 'automatic' },
    logLevel: 'error',
    resolve: {
      alias: [
        mocked(/^@\/contexts$/, 'mocks.tsx'),
        mocked(/^@\/server\/actions\/ai-chat$/, 'mocks.tsx'),
        mocked(/^next\/link$/, 'link.tsx'),
        mocked(/^next\/dynamic$/, 'dynamic.tsx'),
        { find: '@', replacement: join(root, 'src') },
      ],
    },
    server: { host: '127.0.0.1', port: 0, fs: { allow: [root] } },
  });
  await server.listen();
  if (shots) mkdirSync(shots, { recursive: true });

  browser = await chromium.launch({ headless: true });
  const errors = [];
  const external = [];
  const open = async (viewport, setup) => {
    const page = await browser.newPage({ viewport, timezoneId: 'America/Sao_Paulo' });
    if (setup) await page.addInitScript(setup);
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('request', (request) => { if (!request.url().startsWith('http://127.0.0.1')) external.push(request.url()); });
    await page.goto('http://127.0.0.1:' + server.httpServer.address().port);
    return page;
  };
  const shot = async (page, name) => { if (shots) { await page.waitForTimeout(350); await page.screenshot({ path: join(shots, name + '.png') }); } };

  // ─── Desktop ───────────────────────────────────────────────────────────────
  const page = await open({ width: 1280, height: 800 });
  const launcher = page.getByRole('button', { name: 'Abrir assistente de dados' });
  await launcher.waitFor();
  assert.equal(await launcher.getAttribute('aria-expanded'), 'false');
  assert.equal(await page.evaluate(() => document.body.dataset.aiChat), 'on');
  await launcher.click();

  const dialog = page.getByRole('dialog', { name: 'Assistente de dados' });
  await dialog.waitFor();
  assert.equal(await dialog.getAttribute('aria-modal'), 'false');

  // Opt-in
  const enable = dialog.getByRole('button', { name: 'Habilitar assistente' });
  await enable.waitFor();
  assert.equal(await enable.isDisabled(), true);
  await shot(page, '01-termos');
  await dialog.getByRole('checkbox').check();
  await enable.click();

  // Vazio com sugestões e foco no campo
  const input = dialog.getByLabel('Mensagem para o assistente');
  await dialog.getByRole('button', { name: 'Quais aluguéis estão em atraso?' }).waitFor();
  await page.waitForFunction(() => document.activeElement?.id === 'ai-chat-input');
  await shot(page, '02-vazio');

  // Consultar os termos preserva o rascunho e dispensa novo aceite.
  const terms = dialog.getByText('Ver termos de uso', { exact: true });
  await input.fill('rascunho');
  await terms.click();
  await dialog.getByRole('region', { name: 'Termos do assistente' }).waitFor();
  assert.equal(await dialog.getByRole('checkbox').count(), 0);
  await terms.click();
  assert.equal(await input.inputValue(), 'rascunho');

  // Teclado
  await input.fill('primeira linha');
  await input.press('Shift+Enter');
  assert.match(await input.inputValue(), /\n/);
  assert.equal(await page.evaluate(() => window.__state.calls.length), 0);

  // Resposta com tabela, fonte e texto seguro
  await input.fill('Quais contratos vencem? CPF 529.982.247-25');
  await input.press('Enter');
  await dialog.getByText('Consultando locações…').first().waitFor();
  await dialog.getByRole('cell', { name: 'R$ 2.600,00' }).waitFor();
  await dialog.getByText('3 contratos', { exact: true }).waitFor();
  await dialog.getByText('Removido antes do envio: CPF.').waitFor();
  await dialog.getByRole('cell', { name: '31/12/2026' }).waitFor();
  await dialog.getByText(/Fonte: Locações/).waitFor();
  assert.equal(await dialog.locator('img').count(), 0, 'Imagem do modelo não pode ser renderizada');
  // A fonte chega antes do último fragmento de texto da resposta.
  await dialog.getByRole('button', { name: 'Enviar pergunta' }).waitFor();
  const hrefs = await dialog.locator('a').evaluateAll((links) => links.map((link) => link.getAttribute('href')));
  assert.ok(hrefs.length >= 3 && hrefs.every((href) => href.startsWith('/dashboard')), 'Só links internos: ' + hrefs);
  assert.equal(await dialog.locator('caption').count(), 1);
  await shot(page, '03-resposta');

  // Largura ajustável: botão, arraste e teclado; a borda direita fica parada.
  const measure = async () => (await dialog.boundingBox());
  const widthIs = async (expected) => {
    await page.waitForFunction((value) => Math.round(document.querySelector('[data-ai-panel]').getBoundingClientRect().width) === value, expected, { timeout: 3000 }).catch(() => {});
    assert.equal(Math.round((await measure()).width), expected);
  };
  await widthIs(400);
  const right = (await measure()).x + (await measure()).width;
  await dialog.getByRole('button', { name: 'Aumentar a largura' }).click();
  await widthIs(720);
  assert.equal(Math.round((await measure()).x + (await measure()).width), Math.round(right));
  await shot(page, '11-largo');
  const handle = dialog.getByRole('separator', { name: 'Largura do assistente' });
  const grip = await handle.boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(right - 560, grip.y + grip.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.waitForFunction(() => Math.abs(document.querySelector('[data-ai-panel]').getBoundingClientRect().width - 560) <= 8);
  const dragged = Math.round((await measure()).width);
  await handle.press('ArrowRight');
  await widthIs(dragged - 40);
  await handle.press('End');
  await widthIs(1200);
  assert.equal(await page.evaluate(() => window.localStorage.getItem('nairim.ai-chat.width')), '1200');
  // Janela menor: o painel cabe nela sem perder a escolha.
  await page.setViewportSize({ width: 800, height: 800 });
  await widthIs(752);
  assert.ok((await measure()).x >= 0, 'Painel saiu da janela');
  await page.setViewportSize({ width: 1280, height: 800 });
  await widthIs(1200);
  await dialog.getByRole('button', { name: 'Reduzir a largura' }).click();
  await widthIs(400);
  await shot(page, '12-padrao');

  // Resultado de pesquisa na internet: link externo montado pelo servidor, em nova aba.
  await input.fill('pesquise na internet');
  await input.press('Enter');
  const external_link = dialog.getByRole('link', { name: 'anuncios.exemplo' });
  await external_link.waitFor();
  assert.equal(await external_link.getAttribute('href'), 'https://www.anuncios.exemplo/apartamento-60m2');
  assert.equal(await external_link.getAttribute('target'), '_blank');
  assert.match(await external_link.getAttribute('rel'), /noopener.*noreferrer/);
  await shot(page, '13-internet');

  // Não encontrado e não verificado
  await input.fill('nada');
  await input.press('Enter');
  await dialog.getByText('Nenhum registro encontrado.').waitFor();
  await input.fill('incerta');
  await input.press('Enter');
  await dialog.getByText('Confira os valores na tabela.').waitFor();

  // Erro e nova tentativa com a mesma identificação
  await input.fill('falha');
  await input.press('Enter');
  await dialog.getByRole('button', { name: 'Tentar de novo' }).click();
  await page.waitForFunction(() => window.__state.calls.filter((call) => call.message === 'falha').length === 2);
  const retried = await page.evaluate(() => window.__state.calls.filter((call) => call.message === 'falha').map((call) => call.clientMessageId));
  assert.equal(retried[0], retried[1]);
  await dialog.getByRole('button', { name: 'Enviar pergunta' }).waitFor();

  // Interromper
  await input.fill('pergunta lenta');
  await input.press('Enter');
  await dialog.getByRole('button', { name: 'Parar a resposta' }).click();
  await dialog.getByText('Resposta interrompida.').first().waitFor();

  // Esc fecha, devolve o foco e a conversa continua ao reabrir
  await input.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.activeElement?.hasAttribute('data-ai-launcher'));
  await launcher.click();
  await dialog.getByText('Nenhum registro encontrado.').waitFor();

  // Histórico: listar, reabrir, continuar e apagar uma
  await dialog.getByRole('button', { name: 'Conversas anteriores' }).click();
  await dialog.getByText('Quanto recebi em novembro?').waitFor();
  assert.equal(await dialog.getByRole('listitem').count(), 2);
  await shot(page, '10-historico');
  await dialog.getByRole('button', { name: /Quais contratos vencem nos próximos 30 dias\?/ }).first().click();
  await dialog.getByText('Há 1 contrato reaberto do histórico.', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.__state.opened), 'c1');
  assert.ok(await dialog.getByText('Joao Inquilino').first().isVisible(), 'A tabela da conversa reaberta volta com os nomes');
  await input.fill('e os vencidos?');
  await input.press('Enter');
  await page.waitForFunction(() => window.__state.calls.at(-1)?.conversationId === 'c1');
  await dialog.getByRole('button', { name: 'Enviar' }).waitFor();
  await dialog.getByRole('button', { name: 'Conversas anteriores' }).click();
  await dialog.getByRole('button', { name: 'Apagar a conversa: Quanto recebi em novembro?' }).click();
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await page.waitForFunction(() => window.__state.messages.includes('Conversa apagada.'));
  await page.waitForFunction(() => window.__state.history.length === 1);
  await dialog.getByText('Quanto recebi em novembro?').waitFor({ state: 'detached' });
  await dialog.getByRole('button', { name: 'Conversas anteriores' }).click();
  await input.waitFor();

  // Gráficos: chegam prontos do servidor, com os mesmos números da tabela.
  await input.fill('onde gastei mais este mês');
  await input.press('Enter');
  const ranking = dialog.getByRole('figure', { name: 'Gráfico: Despesas vs planejado' });
  await ranking.locator('canvas').first().waitFor();
  await dialog.getByRole('figure', { name: 'Gráfico: Despesas no período' }).locator('canvas').first().waitFor();
  await dialog.getByRole('figure', { name: 'Gráfico: Orçamento: Alimentação › Padaria' }).locator('canvas').first().waitFor();
  await dialog.getByText('R$ 148,91 de R$ 400,00', { exact: true }).waitFor();
  await dialog.getByText('total gasto', { exact: true }).waitFor();
  assert.equal(await ranking.getByText('Gastos Extras: Gasto R$ 5.029,90 (251,5%), Planejado R$ 2.000,00').count(), 1, 'Leitor de tela recebe os valores do gráfico');
  const canvasHeight = await ranking.locator('canvas').first().evaluate((canvas) => canvas.getBoundingClientRect().height);
  assert.ok(canvasHeight > 100, 'Gráfico sem altura: ' + canvasHeight);
  await dialog.getByText('Faltam 12 dias para o fim do período.', { exact: true }).waitFor();
  await page.waitForTimeout(600);
  await ranking.scrollIntoViewIfNeeded();
  await shot(page, '12-graficos');
  await dialog.getByRole('figure', { name: 'Gráfico: Despesas no período' }).scrollIntoViewIfNeeded();
  await shot(page, '12b-rosca');
  await dialog.getByRole('figure', { name: 'Gráfico: Orçamento: Alimentação › Padaria' }).scrollIntoViewIfNeeded();
  await shot(page, '12c-orcamento');
  await page.evaluate(() => document.body.classList.add('dark'));
  await page.waitForTimeout(400);
  await shot(page, '13-graficos-escuro');
  await page.evaluate(() => document.body.classList.remove('dark'));

  // Limite
  await input.fill('cota');
  await input.press('Enter');
  await dialog.getByText(/Libera em/).waitFor();
  assert.equal(await input.isDisabled(), true);
  await dialog.getByText('Pergunta não enviada.').waitFor();
  assert.equal(await dialog.getByText(/limite de 40 perguntas/).locator('visible=true').count(), 2, 'Faixa e anúncio, sem bolha repetida');
  await shot(page, '04-limite');

  // Modo escuro
  await page.evaluate(() => document.body.classList.add('dark'));
  const background = await dialog.evaluate((element) => getComputedStyle(element).backgroundColor);
  assert.notEqual(background, 'rgb(255, 255, 255)', 'O painel deve seguir o modo escuro');
  await shot(page, '05-escuro');
  await page.evaluate(() => document.body.classList.remove('dark'));

  // Apagar conversas
  await dialog.getByRole('button', { name: 'Apagar minhas conversas' }).click();
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await page.waitForFunction(() => window.__state.messages.includes('Conversas apagadas.'));
  await dialog.getByText('Pergunte sobre imóveis, locações e financeiro').waitFor();

  // O Resumo lateral de Lançamentos empurra o botão
  await page.evaluate(() => { document.body.dataset.summaryPanel = 'open'; });
  assert.equal(await page.locator('[data-ai-launcher]').evaluate((element) => getComputedStyle(element).right), '344px');

  // ─── Celular ───────────────────────────────────────────────────────────────
  const phone = await open({ width: 390, height: 844 });
  await phone.evaluate(() => { window.__state.enabled = true; });
  await phone.getByRole('button', { name: 'Abrir assistente de dados' }).click();
  const sheet = phone.getByRole('dialog', { name: 'Assistente de dados' });
  await sheet.waitFor();
  assert.equal(await sheet.getAttribute('aria-modal'), 'true');
  assert.equal(await sheet.getByRole('separator').count(), 0, 'No celular não há ajuste de largura');
  assert.equal(await sheet.getByRole('button', { name: /a largura/ }).count(), 0);
  const field = sheet.getByLabel('Mensagem para o assistente');
  await field.fill('Quais contratos vencem?');
  await field.press('Enter');
  await sheet.getByRole('cell', { name: 'R$ 2.600,00' }).waitFor();
  await sheet.getByText('3 contratos', { exact: true }).waitFor();
  const box = await sheet.boundingBox();
  assert.ok(box.width === 390 && Math.abs(box.height - 844) <= 1, 'Tela cheia no celular: ' + JSON.stringify(box));
  const fieldBox = await field.boundingBox();
  assert.ok(fieldBox.y > 600 && fieldBox.y + fieldBox.height <= 844, 'Campo fixo embaixo');
  assert.equal(await phone.locator('[data-ai-launcher]').isVisible(), false);
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.equal(await phone.evaluate(() => document.body.style.overflow), 'hidden');
  // Foco preso no painel
  for (let step = 0; step < 25; step++) {
    await phone.keyboard.press('Tab');
    assert.equal(await phone.evaluate(() => !!document.activeElement.closest('[data-ai-panel]')), true, 'Foco saiu do painel');
  }
  await shot(phone, '06-celular');
  await sheet.getByRole('button', { name: 'Fechar assistente' }).click();
  await phone.waitForFunction(() => document.activeElement?.hasAttribute('data-ai-launcher'));
  assert.equal(await phone.evaluate(() => document.body.style.overflow), '');

  // ─── Voz ───────────────────────────────────────────────────────────────────
  // Reconhecimento de fala simulado: o navegador entrega só o texto, o Nairim nunca recebe áudio.
  const fakeSpeech = () => {
    window.__speech = { instances: [], started: 0 };
    class FakeRecognition {
      constructor() { this.onstart = this.onresult = this.onerror = this.onend = null; window.__speech.instances.push(this); }
      start() { window.__speech.started++; setTimeout(() => this.onstart?.(), 0); }
      stop() { setTimeout(() => this.onend?.(), 0); }
      abort() { this.onend?.(); }
    }
    window.SpeechRecognition = FakeRecognition;
    window.webkitSpeechRecognition = FakeRecognition;
    window.__say = (parts) => window.__speech.instances.at(-1).onresult({
      results: parts.map(({ text, final }) => Object.assign([{ transcript: text }], { isFinal: final })),
    });
    window.__speechError = (error) => window.__speech.instances.at(-1).onerror?.({ error });
  };
  const voice = await open({ width: 1280, height: 800 }, fakeSpeech);
  await voice.evaluate(() => { window.__state.enabled = true; });
  await voice.getByRole('button', { name: 'Abrir assistente de dados' }).click();
  const talk = voice.getByRole('dialog', { name: 'Assistente de dados' });
  const spoken = talk.getByLabel('Mensagem para o assistente');
  const mic = talk.getByRole('button', { name: 'Falar a pergunta' });
  await mic.waitFor();
  assert.equal(await mic.getAttribute('aria-pressed'), 'false');
  const micLook = (button) => button.evaluate((element) => {
    const style = getComputedStyle(element);
    return { border: style.borderTopColor, animation: style.animationName };
  });
  const resting = await micLook(mic);
  assert.equal(resting.animation, 'none');

  // Primeira vez: aviso de privacidade antes de abrir o microfone.
  await mic.click();
  await talk.getByText('Antes de usar o microfone').waitFor();
  assert.equal(await voice.evaluate(() => window.__speech.started), 0, 'Sem aviso aceito, o microfone não abre');
  await shot(voice, '07-voz-aviso');
  await talk.getByRole('button', { name: 'Agora não' }).click();
  assert.equal(await talk.getByText('Antes de usar o microfone').count(), 0);
  assert.equal(await voice.evaluate(() => window.__speech.started), 0);
  await mic.click();
  await talk.getByRole('button', { name: 'Entendi, usar o microfone' }).click();
  await voice.waitForFunction(() => window.__speech.started === 1);
  const listeningMic = talk.getByRole('button', { name: 'Parar de ouvir' });
  await listeningMic.waitFor();
  assert.equal(await listeningMic.getAttribute('aria-pressed'), 'true');
  assert.equal(await spoken.getAttribute('placeholder'), 'Ouvindo… fale sua pergunta');
  await talk.getByRole('status').filter({ hasText: 'Ouvindo. Fale sua pergunta.' }).waitFor();
  // Ouvindo, o botão ganha a cor da marca e pulsa (a cor muda numa transição de 150 ms, então espera).
  await voice.waitForFunction((rest) => getComputedStyle(document.querySelector('[data-ai-mic]')).borderTopColor !== rest, resting.border, { timeout: 2000 }).catch(() => {});
  const active = await micLook(listeningMic);
  assert.equal(active.animation, 'pulse');
  assert.notEqual(active.border, resting.border, 'Botão ouvindo igual ao de repouso');

  // O texto aparece no campo enquanto a pessoa fala e não duplica a cada atualização.
  // O resultado de fala chega fora de um evento do React: a tela atualiza no ciclo seguinte, então espera o valor.
  const expectText = async (text) => {
    await voice.waitForFunction((expected) => document.getElementById('ai-chat-input')?.value === expected, text, { timeout: 3000 }).catch(() => {});
    assert.equal(await spoken.inputValue(), text);
  };
  await voice.evaluate(() => window.__say([{ text: 'quais imóveis', final: true }, { text: ' estão va', final: false }]));
  await expectText('quais imóveis estão va');
  await voice.evaluate(() => window.__say([{ text: 'quais imóveis', final: true }, { text: ' estão vagos', final: true }]));
  await expectText('quais imóveis estão vagos');
  // A captura sai com o pulso no início do ciclo (opacidade cheia), não num instante qualquer.
  // Só o pulso: pausar as transições de cor as devolveria ao estado de repouso.
  await voice.evaluate(() => document.getAnimations()
    .filter((animation) => animation.animationName === 'pulse')
    .forEach((animation) => { animation.pause(); animation.currentTime = 0; }));
  await shot(voice, '08-voz-ouvindo');
  await voice.evaluate(() => document.body.classList.add('dark'));
  await shot(voice, '08b-voz-ouvindo-escuro');
  await voice.evaluate(() => document.body.classList.remove('dark'));
  await listeningMic.click();
  await talk.getByRole('button', { name: 'Falar a pergunta' }).waitFor();

  // Nova fala continua depois do que já estava no campo; aviso não volta.
  await talk.getByRole('button', { name: 'Falar a pergunta' }).click();
  await voice.waitForFunction(() => window.__speech.started === 2);
  assert.equal(await talk.getByText('Antes de usar o microfone').count(), 0);
  await voice.evaluate(() => window.__say([{ text: 'hoje', final: true }]));
  await expectText('quais imóveis estão vagos hoje');

  // Digitar assume o campo e encerra o ditado.
  await spoken.press('End');
  await spoken.pressSequentially('?');
  await talk.getByRole('button', { name: 'Falar a pergunta' }).waitFor();
  await expectText('quais imóveis estão vagos hoje?');

  // Erro do navegador vira um aviso com o que fazer.
  await talk.getByRole('button', { name: 'Falar a pergunta' }).click();
  await voice.waitForFunction(() => window.__speech.started === 3);
  await voice.evaluate(() => window.__speechError('not-allowed'));
  await talk.getByRole('alert').filter({ hasText: 'O navegador bloqueou o microfone' }).waitFor();
  await shot(voice, '09-voz-erro');

  // Enviar manda só o texto, sem áudio.
  await spoken.press('Enter');
  await talk.getByRole('cell', { name: 'R$ 2.600,00' }).waitFor();
  const sentByVoice = await voice.evaluate(() => window.__state.calls.at(-1));
  assert.equal(sentByVoice.message, 'quais imóveis estão vagos hoje?');
  assert.deepEqual(Object.keys(sentByVoice).sort(), ['clientMessageId', 'conversationId', 'message'].filter((key) => key in sentByVoice).sort());

  // Sem suporte do navegador (ex.: Firefox), o botão nem aparece.
  const silent = await open({ width: 1280, height: 800 }, () => {
    Object.defineProperty(window, 'SpeechRecognition', { value: undefined, configurable: true });
    Object.defineProperty(window, 'webkitSpeechRecognition', { value: undefined, configurable: true });
  });
  await silent.evaluate(() => { window.__state.enabled = true; });
  await silent.getByRole('button', { name: 'Abrir assistente de dados' }).click();
  await silent.getByRole('dialog', { name: 'Assistente de dados' }).getByLabel('Mensagem para o assistente').waitFor();
  assert.equal(await silent.locator('[data-ai-mic]').count(), 0, 'Sem Web Speech API, sem botão de microfone');

  assert.deepEqual(external, [], 'Nenhuma requisição para fora');
  assert.deepEqual(errors.filter((message) => !message.includes('429')), [], 'Sem erros no navegador');
  console.log('UI do assistente aprovada: opt-in, teclado, tabela e fonte, não encontrado, erro, parar, limite, modo escuro, celular e voz.');
} finally {
  if (browser) await browser.close();
  if (server) await server.close();
  const target = realpathSync(fixture);
  if (dirname(target) !== root || !basename(target).startsWith('.ai-chat-ui-')) throw new Error('Diretório de teste fora do projeto; limpeza cancelada.');
  rmSync(target, { recursive: true, force: true });
}
