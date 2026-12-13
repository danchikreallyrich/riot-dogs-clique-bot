import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export type Db = PostgresJsDatabase<typeof schema>;

const globalForDb = globalThis as unknown as { __rdcDb?: Db; __rdcSql?: postgres.Sql };

/** Подключение создаётся при первом обращении, поэтому сборка не требует базы. */
export function getDb(): Db {
  if (globalForDb.__rdcDb) return globalForDb.__rdcDb;
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL не задан. Добавь его в файл .env в корне проекта.');
  }
  const sql = postgres(url, { max: Number(process.env.DATABASE_POOL_SIZE ?? 10) });
  const db = drizzle(sql, { schema });
  globalForDb.__rdcSql = sql;
  globalForDb.__rdcDb = db;
  return db;
}

export async function closeDb(): Promise<void> {
  await globalForDb.__rdcSql?.end({ timeout: 5 });
  globalForDb.__rdcSql = undefined;
  globalForDb.__rdcDb = undefined;
}
