'use client';

import { Suspense, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { ORDER_STATUS_LABEL_ARTIST, type OrderStatus } from '@rdc/core/labels';
import { api } from '@/lib/client/api';
import { Logo } from '@/components/Providers';
import { Alert, Card, ErrorBox, Spinner, useAsync } from '@/components/ui';
import { PaymentForm } from '@/components/OrderParts';

interface PayView {
  id: string;
  number: number;
  title: string;
  status: OrderStatus;
  amount: number;
  currency: string;
  paymentDetails: string;
  supportContact: string;
  lastRejection: string | null;
}

/**
 * Страница оплаты по ссылке. Открывается во внешнем браузере из мини-приложения,
 * вход не нужен — доступ даёт подписанный токен в ссылке (действует 3 дня).
 */
export default function PayPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <PayPageInner />
    </Suspense>
  );
}

function PayPageInner() {
  const { id } = useParams<{ id: string }>();
  const token = useSearchParams().get('t') ?? '';
  const data = useAsync(() => api<{ order: PayView }>(`/api/pay/${id}`, { payToken: token }), [id, token]);
  const [sent, setSent] = useState(false);
  const o = data.data?.order;

  return (
    <div className="stack">
      <div style={{ margin: '8px 0 8px' }}>
        <Logo small />
      </div>
      {data.error ? (
        <ErrorBox
          error={data.error.includes('войти') ? 'Ссылка устарела. Открой заказ в боте и нажми «Перейти к оплате» ещё раз.' : data.error}
        />
      ) : null}
      {!data.data && !data.error ? <Spinner /> : null}
      {o ? (
        <>
          <div className="stack-sm">
            <span className="order-num">Заказ #{o.number}</span>
            <h1>{o.title}</h1>
          </div>
          {sent || o.status === 'payment_review' ? (
            <Alert tone="success">
              Чек получен ✅ Мы проверим оплату и напишем тебе в Telegram. Эту страницу можно закрыть.
            </Alert>
          ) : o.status !== 'awaiting_payment' ? (
            <Alert>Статус заказа: {ORDER_STATUS_LABEL_ARTIST[o.status]}. Оплата сейчас не требуется.</Alert>
          ) : (
            <Card>
              <PaymentForm
                orderId={o.id}
                amount={o.amount}
                currency={o.currency}
                details={o.paymentDetails}
                supportContact={o.supportContact}
                rejection={o.lastRejection}
                payToken={token}
                onDone={() => setSent(true)}
              />
            </Card>
          )}
        </>
      ) : null}
    </div>
  );
}
