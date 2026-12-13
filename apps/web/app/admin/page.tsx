'use client';

import { useState } from 'react';
import { canManage, formatMoney } from '@rdc/core/labels';
import { api } from '@/lib/client/api';
import { useMe } from '@/components/Providers';
import { Chips, Empty, ErrorBox, Spinner, useAsync } from '@/components/ui';
import { OrderCard, type OrderListItem } from '@/components/OrderCard';

const STATUS_FILTERS = [
  { value: 'active', label: 'Активные' },
  { value: 'payment_review', label: 'Проверка оплаты' },
  { value: 'paid', label: 'Без звукорежиссёра' },
  { value: 'in_progress', label: 'В работе' },
  { value: 'revisions', label: 'Правки' },
  { value: 'new', label: 'Без цены' },
  { value: 'done', label: 'Готовы' },
  { value: '', label: 'Все' },
];

const TYPE_FILTERS = [
  { value: '', label: 'Все типы' },
  { value: 'beat', label: 'Биты' },
  { value: 'mixing', label: 'Сведение' },
  { value: 'distribution', label: 'Дистрибуция' },
];

export default function AdminOrdersPage() {
  const me = useMe();
  const manager = canManage(me.role);
  const [status, setStatus] = useState('active');
  const [type, setType] = useState('');
  const stats = useAsync(
    () =>
      manager
        ? api<{ stats: { review: number; waitingEngineer: number; inWork: number; revenue30: number }; currency: string }>('/api/admin/summary')
        : Promise.resolve(null),
    [],
  );
  const orders = useAsync(
    () => api<{ orders: OrderListItem[] }>(`/api/admin/orders?status=${status}&type=${type}`),
    [status, type],
  );

  const s = stats.data?.stats;
  return (
    <div className="stack">
      {s ? (
        <div className="metrics">
          <button className={`metric${s.review ? ' hot' : ''}`} onClick={() => setStatus('payment_review')} style={{ textAlign: 'left', color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
            <span className="muted small">Ждут проверки оплаты</span>
            <strong>{s.review}</strong>
          </button>
          <button className={`metric${s.waitingEngineer ? ' hot' : ''}`} onClick={() => setStatus('paid')} style={{ textAlign: 'left', color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
            <span className="muted small">Без звукорежиссёра</span>
            <strong>{s.waitingEngineer}</strong>
          </button>
          <div className="metric">
            <span className="muted small">В работе</span>
            <strong>{s.inWork}</strong>
          </div>
          <div className="metric">
            <span className="muted small">Оплачено за 30 дней</span>
            <strong>{formatMoney(s.revenue30, stats.data?.currency)}</strong>
          </div>
        </div>
      ) : null}

      <Chips items={STATUS_FILTERS} value={status} onChange={setStatus} />
      <Chips items={TYPE_FILTERS} value={type} onChange={setType} />

      {orders.error ? <ErrorBox error={orders.error} onRetry={() => orders.reload()} /> : null}
      {orders.loading && !orders.data ? <Spinner /> : null}
      {orders.data && !orders.data.orders.length ? (
        <Empty title="Заказов нет" text={manager ? 'По этому фильтру пусто' : 'Когда тебе назначат заказ, он появится здесь'} />
      ) : null}
      <div className="stack-sm">
        {orders.data?.orders.map((o) => (
          <OrderCard key={o.id} order={o} href={`/admin/orders/${o.id}`} staff />
        ))}
      </div>
    </div>
  );
}
