import pg from 'pg';
import { MongoClient } from 'mongodb';
import { queueUrls } from './databases.mjs';
import { transferBatch } from './transfer.mjs';

for (const name of ['DATABASE_URL', 'MONGODB_LOGS_URI', 'MONGODB_LOGS_DATABASE']) {
  if (!process.env[name]) throw new Error(`Missing ${name}`);
}
const once = process.argv.includes('--once');
// PostgreSQL timestamp without timezone stores audit times in UTC.
pg.types.setTypeParser(1114, value => new Date(value.replace(' ', 'T') + 'Z'));
const mongo = new MongoClient(process.env.MONGODB_LOGS_URI, { serverSelectionTimeoutMS: 5000 });
let stopping = false;
process.on('SIGTERM', () => { stopping = true; });
process.on('SIGINT', () => { stopping = true; });

async function withDatabase(url, work) {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 10000 });
  client.on('error', () => {}); // The pending query already rejects; an idle drop must not kill the process.
  await client.connect();
  try { return await work(client); } finally { await client.end().catch(() => {}); }
}
// One failing queue must not hold back the others. Its entries stay pending.
async function attempt(work, fallback) {
  try { return await work(); } catch (error) {
    console.error('Log transfer failed; pending entries retained:', error.code || error.name);
    if (once) throw error;
    return fallback;
  }
}
try {
  await mongo.connect();
  const logs = mongo.db(process.env.MONGODB_LOGS_DATABASE).collection('audit_logs');
  await logs.createIndexes([
    { key: { company_id: 1, created_at: -1, id: -1 } },
    { key: { company_id: 1, user_email: 1, created_at: -1 } },
    { key: { company_id: 1, action: 1, created_at: -1 } },
    { key: { company_id: 1, table_name: 1, created_at: -1 } },
  ]);
  do {
    let count = 0;
    // One short connection at a time, however many companies have their own database.
    const urls = await attempt(() => withDatabase(process.env.DATABASE_URL, central => queueUrls(central, process.env.DATABASE_URL)), []);
    for (const url of urls) {
      if (stopping) break;
      count += await attempt(() => withDatabase(url, client => transferBatch(client, logs)), 0);
    }
    if (count) console.log(`Logs transferred: ${count}`);
    if (once && !count) break;
    if (count) continue;
    await new Promise(resolve => setTimeout(resolve, 2000));
  } while (!stopping);
} finally { await mongo.close(); }
