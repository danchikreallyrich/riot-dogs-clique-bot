import { AppError, env, signToken, upsertTelegramUser, SESSION_TTL } from '@rdc/core';
import { publicUser, route } from '@/lib/server/http';

/**
 * Только для разработки: вход из обычного браузера без Telegram.
 * Работает, если в .env задан DEV_LOGIN_TELEGRAM_ID и сайт запущен не в продакшене.
 */
export const POST = route(
  async () => {
    const id = env.devLoginTelegramId;
    if (!id) throw new AppError('Открой приложение через бота в Telegram', 401);
    const user = await upsertTelegramUser({ id, first_name: 'Dev', username: 'dev_user' });
    return { token: signToken({ sub: user.id, scope: 'session' }, SESSION_TTL), user: publicUser(user) };
  },
  { auth: 'none' },
);
