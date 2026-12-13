import fs from 'node:fs';
import path from 'node:path';
import { config } from 'dotenv';

let loaded = false;
let rootCache: string | undefined;

/** Корень проекта — папка, где лежит главный package.json с workspaces. */
export function findProjectRoot(): string {
  if (rootCache) return rootCache;
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    const pkg = path.join(dir, 'package.json');
    if (fs.existsSync(pkg)) {
      try {
        const json = JSON.parse(fs.readFileSync(pkg, 'utf8')) as { workspaces?: unknown };
        if (json.workspaces) return (rootCache = dir);
      } catch {
        /* битый package.json — идём выше */
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return (rootCache = process.cwd());
}

/** Ищет файл .env в корне проекта (поднимаясь вверх от текущей папки) и загружает его. */
export function loadRootEnv(): void {
  if (loaded) return;
  loaded = true;
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    const candidate = path.join(dir, '.env');
    if (fs.existsSync(candidate)) {
      config({ path: candidate, quiet: true });
      return;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
}
