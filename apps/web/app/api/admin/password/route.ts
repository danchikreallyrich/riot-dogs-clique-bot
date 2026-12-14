import { changeAdminPassword } from '@rdc/core';
import { readJson, route } from '@/lib/server/http';

/** Смена пароля админки (только владелец). */
export const PUT = route(
  async ({ req, user }) => {
    const { password } = await readJson<{ password?: string }>(req);
    await changeAdminPassword(user!, password ?? '');
    return { ok: true };
  },
  { auth: 'manager' },
);
