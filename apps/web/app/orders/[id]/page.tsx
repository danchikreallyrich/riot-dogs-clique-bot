'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import { formatDate, ORDER_TYPE_LABEL } from '@rdc/core/labels';
import { api } from '@/lib/client/api';
import { haptic, inTelegram, openExternal } from '@/lib/client/telegram';
import { Alert, Button, Card, ErrorBox, Money, Section, Spinner, StatusBadge, toast, useAsync } from '@/components/ui';
import {
  CommentBox,
  FilesList,
  OrderDetails,
  PaymentForm,
  PaymentsHistory,
  Timeline,
  type OrderViewData,
} from '@/components/OrderParts';

export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const data = useAsync(() => api<OrderViewData>(`/api/orders/${id}`), [id]);

  if (data.error) return <ErrorBox error={data.error} onRetry={() => data.reload()} />;
  if (!data.data) return <Spinner />;
  const v = data.data;
  const { order, permissions: p } = v;
  const reload = () => data.reload(true);
  const results = v.files.filter((f) => f.kind === 'result');
  const uploaded = v.files.filter((f) => f.kind !== 'result' && f.kind !== 'receipt');
  const lastRejected = v.payments.find((x) => x.status === 'rejected');

  return (
    <div className="stack">
      <div className="stack-sm">
        <div className="spread">
          <span className="order-num">
            #{order.number} · {ORDER_TYPE_LABEL[order.type]} · {formatDate(order.createdAt)}
          </span>
          <StatusBadge status={order.status} artist />
        </div>
        <h1>{order.title}</h1>
        {order.amount > 0 ? <Money amount={order.amount} currency={order.currency} /> : null}
      </div>

      {order.status === 'new' ? <Alert>Команда смотрит заказ и скоро назначит цену — придёт сообщение в бота.</Alert> : null}
      {order.status === 'payment_review' ? (
        <Alert tone="warning">Чек на проверке. Как только подтвердим оплату — напишем в бота.</Alert>
      ) : null}
      {order.status === 'cancelled' ? <Alert tone="danger">Заказ отменён.</Alert> : null}

      {/* Оплата */}
      {p.canPay && v.payment ? (
        <Card>
          <h2 style={{ marginBottom: 14 }}>Оплата</h2>
          {v.payment.external && inTelegram() && v.payment.link ? (
            <div className="stack">
              {lastRejected?.note ? <Alert tone="danger">Прошлый чек отклонён: {lastRejected.note}</Alert> : null}
              <p className="muted">
                Оплата откроется в браузере: там будут реквизиты и кнопка, чтобы отправить чек. Потом просто вернись в
                Telegram.
              </p>
              <Button variant="primary" block onClick={() => openExternal(v.payment!.link!)}>
                Перейти к оплате
              </Button>
              <Button small variant="ghost" onClick={reload}>
                Я уже отправил чек — обновить
              </Button>
            </div>
          ) : (
            <PaymentForm
              orderId={order.id}
              amount={order.amount}
              currency={order.currency}
              details={v.payment.details}
              supportContact={v.payment.supportContact}
              rejection={lastRejected?.note}
              onDone={reload}
            />
          )}
        </Card>
      ) : null}

      {/* Купленные файлы бита */}
      {v.downloads.length ? (
        <Section title="Твои файлы">
          <FilesList files={v.downloads} />
          <p className="muted small">Файлы также отправлены тебе в чат с ботом (если они меньше 50 МБ).</p>
        </Section>
      ) : null}

      {/* Результат сведения / релиз */}
      {results.length ? (
        <Section title="Результат">
          <FilesList files={results} />
        </Section>
      ) : null}

      {p.canReview ? <ReviewBox orderId={order.id} revisionsLeft={p.revisionsLeft} onDone={reload} /> : null}

      <Section title="Детали">
        <OrderDetails data={v} />
      </Section>

      {uploaded.length ? (
        <Section title="Загруженные файлы">
          <FilesList files={uploaded} />
        </Section>
      ) : null}

      <PaymentsHistory payments={v.payments} />

      <Section title="История">
        <Timeline events={v.events} />
      </Section>

      {order.status !== 'cancelled' ? (
        <Section title="Написать команде">
          <CommentBox endpoint={`/api/orders/${order.id}/action`} onSent={reload} placeholder="Вопрос по заказу" />
        </Section>
      ) : null}

      {p.canCancel ? <CancelButton orderId={order.id} onDone={reload} /> : null}
    </div>
  );
}

function ReviewBox({ orderId, revisionsLeft, onDone }: { orderId: string; revisionsLeft: number; onDone: () => void }) {
  const [mode, setMode] = useState<'idle' | 'revise'>('idle');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  async function send(action: 'accept' | 'revise') {
    setBusy(true);
    try {
      await api(`/api/orders/${orderId}/action`, { body: { action, comment: text } });
      haptic('success');
      toast(action === 'accept' ? 'Работа принята. Спасибо!' : 'Правки отправлены звукорежиссёру', 'success');
      onDone();
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <div className="stack">
        <div>
          <h2>Послушай результат</h2>
          <p className="muted small" style={{ marginTop: 6 }}>
            Всё нравится — прими работу. Нужно что-то поменять — опиши правки (бесплатных осталось: {revisionsLeft}).
          </p>
        </div>
        {mode === 'revise' ? (
          <>
            <textarea
              rows={4}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Например: вокал тише на 2 дБ в припеве, больше баса на 0:45"
            />
            <div className="grid2">
              <Button onClick={() => setMode('idle')}>Назад</Button>
              <Button variant="primary" loading={busy} disabled={text.trim().length < 3} onClick={() => send('revise')}>
                Отправить правки
              </Button>
            </div>
          </>
        ) : (
          <div className="grid2">
            <Button disabled={revisionsLeft <= 0} onClick={() => setMode('revise')}>
              Нужны правки
            </Button>
            <Button variant="primary" loading={busy} onClick={() => send('accept')}>
              Принять работу
            </Button>
          </div>
        )}
        {revisionsLeft <= 0 ? <p className="muted small">Бесплатные правки закончились — напиши команде ниже.</p> : null}
      </div>
    </Card>
  );
}

function CancelButton({ orderId, onDone }: { orderId: string; onDone: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!confirm) {
    return (
      <Button variant="ghost" block onClick={() => setConfirm(true)}>
        Отменить заказ
      </Button>
    );
  }
  return (
    <div className="grid2">
      <Button onClick={() => setConfirm(false)}>Не отменять</Button>
      <Button
        variant="danger"
        loading={busy}
        onClick={async () => {
          setBusy(true);
          try {
            await api(`/api/orders/${orderId}/action`, { body: { action: 'cancel' } });
            toast('Заказ отменён');
            onDone();
          } catch (e) {
            toast((e as Error).message, 'danger');
          } finally {
            setBusy(false);
          }
        }}
      >
        Да, отменить
      </Button>
    </div>
  );
}
