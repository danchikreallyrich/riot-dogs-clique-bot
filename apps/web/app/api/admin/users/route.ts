import { AppError, listUsers, setUserRole } from '@rdc/core';
import { userRole, type UserRole } from '@rdc/db/schema';
import { publicUser, readJson, route } from '@/lib/server/http';

export const GET = route(
  async ({ req }) => {
    const url = new URL(req.url);
    const role = url.searchParams.get('role');
    const users = await listUsers({
      q: url.searchParams.get('q') || undefined,
      role: role && userRole.enumValues.includes(role as UserRole) ? (role as UserRole) : undefined,
    });
    return { users: users.map((u) => ({ ...publicUser(u), botStarted: u.botStarted, createdAt: u.createdAt })) };
  },
  { auth: 'manager' },
);

export const POST = route(
  async ({ req, user }) => {
    const b = await readJson<{ userId: string; role: string }>(req);
    if (!userRole.enumValues.includes(b.role as UserRole)) throw new AppError('Неизвестная роль');
    return { user: publicUser(await setUserRole(user!, b.userId, b.role as UserRole)) };
  },
  { auth: 'manager' },
);
