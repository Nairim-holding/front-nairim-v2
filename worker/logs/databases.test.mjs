import { test } from 'node:test';
import assert from 'node:assert/strict';
import { queueUrls } from './databases.mjs';

const BASE = 'postgresql://user:p%40ss@db:5432/nairim_db?sslmode=disable';
const central = (ready, names = []) => ({ query: async sql => ({
  rows: sql.includes('to_regclass') ? [{ ready }] : names.map(database_name => ({ database_name })),
}) });

test('sem o registro de bancos, só a fila central', async () => {
  assert.deepEqual(await queueUrls(central(false), BASE), [BASE]);
});
test('visita também o banco de cada empresa, com a mesma credencial e opções', async () => {
  assert.deepEqual(await queueUrls(central(true, ['nairim_db_a_1', 'nairim_db_b_2']), BASE), [
    BASE,
    'postgresql://user:p%40ss@db:5432/nairim_db_a_1?sslmode=disable',
    'postgresql://user:p%40ss@db:5432/nairim_db_b_2?sslmode=disable',
  ]);
});
