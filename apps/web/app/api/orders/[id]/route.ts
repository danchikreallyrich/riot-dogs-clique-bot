import { getOrderView } from '@rdc/core';
import { route } from '@/lib/server/http';

export const GET = route<{ id: string }>(async ({ params, user }) => getOrderView(user!, params.id));
