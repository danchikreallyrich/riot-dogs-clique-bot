import { NextResponse } from 'next/server';
import { AppError, canManage, getUserById, isStaff, verifyToken } from '@rdc/core';
import type { User } from '@rdc/db';

export type AuthMode = 'none' | 'optional' | 'user' | 'staff' | 'manager';

export interface RouteCtx<P> {
  req: Request;
  user: User | null;
  params: P;
  /** Если человек пришёл по ссылке оплаты — id заказа, к которому есть доступ. */
  payOrderId: string | null;
}

async function resolveUser(req: Request): Promise<{ user: User | null; payOrderId: string | null }> {
  const auth = req.headers.get('authorization');
  const bearer = auth?.startsWith('Bearer ') ? auth.slice(7) : null;
  const session = verifyToken(bearer, 'session');
  if (session) {
    const user = await getUserById(session.sub);
    if (user && !user.isBlocked) return { user, payOrderId: null };
  }
  const pay = verifyToken(req.headers.get('x-pay-token'), 'pay');
  if (pay) {
    const user = await getUserById(pay.sub);
    if (user && !user.isBlocked) return { user, payOrderId: pay.ref ?? null };
  }
  return { user: null, payOrderId: null };
}

/**
 * Обёртка для API: проверяет вход и права, превращает ошибки в понятный JSON.
 * auth: 'user' — нужен вход; 'staff' — команда; 'manager' — менеджер/владелец.
 * Вход по ссылке оплаты (pay-токен) пускает только туда, где allowPayToken = true.
 */
export function route<P = Record<string, string>>(
  handler: (ctx: RouteCtx<P>) => Promise<unknown>,
  opts: { auth?: AuthMode; allowPayToken?: boolean } = {},
) {
  const mode = opts.auth ?? 'user';
  return async (req: Request, context: { params: Promise<P> }) => {
    try {
      const params = (context?.params ? await context.params : {}) as P;
      let { user, payOrderId } = mode === 'none' ? { user: null, payOrderId: null } : await resolveUser(req);
      if (payOrderId && !opts.allowPayToken) {
        user = null;
        payOrderId = null;
      }
      if (mode !== 'none' && mode !== 'optional' && !user) throw new AppError('Нужно войти через Telegram', 401);
      if (mode === 'staff' && !isStaff(user!.role)) throw new AppError('Только для команды', 403);
      if (mode === 'manager' && !canManage(user!.role)) throw new AppError('Только для менеджеров', 403);

      const result = await handler({ req, user, params, payOrderId });
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true }, { headers: { 'cache-control': 'no-store' } });
    } catch (err) {
      if (err instanceof AppError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      console.error('[api]', err);
      return NextResponse.json({ error: 'Что-то пошло не так. Попробуй ещё раз.' }, { status: 500 });
    }
  };
}

export async function readJson<T = Record<string, any>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new AppError('Некорректный запрос');
  }
}

/** Что из профиля можно отдавать в браузер. */
export function publicUser(u: User) {
  return {
    id: u.id,
    telegramId: u.telegramId,
    username: u.username,
    firstName: u.firstName,
    lastName: u.lastName,
    artistName: u.artistName,
    photoUrl: u.photoUrl,
    role: u.role,
  };
}
