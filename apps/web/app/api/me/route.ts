import { updateProfile } from '@rdc/core';
import { publicUser, readJson, route } from '@/lib/server/http';

export const GET = route(async ({ user }) => ({ user: publicUser(user!) }));

export const PATCH = route(async ({ req, user }) => {
  const body = await readJson<{ artistName?: string }>(req);
  return { user: publicUser(await updateProfile(user!.id, { artistName: body.artistName })) };
});
