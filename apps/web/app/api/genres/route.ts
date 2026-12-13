import { listGenres } from '@rdc/core';
import { route } from '@/lib/server/http';

export const GET = route(async () => ({ genres: await listGenres() }), { auth: 'none' });
