import crypto from 'node:crypto';
import { env } from './env';

/**
 * Подписанные токены (как маленький JWT).
 * session — вход артиста; pay — страница оплаты одного заказа во внешнем браузере;
 * file — скачивание одного файла по ссылке.
 */
export type TokenScope = 'session' | 'pay' | 'file';

export interface TokenPayload {
  sub: string;
  scope: TokenScope;
  /** id заказа (для pay) или файла (для file) */
  ref?: string;
  exp: number;
}

const b64url = (buf: Buffer | string) =>
  Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

function sign(body: string): string {
  return b64url(crypto.createHmac('sha256', env.sessionSecret).update(body).digest());
}

export function signToken(payload: Omit<TokenPayload, 'exp'>, ttlSeconds: number): string {
  const body = b64url(
    JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds }),
  );
  return `${body}.${sign(body)}`;
}

export function verifyToken(token: string | null | undefined, scope: TokenScope): TokenPayload | null {
  if (!token) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = sign(body);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'),
    ) as TokenPayload;
    if (payload.scope !== scope) return null;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export const SESSION_TTL = 60 * 60 * 24 * 30; // 30 дней
export const PAY_TTL = 60 * 60 * 24 * 3; // 3 дня
export const FILE_TTL = 60 * 60 * 6; // 6 часов
