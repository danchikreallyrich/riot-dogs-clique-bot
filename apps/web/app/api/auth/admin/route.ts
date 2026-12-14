import { getWebAdmin, grantOwner, signToken, verifyAdminPassword, SESSION_TTL } from '@rdc/core';
import { publicUser, readJson, route } from '@/lib/server/http';

/**
 * Вход в админку по паролю команды.
 * Внутри Telegram — аккаунт человека получает роль «Владелец».
 * Из обычного браузера — выдаём вход под общим аккаунтом «Админ (браузер)».
 */
export const POST = route(
  async ({ req, user }) => {
    const { password } = await readJson<{ password?: string }>(req);
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'local';
    // В Telegram считаем попытки по аккаунту, из браузера — по IP и общим счётчиком
    await verifyAdminPassword(user && user.telegramId > 0 ? [`u:${user.id}`] : [`ip:${ip}`, 'global:web'], password ?? '');
    if (user && user.telegramId > 0) {
      const updated = await grantOwner(user);
      return { user: publicUser(updated) };
    }
    const admin = await getWebAdmin();
    return { token: signToken({ sub: admin.id, scope: 'session' }, SESSION_TTL), user: publicUser(admin) };
  },
  { auth: 'optional' },
);
