import path from 'node:path';
import { loadRootEnv, findProjectRoot } from '@rdc/db';

loadRootEnv();

const DEV_SECRET = 'dev-only-secret-change-me-in-production';

function list(value: string | undefined): number[] {
  return (value ?? '')
    .split(/[\s,;]+/)
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
}

/** Все настройки из файла .env в одном месте. */
export const env = {
  get isProd() {
    return process.env.NODE_ENV === 'production';
  },
  /** Токен бота от @BotFather. Без него сайт работает, но не шлёт уведомления. */
  get botToken() {
    return process.env.BOT_TOKEN?.trim() ?? '';
  },
  /** Адрес мини-приложения, например https://riotdogs.example.com */
  get webappUrl() {
    return (process.env.WEBAPP_URL ?? 'http://localhost:3000').trim().replace(/\/+$/, '');
  },
  /** Telegram разрешает кнопки мини-приложения только с https-адресом. */
  get webappIsHttps() {
    return this.webappUrl.startsWith('https://');
  },
  get sessionSecret() {
    const s = process.env.SESSION_SECRET?.trim();
    if (s && s.length >= 32) return s;
    if (this.isProd) {
      throw new Error('SESSION_SECRET должен быть задан в .env (минимум 32 символа).');
    }
    return DEV_SECRET;
  },
  /** Telegram ID владельцев — они автоматически получают роль «Владелец». */
  get ownerTelegramIds() {
    return list(process.env.OWNER_TELEGRAM_IDS);
  },
  get uploadDir() {
    const dir = process.env.UPLOAD_DIR?.trim();
    const root = findProjectRoot();
    return dir ? path.resolve(root, dir) : path.join(root, '.data', 'uploads');
  },
  get maxUploadBytes() {
    const mb = Number(process.env.MAX_UPLOAD_MB ?? 2048);
    return (Number.isFinite(mb) && mb > 0 ? mb : 2048) * 1024 * 1024;
  },
  /** Только для разработки: вход в мини-приложение из обычного браузера под этим Telegram ID. */
  get devLoginTelegramId() {
    if (this.isProd) return 0;
    return list(process.env.DEV_LOGIN_TELEGRAM_ID)[0] ?? 0;
  },
};
