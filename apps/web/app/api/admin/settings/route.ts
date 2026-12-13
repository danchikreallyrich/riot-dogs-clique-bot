import { getSettings, updateSettings } from '@rdc/core';
import { readJson, route } from '@/lib/server/http';

export const GET = route(async () => ({ settings: await getSettings() }), { auth: 'manager' });

export const PUT = route(async ({ req }) => ({ settings: await updateSettings(await readJson(req)) }), {
  auth: 'manager',
});
