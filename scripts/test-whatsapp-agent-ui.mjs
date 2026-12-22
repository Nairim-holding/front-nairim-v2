/**
 * Ícone e painel do agente do WhatsApp com os componentes REAIS e respostas
 * simuladas (sem banco, sem Evolution): administrador, usuário e celular.
 *
 * Precisa de `npm run build` antes (usa o CSS gerado). Capturas de tela:
 * WHATSAPP_UI_SCREENSHOTS=<pasta> node scripts/test-whatsapp-agent-ui.mjs
 */
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync, realpathSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname, basename } from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const root = realpathSync(process.cwd());
const fixture = mkdtempSync(join(root, '.whatsapp-ui-'));
const shots = process.env.WHATSAPP_UI_SCREENSHOTS ? resolve(process.env.WHATSAPP_UI_SCREENSHOTS) : null;
let server; let browser;

try {
  writeFileSync(join(fixture, 'mocks.tsx'), `
    const state = (window.__wa ??= { isAdmin: true, visible: true, aiEnabled: true, status: 'none', phone: null, others: [], messages: [], reads: 0 });
    const ok = (data) => ({ ok: true, data });
    // QR de mentira: só ocupa o lugar da imagem.
    const qr = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h3v3H0zM5 0h3v3H5zM0 5h3v3H0zM4 4h1v1H4zM6 5h1v2H6zM5 7h1v1H5z"/></svg>');
    export const useAuth = () => ({ user: { id: 'user', company_id: 'company' } });
    export const useMessageContext = () => ({ showMessage: (text) => state.messages.push(text) });
    export const getAiChatStatusAction = async () => ok({ visible: true });
    export const getWhatsappStatusAction = async () => ok({ visible: state.visible, connected: state.status === 'connected' });
    export const getWhatsappPanelAction = async () => {
      state.reads++;
      return ok({ isAdmin: state.isAdmin, aiEnabled: state.aiEnabled, status: state.status, phone: state.phone,
        qrCode: state.status === 'pairing' ? qr : null, others: state.isAdmin ? state.others : [] });
    };
    export const connectWhatsappAction = async (accepted) => { state.accepted = accepted; state.status = 'pairing'; return ok(null); };
    export const disconnectWhatsappAction = async (userId) => {
      state.disconnected = userId ?? 'eu';
      if (userId) state.others = state.others.filter((person) => person.userId !== userId);
      else Object.assign(state, { status: 'none', phone: null });
      return ok(null);
    };
  `);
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
    import WhatsappLauncher from '@/components/whatsapp/WhatsappLauncher';
    createRoot(document.getElementById('root')).render(
      <div className="min-h-screen bg-page text-content">
        <main data-dashboard-main className="p-6"><h1 className="text-xl font-semibold">Locações</h1></main>
        <ChatLauncher />
        <WhatsappLauncher />
      </div>
    );
  `);
  const findCss = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory()
    ? findCss(join(directory, entry.name))
    : entry.name.endsWith('.css') ? [join(directory, entry.name)] : []));
  const css = findCss(join(root, '.next', 'static')).map((file) => readFileSync(file, 'utf8')).join('\n');
  assert.ok(css.includes('data-whatsapp-agent'), 'CSS do build sem as regras do agente: rode npm run build.');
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
        mocked(/^@\/server\/actions\/(ai-chat|whatsapp-agent)$/, 'mocks.tsx'),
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
  const open = async (viewport, state = {}, dark = false) => {
    const page = await browser.newPage({ viewport, timezoneId: 'America/Sao_Paulo' });
    await page.addInitScript((initial) => {
      window.__wa = { isAdmin: true, visible: true, aiEnabled: true, status: 'none', phone: null, others: [], messages: [], reads: 0, ...initial };
    }, state);
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
    await page.goto('http://127.0.0.1:' + server.httpServer.address().port);
    if (dark) await page.evaluate(() => document.body.classList.add('dark'));
    return page;
  };
  const shot = async (page, name) => { if (shots) { await page.waitForTimeout(350); await page.screenshot({ path: join(shots, name + '.png') }); } };
  const others = [{ userId: 'u2', name: 'Bruno Lima', phone: '5514933330000', connected: true }, { userId: 'u3', name: 'Carla Dias', phone: '5514944440000', connected: false }];

  // ─── Administrador: ícone acima do chat e conexão ──────────────────────────
  const page = await open({ width: 1280, height: 800 });
  const icon = page.getByRole('button', { name: /^Agente no WhatsApp/ });
  await icon.waitFor();
  const chat = page.getByRole('button', { name: 'Abrir assistente de dados' });
  await chat.waitFor();
  const [above, below] = [await icon.boundingBox(), await chat.boundingBox()];
  assert.ok(above.y + above.height <= below.y, 'O ícone do WhatsApp fica acima do chat');
  assert.ok(Math.abs(above.x - below.x) <= 1, 'Alinhados na mesma coluna');
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('[data-dashboard-main]')).paddingBottom), '136px');
  assert.match(await icon.getAttribute('aria-label'), /não conectado/);
  await shot(page, '01-icone');

  await icon.click();
  const dialog = page.getByRole('dialog', { name: 'Agente no WhatsApp' });
  await dialog.getByText('Seu WhatsApp não está conectado').waitFor();
  const connect = dialog.getByRole('button', { name: 'Conectar meu WhatsApp' });
  assert.equal(await connect.isDisabled(), true);
  await shot(page, '02-conectar');
  await dialog.getByRole('checkbox').check();
  await connect.click();
  await dialog.getByAltText('QR Code para conectar o seu WhatsApp').waitFor();
  assert.equal(await page.evaluate(() => window.__wa.accepted), true);
  await shot(page, '03-qrcode');

  // O painel percebe a conexão sozinho e o ícone muda.
  await page.evaluate((list) => Object.assign(window.__wa, { status: 'connected', phone: '5514911110000', others: list }), others);
  await dialog.getByRole('link', { name: 'Abrir a conversa' }).waitFor({ timeout: 6000 });
  assert.equal(await dialog.getByRole('link', { name: 'Abrir a conversa' }).getAttribute('href'), 'https://wa.me/5514911110000');
  await dialog.getByText('Seu número: (14) 91111-0000').waitFor();
  assert.match(await icon.getAttribute('aria-label'), /\(conectado\)/);
  await dialog.getByText('Outras pessoas da empresa (2)').waitFor();
  await dialog.getByText(/desconectado/).waitFor();
  await shot(page, '04-conectado');

  // Sem nada pendente, para de consultar o servidor.
  const reads = await page.evaluate(() => window.__wa.reads);
  await page.waitForTimeout(5000);
  assert.equal(await page.evaluate(() => window.__wa.reads), reads);

  await dialog.getByRole('button', { name: 'Desconectar Bruno Lima' }).click();
  await page.getByText(/O WhatsApp de Bruno Lima deixa/).waitFor();
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await page.waitForFunction(() => window.__wa.disconnected === 'u2');
  await dialog.getByRole('button', { name: 'Desconectar', exact: true }).click();
  await page.getByRole('button', { name: 'Confirmar' }).click();
  await dialog.getByText('Seu WhatsApp não está conectado').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  if (await dialog.count()) { await dialog.getByRole('button', { name: 'Fechar' }).click(); }
  await dialog.waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label')?.startsWith('Agente no WhatsApp'));
  await page.close();

  // ─── Usuário comum, celular, modo escuro ───────────────────────────────────
  const phone = await open({ width: 360, height: 640 }, { isAdmin: false, others }, true);
  await phone.getByRole('button', { name: /^Agente no WhatsApp/ }).click();
  const sheet = phone.getByRole('dialog', { name: 'Agente no WhatsApp' });
  // Quem não é administrador conecta o próprio número, sem ver os dos outros.
  await sheet.getByRole('button', { name: 'Conectar meu WhatsApp' }).waitFor();
  assert.equal(await sheet.getByText(/Outras pessoas/).count(), 0);
  await phone.evaluate(() => Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => null))));
  const box = await sheet.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 360 && box.y >= 0 && box.y + box.height <= 640, 'O painel cabe na tela');
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth <= 360), true);
  await shot(phone, '05-celular');
  await phone.close();

  // Sem permissão ou sem configuração, nada aparece.
  const hidden = await open({ width: 1280, height: 800 }, { visible: false });
  await hidden.getByRole('button', { name: 'Abrir assistente de dados' }).waitFor();
  assert.equal(await hidden.getByRole('button', { name: /WhatsApp/ }).count(), 0);
  assert.equal(await hidden.evaluate(() => getComputedStyle(document.querySelector('[data-dashboard-main]')).paddingBottom), '80px');

  assert.deepEqual(errors, []);
  console.log('Agente do WhatsApp: interface ok.');
} finally {
  await browser?.close();
  await server?.close();
  assert.equal(dirname(fixture), root);
  assert.ok(basename(fixture).startsWith('.whatsapp-ui-'));
  rmSync(fixture, { recursive: true, force: true });
}
