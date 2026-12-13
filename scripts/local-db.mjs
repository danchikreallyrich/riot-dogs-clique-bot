/**
 * Локальная база PostgreSQL для разработки — без установки Postgres.
 * Запуск: npm run db:local  (окно не закрывать, пока работаешь)
 * Данные хранятся в папке .data/pg
 *
 * В .env должно быть:
 *   DATABASE_URL=postgres://postgres:postgres@localhost:5433/rdc
 */
import fs from 'node:fs';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const dataDir = path.join(root, '.data', 'pg');
const firstRun = !fs.existsSync(path.join(dataDir, 'PG_VERSION'));

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: 'postgres',
  password: 'postgres',
  port: 5433,
  persistent: true,
  onLog: () => {},
});

if (firstRun) {
  console.log('Создаю локальную базу (только в первый раз)…');
  await pg.initialise();
}
await pg.start();
if (firstRun) await pg.createDatabase('rdc');

console.log('✓ База работает: postgres://postgres:postgres@localhost:5433/rdc');
console.log('  Не закрывай это окно. Остановить — Ctrl+C.');

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
