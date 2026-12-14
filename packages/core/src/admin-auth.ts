import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { getDb, settings, users, type User } from '@rdc/db';
import { env } from './env';
import { AppError, forbidden } from './errors';

/**
 * Вход в админку по паролю.
 * Пароль задаётся на сервере (ADMIN_PASSWORD), потом его можно сменить в админке → Настройки.
 * Кто ввёл верный пароль внутри Telegram — его аккаунт получает роль «Владелец».
 * Из обычного браузера — входит общий аккаунт «Админ (браузер)».
 */

const HASH_KEY = 'adminPasswordHash';
/** Ненастоящий Telegram ID для входа из браузера (настоящие ID всегда положительные). */
export const WEB_ADMIN_TELEGRAM_ID = -1;

const MAX_ATTEMPTS = 8;
const WINDOW_MS = 15 * 60 * 1000;
const attempts = new Map<string, { count: number; resetAt: number }>();

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 32);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

function checkHash(password: string, stored: string): boolean {
  const [saltHex, hashHex] = stored.split(':');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

async function storedHash(): Promise<string | null> {
  const [row] = await getDb().select().from(settings).where(eq(settings.key, HASH_KEY)).limit(1);
  return typeof row?.value === 'string' ? row.value : null;
}

export async function isAdminPasswordSet(): Promise<boolean> {
  return !!env.adminPassword || !!(await storedHash());
}

/**
 * Проверяет пароль. keys — от кого попытка (пользователь, IP и общий счётчик для браузера),
 * чтобы пароль нельзя было подобрать перебором.
 */
export async function verifyAdminPassword(keys: string | string[], password: string): Promise<void> {
  const list = Array.isArray(keys) ? keys : [keys];
  const now = Date.now();
  const limitFor = (key: string) => (key.startsWith('global') ? MAX_ATTEMPTS * 4 : MAX_ATTEMPTS);
  for (const key of list) {
    const entry = attempts.get(key);
    if (entry && entry.resetAt > now && entry.count >= limitFor(key)) {
      const min = Math.ceil((entry.resetAt - now) / 60000);
      throw new AppError(`Слишком много попыток. Попробуй через ${min} мин.`, 429);
    }
  }
  const pw = (password ?? '').trim();
  if (!pw) throw new AppError('Введи пароль');

  const stored = await storedHash();
  let ok: boolean;
  if (stored) ok = checkHash(pw, stored);
  else if (env.adminPassword) ok = safeEqual(pw, env.adminPassword);
  else throw new AppError('Пароль админки ещё не задан на сервере (переменная ADMIN_PASSWORD).', 503);

  if (!ok) {
    for (const key of list) {
      const entry = attempts.get(key);
      const fresh = !entry || entry.resetAt <= now;
      attempts.set(key, { count: fresh ? 1 : entry!.count + 1, resetAt: fresh ? now + WINDOW_MS : entry!.resetAt });
    }
    throw new AppError('Неверный пароль', 401);
  }
  for (const key of list) if (!key.startsWith('global')) attempts.delete(key);
}

/** Аккаунт из Telegram, который ввёл пароль, становится владельцем. */
export async function grantOwner(user: User): Promise<User> {
  if (user.role === 'owner') return user;
  const [row] = await getDb()
    .update(users)
    .set({ role: 'owner', updatedAt: new Date() })
    .where(eq(users.id, user.id))
    .returning();
  return row;
}

/** Общий аккаунт для входа в админку из обычного браузера. */
export async function getWebAdmin(): Promise<User> {
  const [row] = await getDb()
    .insert(users)
    .values({ telegramId: WEB_ADMIN_TELEGRAM_ID, firstName: 'Админ (браузер)', role: 'owner' })
    .onConflictDoUpdate({
      target: users.telegramId,
      set: { role: 'owner', isBlocked: false, lastSeenAt: new Date(), updatedAt: new Date() },
    })
    .returning();
  return row;
}

export async function changeAdminPassword(actor: User, password: string): Promise<void> {
  if (actor.role !== 'owner') throw forbidden('Сменить пароль может только владелец');
  const pw = (password ?? '').trim();
  if (pw.length < 4) throw new AppError('Пароль — минимум 4 символа');
  if (pw.length > 100) throw new AppError('Слишком длинный пароль');
  const value = hashPassword(pw);
  await getDb()
    .insert(settings)
    .values({ key: HASH_KEY, value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
}
