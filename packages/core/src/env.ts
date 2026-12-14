import crypto from 'node:crypto';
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
    const explicit = process.env.WEBAPP_URL?.trim();
    if (explicit) return explicit.replace(/\/+$/, '');
    // На Railway адрес берётся сам из сгенерированного домена
    const railway = process.env.RAILWAY_PUBLIC_DOMAIN?.trim();
    if (railway) return `https://${railway}`;
    return 'http://localhost:3000';
  },
  /** Telegram разрешает кнопки мини-приложения только с https-адресом. */
  get webappIsHttps() {
    return this.webappUrl.startsWith('https://');
  },
  get sessionSecret() {
    const s = process.env.SESSION_SECRET?.trim();
    if (s && s.length >= 32) return s;
    // Если отдельный секрет не задан — выводим его из токена бота (он и так секретный)
    if (this.botToken) return crypto.createHash('sha256').update(`rdc-session|${this.botToken}`).digest('hex');
    if (this.isProd) {
      throw new Error('Нужен BOT_TOKEN (или SESSION_SECRET длиной от 32 символов).');
    }
    return DEV_SECRET;
  },
  /** Пароль для входа в админку. Потом его можно сменить в админке → Настройки. */
  get adminPassword() {
    return process.env.ADMIN_PASSWORD?.trim() ?? '';
  },
  /** Текст кнопки меню слева от поля ввода в чате с ботом. */
  get menuButtonText() {
    return (process.env.MENU_BUTTON_TEXT?.trim() || 'RDC').slice(0, 64);
  },
  /** Telegram ID владельцев — они автоматически получают роль «Владелец». */
  get ownerTelegramIds() {
    return list(process.env.OWNER_TELEGRAM_IDS);
  },
  get uploadDir() {
    const dir = process.env.UPLOAD_DIR?.trim();
    const root = findProjectRoot();
    if (dir) return path.resolve(root, dir);
    // На Railway файлы хранятся на подключённом диске (Volume), чтобы не пропадали при обновлениях
    const volume = process.env.RAILWAY_VOLUME_MOUNT_PATH?.trim();
    if (volume) return path.join(volume, 'uploads');
    return path.join(root, '.data', 'uploads');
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
