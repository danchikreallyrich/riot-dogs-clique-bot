import crypto from 'node:crypto';
import { env } from './env';
import { AppError } from './errors';

export interface TelegramUserData {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  language_code?: string;
}

/**
 * Проверка данных, которые Telegram передаёт мини-приложению (initData).
 * Подпись считается от токена бота, поэтому подделать вход нельзя.
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function validateInitData(initData: string, maxAgeSeconds = 60 * 60 * 24): TelegramUserData {
  const token = env.botToken;
  if (!token) throw new AppError('BOT_TOKEN не задан на сервере', 500);

  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) throw new AppError('Нет подписи Telegram', 401);
  params.delete('hash');

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  const secret = crypto.createHmac('sha256', 'WebAppData').update(token).digest();
  const calculated = crypto.createHmac('sha256', secret).update(dataCheckString).digest('hex');

  const a = Buffer.from(calculated, 'hex');
  const b = Buffer.from(hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new AppError('Подпись Telegram не совпала', 401);
  }

  const authDate = Number(params.get('auth_date'));
  if (!authDate || Date.now() / 1000 - authDate > maxAgeSeconds) {
    throw new AppError('Сессия Telegram устарела, открой приложение заново', 401);
  }

  const userJson = params.get('user');
  if (!userJson) throw new AppError('Telegram не передал пользователя', 401);
  const user = JSON.parse(userJson) as TelegramUserData;
  if (!user?.id) throw new AppError('Telegram не передал пользователя', 401);
  return user;
}

/** Создаёт initData с правильной подписью — нужно только для тестов. */
export function buildTestInitData(user: TelegramUserData, botToken = env.botToken): string {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: 'test',
    user: JSON.stringify(user),
  });
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secret = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  params.set('hash', crypto.createHmac('sha256', secret).update(dataCheckString).digest('hex'));
  return params.toString();
}

/** Вызов Telegram Bot API напрямую (для уведомлений с сайта). */
export async function botApi<T = unknown>(
  method: string,
  payload: Record<string, unknown> | FormData,
): Promise<T> {
  const token = env.botToken;
  if (!token) throw new Error('BOT_TOKEN не задан');
  const isForm = typeof FormData !== 'undefined' && payload instanceof FormData;
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: isForm ? undefined : { 'content-type': 'application/json' },
    body: isForm ? payload : JSON.stringify(payload),
    signal: AbortSignal.timeout(isForm ? 120_000 : 10_000),
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string };
  if (!json.ok) throw new Error(`Telegram ${method}: ${json.description ?? res.status}`);
  return json.result as T;
}

export function escapeHtml(text: unknown): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
