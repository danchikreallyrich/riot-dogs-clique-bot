import { getPublicBeat, getSettings } from '@rdc/core';
import { route } from '@/lib/server/http';

export const GET = route<{ id: string }>(async ({ params }) => ({ beat: await getPublicBeat(params.id), currency: (await getSettings()).currency }), {
  auth: 'none',
});
