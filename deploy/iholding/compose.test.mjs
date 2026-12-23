import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const temp = mkdtempSync(join(tmpdir(), 'iholding-compose-'));
const envFile = join(temp, 'validation.env');
const composeFile = join(root, 'docker-compose.iholding.yml');
const dummyEnv = readFileSync(join(root, '.env.iholding.example'), 'utf8')
  .replace(/^MINIO_IMAGE=.*$/m, 'MINIO_IMAGE=minio/minio:validation-only')
  .replace(/^MINIO_MC_IMAGE=.*$/m, 'MINIO_MC_IMAGE=iholding-mc:2025-08-13')
  .replace(/^(POSTGRES_PASSWORD|MONGODB_LOGS_PASSWORD|JWT_SECRET|CRON_SECRET|MINIO_ROOT_PASSWORD|MINIO_SECRET_KEY|PLUGGY_CLIENT_ID|PLUGGY_CLIENT_SECRET)=$/gm, '$1=validation_only_0123456789')
  .replace(/^PLUGGY_OAUTH_REDIRECT_URL=$/m, 'PLUGGY_OAUTH_REDIRECT_URL="https://iholding.com.br/dashboard/instituicoes-financeiras?openFinance=1"');
writeFileSync(join(temp, 'config.json'), '{}');
writeFileSync(envFile, dummyEnv);
const args = ['--config', temp, 'compose', '--env-file', envFile, '-f', composeFile, 'config'];
// Variáveis do runner (como JWT_SECRET de build) prevalecem sobre --env-file.
// O teste deve avaliar somente o arquivo de configuração que ele próprio cria.
const fixtureEnv = { ...process.env };
for (const [, key] of dummyEnv.matchAll(/^([A-Z][A-Z0-9_]*)=/gm)) delete fixtureEnv[key];

test('Compose resolve isolamento, conexoes internas, rotas e volumes sem motor Docker', () => {
  try {
    const config = JSON.parse(execFileSync('docker', [...args, '--format', 'json'], { encoding: 'utf8', env: fixtureEnv }));
    assert.equal(config.name, 'iholding');
    for (const service of Object.values(config.services)) {
      assert.ok(!service.ports?.length, 'nenhum servico deve publicar porta na VPS');
      assert.ok(!service.container_name, 'nomes devem ser gerenciados pelo projeto');
      assert.ok(!service.env_file, 'nao carregar .env da Nairim');
    }
    for (const volume of Object.values(config.volumes)) {
      assert.ok(volume.name.startsWith('iholding_'));
      assert.ok(!volume.external);
    }
    assert.equal(config.networks.default.name, 'iholding_default');
    assert.equal(config.networks['traefik-public'].external, true);
    const front = config.services['iholding-front'];
    assert.equal(front.build.args.NEXT_PUBLIC_COMPANY_SLUG, 'iholding');
    assert.equal(front.environment.BASE_URL, 'https://iholding.com.br');
    assert.equal(front.environment.PLUGGY_CLIENT_ID, 'validation_only_0123456789');
    assert.equal(front.environment.PLUGGY_CLIENT_SECRET, 'validation_only_0123456789');
    assert.equal(front.environment.PLUGGY_OAUTH_REDIRECT_URL, 'https://iholding.com.br/dashboard/instituicoes-financeiras?openFinance=1');
    assert.equal(front.environment.MINIO_PUBLIC_URL, 'https://cdn.iholding.com.br');
    assert.equal(new URL(front.environment.DATABASE_URL).hostname, 'iholding-postgres');
    assert.equal(new URL(front.environment.MONGODB_LOGS_URI).hostname, 'iholding-mongodb');
    assert.ok(!('BOOTSTRAP_ADMIN_PASSWORD' in front.environment));
    assert.ok(!('MINIO_ROOT_PASSWORD' in front.environment));
    // Sem o setup-ai.sh, o assistente fica desligado; a chave só chega ao front.
    assert.equal(front.environment.AI_CHAT_ENABLED, 'false');
    assert.equal(front.environment.DEEPSEEK_API_KEY, '');
    assert.ok(!('DEEPSEEK_API_KEY' in config.services['iholding-logs-worker'].environment));
    // Sem o setup-whatsapp.sh, o agente fica desligado e a Evolution nem sobe.
    assert.equal(front.environment.WHATSAPP_AGENT_ENABLED, 'false');
    assert.equal(front.environment.EVOLUTION_API_KEY, '');
    assert.ok(!('iholding-evolution' in config.services));
    const whatsapp = JSON.parse(execFileSync('docker', [...args.slice(0, -1), '--profile', 'whatsapp', 'config', '--format', 'json'], { encoding: 'utf8', env: fixtureEnv })).services;
    const evolution = whatsapp['iholding-evolution'];
    assert.match(evolution.image, /-nairim$/, 'a imagem original le conversas de terceiros');
    assert.equal(new URL(front.environment.EVOLUTION_API_URL).hostname, 'iholding-evolution');
    assert.equal(new URL(evolution.environment.DATABASE_CONNECTION_URI).pathname, '/iholding_evolution');
    for (const service of [evolution, whatsapp['iholding-evolution-redis']]) {
      assert.ok(!service.ports?.length && !service.container_name && !service.labels, 'Evolution so na rede interna');
      assert.deepEqual(Object.keys(service.networks), ['default']);
    }
    assert.equal(front.labels['traefik.http.routers.iholding-front.rule'], 'Host(`iholding.com.br`)');
    assert.equal(front.depends_on['iholding-migrate'].condition, 'service_completed_successfully');
    const worker = config.services['iholding-logs-worker'];
    assert.ok(!('PLUGGY_CLIENT_SECRET' in worker.environment));
    assert.equal(worker.environment.DATABASE_URL, front.environment.DATABASE_URL);
    assert.equal(worker.environment.MONGODB_LOGS_URI, front.environment.MONGODB_LOGS_URI);
    assert.equal(worker.environment.MONGODB_LOGS_DATABASE, 'iholding_logs');
    // O armazenamento nao tem rota na internet: os arquivos abrem por /api/files.
    const minio = config.services['iholding-minio'];
    assert.deepEqual([minio.labels, minio.ports?.length ?? 0], [{ 'traefik.enable': 'false' }, 0]);
    assert.equal(config.services['iholding-postgres'].networks['traefik-public'], undefined);
    assert.equal(config.services['iholding-mongodb'].networks['traefik-public'], undefined);
    assert.equal(config.services['iholding-storage-init'].image, 'iholding-mc:2025-08-13');

    writeFileSync(envFile, dummyEnv.replace(/^JWT_SECRET=.*$/m, 'JWT_SECRET='));
    assert.throws(() => execFileSync('docker', [...args, '--quiet'], { encoding: 'utf8', stdio: 'pipe', env: fixtureEnv }), /Configure JWT_SECRET/);
  } finally {
    // Caminho criado por mkdtemp, sempre dentro do diretorio temporario.
    rmSync(temp, { recursive: true, force: true });
  }
});
