import { adminListBeats, adminSaveBeat, getSettings, publicFileUrl } from '@rdc/core';
import { readJson, route } from '@/lib/server/http';

export const GET = route(
  async () => {
    const [beats, settings] = await Promise.all([adminListBeats(), getSettings()]);
    return {
      currency: settings.currency,
      beats: beats.map((b) => ({ ...b, coverUrl: publicFileUrl(b.coverFileId), previewUrl: publicFileUrl(b.previewFileId) })),
    };
  },
  { auth: 'manager' },
);

export const POST = route(
  async ({ req, user }) => ({ id: await adminSaveBeat(user!, null, await readJson(req)) }),
  { auth: 'manager' },
);
