'use client';

import { api } from '@/lib/client/api';
import { Button, Empty, ErrorBox, PageHeader, Spinner, useAsync } from '@/components/ui';
import { OrderCard, type OrderListItem } from '@/components/OrderCard';

export default function OrdersPage() {
  const data = useAsync(() => api<{ orders: OrderListItem[] }>('/api/orders'));
  return (
    <>
      <PageHeader title="Мои заказы" />
      {data.error ? <ErrorBox error={data.error} onRetry={() => data.reload()} /> : null}
      {!data.data && !data.error ? <Spinner /> : null}
      {data.data && !data.data.orders.length ? (
        <Empty
          title="Заказов пока нет"
          text="Купи бит или закажи сведение — заказ появится здесь"
          action={
            <Button variant="primary" href="/beats">
              К битам
            </Button>
          }
        />
      ) : null}
      <div className="stack-sm">
        {data.data?.orders.map((o) => (
          <OrderCard key={o.id} order={o} href={`/orders/${o.id}`} />
        ))}
      </div>
    </>
  );
}
