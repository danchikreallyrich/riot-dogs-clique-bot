import { countPlay } from '@rdc/core';
import { route } from '@/lib/server/http';

export const POST = route<{ id: string }>(
  async ({ params }) => {
    if (/^[0-9a-f-]{36}$/.test(params.id)) await countPlay(params.id);
    return { ok: true };
  },
  { auth: 'none' },
);
