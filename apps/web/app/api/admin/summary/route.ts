import { adminStats, getSettings } from '@rdc/core';
import { route } from '@/lib/server/http';

export const GET = route(
  async ({ user }) => ({ stats: await adminStats(user!), currency: (await getSettings()).currency }),
  { auth: 'staff' },
);
