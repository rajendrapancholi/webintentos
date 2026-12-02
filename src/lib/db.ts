import 'dotenv/config';
import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';
import type { Contract } from '../../prisma/contract.d';
import contractJson from '../../prisma/contract.json' with { type: 'json' };

type DbClient = ReturnType<typeof createDbClient>;

const globalForDb = globalThis as unknown as { db?: DbClient };

function createDbClient() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  return postgres({
    contract: contractFromJson<Contract>(contractJson),
    url,
  });
}

function getClient(): DbClient {
  globalForDb.db ??= createDbClient();
  return globalForDb.db;
}

export const db = new Proxy({} as DbClient, {
  get(_target, prop) {
    const client = getClient();
    const value = Reflect.get(client, prop, client);
    return typeof value === 'function' ? value.bind(client) : value;
  },
});
