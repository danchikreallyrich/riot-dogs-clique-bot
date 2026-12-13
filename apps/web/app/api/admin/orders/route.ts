import { adminListOrders, ORDER_STATUS_ORDER } from '@rdc/core';
import type { OrderStatus, OrderType } from '@rdc/db/schema';
import { route } from '@/lib/server/http';

export const GET = route(
  async ({ req, user }) => {
    const url = new URL(req.url);
    const s = url.searchParams.get('status');
    const t = url.searchParams.get('type');
    const status = s === 'active' || ORDER_STATUS_ORDER.includes(s as OrderStatus) ? (s as OrderStatus | 'active') : undefined;
    const type = t === 'beat' || t === 'mixing' || t === 'distribution' ? (t as OrderType) : undefined;
    return { orders: await adminListOrders(user!, { status, type }) };
  },
  { auth: 'staff' },
);
