'use client';

import Link from 'next/link';
import { formatDate, ORDER_TYPE_LABEL, type OrderStatus, type OrderType } from '@rdc/core/labels';
import { Money, StatusBadge } from './ui';

export interface OrderListItem {
  id: string;
  number: number;
  type: OrderType;
  status: OrderStatus;
  title: string;
  amount: number;
  currency: string;
  createdAt: string;
  artistName?: string;
  artistUsername?: string | null;
  engineerName?: string | null;
}

export function OrderCard({ order, href, staff }: { order: OrderListItem; href: string; staff?: boolean }) {
  return (
    <Link href={href} className="card order-card">
      <div className="spread">
        <span className="order-num">
          #{order.number} · {ORDER_TYPE_LABEL[order.type]}
        </span>
        <StatusBadge status={order.status} artist={!staff} />
      </div>
      <strong>{order.title}</strong>
      <div className="spread">
        <span className="muted small">
          {staff && order.artistName ? `${order.artistName} · ` : ''}
          {staff && order.engineerName ? `🎚 ${order.engineerName} · ` : ''}
          {formatDate(order.createdAt)}
        </span>
        {order.amount > 0 ? <Money amount={order.amount} currency={order.currency} /> : <span className="muted small">цена не назначена</span>}
      </div>
    </Link>
  );
}
