'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import {
  formatDate,
  formatMoney,
  ORDER_STATUS_LABEL,
  ORDER_STATUS_ORDER,
  ORDER_TYPE_LABEL,
  type OrderStatus,
} from '@rdc/core/labels';
import { api, type UploadedFile } from '@/lib/client/api';
import { haptic } from '@/lib/client/telegram';
import { Alert, Button, Card, ErrorBox, Field, KV, Money, Section, Spinner, StatusBadge, toast, useAsync } from '@/components/ui';
import { FileUpload } from '@/components/FileUpload';
import { CommentBox, FilesList, OrderDetails, PaymentsHistory, Timeline, type OrderViewData } from '@/components/OrderParts';

type AdminOrderData = OrderViewData & {
  engineers: { id: number; name: string; isActive: boolean; hasAccount: boolean; price: number | null }[];
};

export default function AdminOrderPage() {
  const { id } = useParams<{ id: string }>();
  const data = useAsync(() => api<AdminOrderData>(`/api/admin/orders/${id}`), [id]);
  const endpoint = `/api/admin/orders/${id}`;

  async function act(body: Record<string, unknown>, success: string) {
    try {
      await api(endpoint, { body });
      haptic('success');
      toast(success, 'success');
      await data.reload(true);
      return true;
    } catch (e) {
      haptic('error');
      toast((e as Error).message, 'danger');
      return false;
    }
  }

  if (data.error) return <ErrorBox error={data.error} onRetry={() => data.reload()} />;
  if (!data.data) return <Spinner />;
  const v = data.data;
  const { order, permissions: p } = v;
  const pending = v.payments.find((x) => x.status === 'submitted');
  const closed = order.status === 'done' || order.status === 'cancelled';
  const canDeliver = order.type !== 'beat' && ['paid', 'in_progress', 'revisions'].includes(order.status);

  return (
    <div className="stack">
      <div className="stack-sm">
        <div className="spread">
          <span className="order-num">
            #{order.number} · {ORDER_TYPE_LABEL[order.type]} · {formatDate(order.createdAt)}
          </span>
          <StatusBadge status={order.status} />
        </div>
        <h2>{order.title}</h2>
        {order.amount > 0 ? <Money amount={order.amount} currency={order.currency} /> : <span className="muted">Цена не назначена</span>}
      </div>

      {v.artist ? (
        <Card>
          <KV
            rows={[
              ['Артист', v.artist.name],
              [
                'Telegram',
                v.artist.username ? (
                  <a className="link" href={`https://t.me/${v.artist.username}`} target="_blank" rel="noreferrer">
                    @{v.artist.username}
                  </a>
                ) : (
                  `ID ${v.artist.telegramId}`
                ),
              ],
            ]}
          />
        </Card>
      ) : null}

      {/* Проверка оплаты */}
      {pending && p.manage ? <PaymentReview payment={pending} onAct={act} /> : null}

      {/* Цена */}
      {p.manage && (order.status === 'new' || order.status === 'awaiting_payment') ? (
        <PriceBox current={order.amount} currency={order.currency} onAct={act} />
      ) : null}

      {/* Звукорежиссёр */}
      {p.manage && order.type === 'mixing' && !closed ? (
        <EngineerBox current={order.engineerId} engineers={v.engineers} currency={order.currency} onAct={act} />
      ) : null}

      {/* Отправка результата */}
      {canDeliver ? <DeliverBox type={order.type} onAct={act} /> : null}

      {/* Статус */}
      {!closed || p.manage ? <StatusBox status={order.status} manager={p.manage} onAct={act} /> : null}

      <Section title="Детали">
        <OrderDetails data={v} />
      </Section>

      <Section title="Файлы">
        {v.files.length || v.downloads.length ? (
          <FilesList files={[...v.files.filter((f) => f.kind !== 'receipt'), ...v.downloads]} />
        ) : (
          <p className="muted small">Файлов нет</p>
        )}
      </Section>

      <PaymentsHistory payments={v.payments} />

      <Section title="История">
        <Timeline events={v.events} />
      </Section>

      <Section title="Сообщение артисту">
        <CommentBox endpoint={endpoint} onSent={() => data.reload(true)} placeholder="Артист получит его в бота" />
      </Section>

      {p.manage && !closed ? <CancelBox onAct={act} /> : null}
    </div>
  );
}

type Act = (body: Record<string, unknown>, success: string) => Promise<boolean>;

function PaymentReview({ payment, onAct }: { payment: OrderViewData['payments'][number]; onAct: Act }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<'ok' | 'no' | null>(null);
  return (
    <Card>
      <div className="stack">
        <div>
          <h2>Проверь оплату</h2>
          <p className="muted small" style={{ marginTop: 6 }}>
            {formatMoney(payment.amount, payment.currency)} · {formatDate(payment.createdAt)}
            {payment.note ? ` · «${payment.note}»` : ''}
          </p>
        </div>
        {payment.receipt ? <FilesList files={[payment.receipt]} /> : null}
        <Field label="Причина отказа (если отклоняешь)">
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Деньги не поступили" />
        </Field>
        <div className="grid2">
          <Button
            variant="danger"
            loading={busy === 'no'}
            onClick={async () => {
              setBusy('no');
              await onAct({ action: 'rejectPayment', paymentId: payment.id, reason }, 'Оплата отклонена');
              setBusy(null);
            }}
          >
            Отклонить
          </Button>
          <Button
            variant="primary"
            loading={busy === 'ok'}
            onClick={async () => {
              setBusy('ok');
              await onAct({ action: 'confirmPayment', paymentId: payment.id }, 'Оплата подтверждена');
              setBusy(null);
            }}
          >
            Подтвердить
          </Button>
        </div>
      </div>
    </Card>
  );
}

function PriceBox({ current, currency, onAct }: { current: number; currency: string; onAct: Act }) {
  const [amount, setAmount] = useState(current ? String(current) : '');
  const [busy, setBusy] = useState(false);
  return (
    <Card>
      <Field label={`Цена заказа, ${currency}`} hint="Артист получит сообщение с ценой и сможет оплатить">
        <div className="inline-form">
          <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} />
          <Button
            loading={busy}
            disabled={!Number(amount)}
            onClick={async () => {
              setBusy(true);
              await onAct({ action: 'setPrice', amount: Number(amount) }, 'Цена назначена');
              setBusy(false);
            }}
          >
            Назначить
          </Button>
        </div>
      </Field>
    </Card>
  );
}

function EngineerBox({
  current,
  engineers,
  currency,
  onAct,
}: {
  current: number | null;
  engineers: AdminOrderData['engineers'];
  currency: string;
  onAct: Act;
}) {
  const [value, setValue] = useState(current ? String(current) : '');
  const [busy, setBusy] = useState(false);
  const selected = engineers.find((e) => String(e.id) === value);
  return (
    <Card>
      <Field
        label="Звукорежиссёр"
        hint={selected && !selected.hasAccount ? 'У этого звукорежиссёра не привязан Telegram — он не получит уведомление' : undefined}
      >
        <div className="inline-form">
          <select value={value} onChange={(e) => setValue(e.target.value)}>
            <option value="">— не назначен —</option>
            {engineers
              .filter((e) => e.isActive || String(e.id) === value)
              .map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                  {e.price ? ` · ${formatMoney(e.price, currency)}` : ''}
                </option>
              ))}
          </select>
          <Button
            loading={busy}
            disabled={value === (current ? String(current) : '')}
            onClick={async () => {
              setBusy(true);
              await onAct({ action: 'assign', engineerId: value ? Number(value) : null }, 'Готово');
              setBusy(false);
            }}
          >
            Сохранить
          </Button>
        </div>
      </Field>
    </Card>
  );
}

function DeliverBox({ type, onAct }: { type: 'mixing' | 'distribution' | 'beat'; onAct: Act }) {
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Card>
      <div className="stack">
        <div>
          <h2>{type === 'mixing' ? 'Отправить результат' : 'Релиз отправлен'}</h2>
          <p className="muted small" style={{ marginTop: 6 }}>
            {type === 'mixing'
              ? 'Артист получит файлы и сможет принять работу или попросить правки.'
              : 'Напиши артисту, что релиз ушёл на площадки (дата, ссылка на пре-сейв, UPC). Заказ закроется.'}
          </p>
        </div>
        <FileUpload kind="result" multiple value={files} onChange={setFiles} label="Загрузить файлы" />
        <textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Сообщение артисту" />
        <Button
          variant="primary"
          block
          loading={busy}
          disabled={type === 'mixing' ? !files.length : !files.length && !message.trim()}
          onClick={async () => {
            setBusy(true);
            const ok = await onAct({ action: 'deliver', fileIds: files.map((f) => f.id), message }, 'Отправлено артисту');
            if (ok) {
              setFiles([]);
              setMessage('');
            }
            setBusy(false);
          }}
        >
          Отправить артисту
        </Button>
      </div>
    </Card>
  );
}

function StatusBox({ status, manager, onAct }: { status: OrderStatus; manager: boolean; onAct: Act }) {
  const options = manager ? ORDER_STATUS_ORDER.filter((s) => s !== 'payment_review') : (['in_progress', 'artist_review'] as OrderStatus[]);
  const [value, setValue] = useState<OrderStatus>(status);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Card>
      <div className="stack-sm">
        <Field label="Статус вручную" hint="Артист получит уведомление о смене статуса">
          <select value={value} onChange={(e) => setValue(e.target.value as OrderStatus)}>
            {!options.includes(status) ? <option value={status}>{ORDER_STATUS_LABEL[status]}</option> : null}
            {options.map((s) => (
              <option key={s} value={s}>
                {ORDER_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </Field>
        {value !== status ? (
          <>
            <input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Комментарий для артиста (необязательно)" />
            <Button
              loading={busy}
              onClick={async () => {
                setBusy(true);
                await onAct({ action: 'setStatus', status: value, message }, 'Статус обновлён');
                setMessage('');
                setBusy(false);
              }}
            >
              Сменить статус
            </Button>
          </>
        ) : null}
        {value === 'done' && value !== status ? (
          <Alert tone="warning">Заказ закроется. Для сведения лучше «Отправить результат» — тогда артист сам примет работу.</Alert>
        ) : null}
      </div>
    </Card>
  );
}

function CancelBox({ onAct }: { onAct: Act }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!open)
    return (
      <Button variant="ghost" block onClick={() => setOpen(true)}>
        Отменить заказ
      </Button>
    );
  return (
    <Card>
      <div className="stack-sm">
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Причина (артист её увидит)" />
        <div className="grid2">
          <Button onClick={() => setOpen(false)}>Назад</Button>
          <Button variant="danger" onClick={() => void onAct({ action: 'cancel', reason }, 'Заказ отменён')}>
            Отменить заказ
          </Button>
        </div>
      </div>
    </Card>
  );
}
