import { getSettings, listPublishedBeats } from '@rdc/core';
import { route } from '@/lib/server/http';

export const GET = route(
  async ({ req }) => {
    const url = new URL(req.url);
    const { currency } = await getSettings();
    return {
      currency,
      beats: await listPublishedBeats({
        genre: url.searchParams.get('genre') || undefined,
        q: url.searchParams.get('q') || undefined,
        offset: Number(url.searchParams.get('offset') ?? 0) || 0,
      }),
    };
  },
  { auth: 'none' },
);
