import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { loadRootEnv } from './env';
import { getDb, closeDb } from './client';

loadRootEnv();

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(here, '../migrations');

await migrate(getDb(), { migrationsFolder });
console.log('✓ База обновлена до последней версии');
await closeDb();
