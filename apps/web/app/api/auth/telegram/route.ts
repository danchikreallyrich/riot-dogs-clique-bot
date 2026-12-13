import { AppError, signToken, upsertTelegramUser, validateInitData, SESSION_TTL } from '@rdc/core';
import { publicUser, readJson, route } from '@/lib/server/http';

/** Вход из мини-приложения: проверяем подпись Telegram и выдаём токен сессии. */
export const POST = route(
  async ({ req }) => {
    const { initData } = await readJson<{ initData?: string }>(req);
    if (!initData) throw new AppError('Открой приложение через бота в Telegram', 401);
    const tg = validateInitData(initData);
    const user = await upsertTelegramUser(tg);
    if (user.isBlocked) throw new AppError('Доступ закрыт', 403);
    return { token: signToken({ sub: user.id, scope: 'session' }, SESSION_TTL), user: publicUser(user) };
  },
  { auth: 'none' },
);
