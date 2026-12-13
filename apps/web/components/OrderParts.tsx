'use client';

import { useState } from 'react';
import {
  formatBytes,
  formatDate,
  formatMoney,
  ORDER_STATUS_LABEL,
  PAYMENT_STATUS_LABEL,
  type OrderStatus,
} from '@rdc/core/labels';
import { api, type UploadedFile } from '@/lib/client/api';
import { downloadFile, haptic } from '@/lib/client/telegram';
import { Alert, Button, Field, KV, Section, toast } from './ui';
import { FileUpload } from './FileUpload';

/** Ответ /api/orders/[id] (getOrderView) — описываем только то, что используем. */
export interface OrderFile {
  id: string;
  kind: string;
  name: string;
  size: number;
  mimeType: string;
  url: string;
  inlineUrl: string;
  label?: string;
}

export interface OrderViewData {
  order: {
    id: string;
    number: number;
    type: 'beat' | 'mixing' | 'distribution';
    status: OrderStatus;
    title: string;
    amount: number;
    currency: string;
    details: Record<string, any>;
    comment: string | null;
    engineerId: number | null;
    serviceId: number | null;
    revisionsIncluded: number;
    revisionsUsed: number;
    createdAt: string;
  };
  artist: { id: string; name: string; username: string | null; telegramId: number } | null;
  files: OrderFile[];
  downloads: OrderFile[];
  payments: {
    id: string;
    status: 'submitted' | 'confirmed' | 'rejected';
    amount: number;
    currency: string;
    note: string | null;
    createdAt: string;
    receipt: OrderFile | null;
  }[];
  events: {
    id: number;
    type: string;
    fromStatus: OrderStatus | null;
    toStatus: OrderStatus | null;
    message: string | null;
    createdAt: string;
    actorName: string | null;
  }[];
  payment: { details: string; supportContact: string; external: boolean; link: string | null } | null;
  permissions: {
    isArtist: boolean;
    manage: boolean;
    engineer: boolean;
    canCancel: boolean;
    canPay: boolean;
    canReview: boolean;
    revisionsLeft: number;
  };
}

const KIND_LABEL: Record<string, string> = {
  project: 'Проект',
  track: 'Трек',
  cover: 'Обложка',
  receipt: 'Чек',
  result: 'Результат',
};

/** Список файлов: аудио можно послушать прямо тут, всё можно скачать. */
export function FilesList({ files, title }: { files: OrderFile[]; title?: string }) {
  if (!files.length) return null;
  return (
    <div className="stack-sm">
      {title ? <h3 className="h3">{title}</h3> : null}
      {files.map((f) => (
        <div key={f.id} className="file-item">
          <div className="file-item-head">
            <div className="file-item-name">
              <strong>{f.label ?? f.name}</strong>
              <span className="muted small">
                {f.label ? `${f.name} · ` : KIND_LABEL[f.kind] ? `${KIND_LABEL[f.kind]} · ` : ''}
                {formatBytes(f.size)}
              </span>
            </div>
            <Button small onClick={() => downloadFile(f.url, f.name)}>
              Скачать
            </Button>
          </div>
          {f.mimeType.startsWith('audio/') ? <audio controls preload="none" src={f.inlineUrl} /> : null}
          {f.mimeType.startsWith('image/') && f.size < 15 * 1024 * 1024 ? (
            <img className="file-preview" src={f.inlineUrl} alt={f.name} loading="lazy" />
          ) : null}
        </div>
      ))}
    </div>
  );
}

const EVENT_LABEL: Record<string, string> = {
  created: 'Заказ создан',
  payment_submitted: 'Отправлен чек',
  payment_confirmed: 'Оплата подтверждена',
  payment_rejected: 'Оплата отклонена',
  assigned: 'Назначение',
  price_set: 'Назначена цена',
  status_change: 'Статус изменён',
  result: 'Отправлен результат',
  accepted: 'Работа принята',
  revision_requested: 'Запрошены правки',
  comment: 'Сообщение',
};

export function Timeline({ events }: { events: OrderViewData['events'] }) {
  if (!events.length) return null;
  return (
    <ol className="timeline">
      {[...events].reverse().map((e) => (
        <li key={e.id}>
          <div className="timeline-head">
            <strong>{EVENT_LABEL[e.type] ?? e.type}</strong>
            <span className="muted small">{formatDate(e.createdAt)}</span>
          </div>
          {e.toStatus && e.type !== 'created' ? <span className="small muted">→ {ORDER_STATUS_LABEL[e.toStatus]}</span> : null}
          {e.message ? <p className="timeline-msg">{e.message}</p> : null}
          {e.actorName ? <span className="small muted">{e.actorName}</span> : null}
        </li>
      ))}
    </ol>
  );
}

/** Детали заказа в зависимости от типа. */
export function OrderDetails({ data }: { data: OrderViewData }) {
  const { order } = data;
  const d = order.details;
  if (order.type === 'beat') {
    return (
      <KV
        rows={[
          ['Бит', d.beatTitle],
          ['Лицензия', d.licenseName],
          ['Комментарий', order.comment],
        ]}
      />
    );
  }
  if (order.type === 'mixing') {
    return (
      <KV
        rows={[
          ['Услуга', d.serviceName],
          ['Звукорежиссёр', d.engineerName ?? 'назначит команда'],
          ['Трек', d.trackTitle],
          [
            'Ссылка на проект',
            d.projectLink ? (
              <a href={d.projectLink} target="_blank" rel="noreferrer" className="link">
                {d.projectLink}
              </a>
            ) : null,
          ],
          ['Референсы', d.references],
          ['Пожелания', order.comment],
          ['Правки', `${order.revisionsUsed} из ${order.revisionsIncluded} бесплатных`],
        ]}
      />
    );
  }
  const r = d.release ?? {};
  return (
    <KV
      rows={[
        ['Название', r.title],
        ['Артист', r.artist],
        ['Фиты', r.feats],
        ['Версия', r.version],
        ['Жанр', r.genre],
        ['Дата релиза', r.releaseDate],
        ['Язык', r.language],
        ['18+', r.explicit ? 'Да' : 'Нет'],
        ['Инструментал', r.isInstrumental ? 'Да' : null],
        ['Авторы музыки', r.musicAuthors],
        ['Авторы текста', r.lyricsAuthors],
        ['Текст', r.lyrics ? <span className="pre">{r.lyrics}</span> : null],
        ['Комментарий', order.comment],
      ]}
    />
  );
}

/** Сообщение команде / артисту по заказу. */
export function CommentBox({ endpoint, onSent, placeholder }: { endpoint: string; onSent: () => void; placeholder?: string }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="stack-sm">
      <textarea
        rows={2}
        value={text}
        placeholder={placeholder ?? 'Написать сообщение'}
        onChange={(e) => setText(e.target.value)}
      />
      <Button
        small
        loading={busy}
        disabled={!text.trim()}
        onClick={async () => {
          setBusy(true);
          try {
            await api(endpoint, { body: endpoint.includes('/admin/') ? { action: 'comment', message: text } : { action: 'comment', comment: text } });
            setText('');
            toast('Отправлено', 'success');
            onSent();
          } catch (e) {
            toast((e as Error).message, 'danger');
          } finally {
            setBusy(false);
          }
        }}
      >
        Отправить
      </Button>
    </div>
  );
}

/**
 * Оплата вручную: реквизиты + загрузка чека.
 * Используется и внутри приложения, и на странице /pay во внешнем браузере.
 */
export function PaymentForm({
  orderId,
  amount,
  currency,
  details,
  supportContact,
  payToken,
  rejection,
  onDone,
}: {
  orderId: string;
  amount: number;
  currency: string;
  details: string;
  supportContact?: string;
  payToken?: string;
  rejection?: string | null;
  onDone: () => void;
}) {
  const [receipt, setReceipt] = useState<UploadedFile[]>([]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="stack">
      {rejection ? <Alert tone="danger">Прошлый чек отклонён: {rejection}</Alert> : null}
      <div className="pay-amount">
        <span className="muted small">К оплате</span>
        <strong>{formatMoney(amount, currency)}</strong>
      </div>
      <Field label="Реквизиты">
        <div className="pay-details">{details || 'Реквизиты ещё не заполнены — напиши менеджеру.'}</div>
      </Field>
      {details ? (
        <Button
          small
          variant="ghost"
          onClick={() => {
            void navigator.clipboard?.writeText(details).then(() => toast('Реквизиты скопированы', 'success'));
          }}
        >
          Скопировать реквизиты
        </Button>
      ) : null}
      <Field label="Чек или скриншот оплаты">
        <FileUpload
          kind="receipt"
          value={receipt}
          onChange={setReceipt}
          accept="image/*,application/pdf"
          label="Загрузить чек"
          hint="JPG, PNG или PDF"
          payToken={payToken}
          maxSizeMb={25}
        />
      </Field>
      <Field label="Комментарий (необязательно)">
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Например: оплатил с карты мамы" />
      </Field>
      <Button
        variant="primary"
        block
        loading={busy}
        disabled={!receipt.length}
        onClick={async () => {
          setBusy(true);
          try {
            await api(`/api/orders/${orderId}/payment`, { body: { receiptFileId: receipt[0].id, note }, payToken });
            haptic('success');
            toast('Чек отправлен. Мы проверим оплату и напишем тебе.', 'success');
            onDone();
          } catch (e) {
            haptic('error');
            toast((e as Error).message, 'danger');
          } finally {
            setBusy(false);
          }
        }}
      >
        Отправить чек
      </Button>
      {supportContact ? <p className="muted small">Вопросы по оплате: {supportContact}</p> : null}
    </div>
  );
}

export function PaymentsHistory({ payments }: { payments: OrderViewData['payments'] }) {
  if (!payments.length) return null;
  return (
    <Section title="Платежи">
      <div className="stack-sm">
        {payments.map((p) => (
          <div key={p.id} className="row-line">
            <span>
              {formatMoney(p.amount, p.currency)} · {formatDate(p.createdAt)}
            </span>
            <span className={`small tone-${p.status === 'confirmed' ? 'success' : p.status === 'rejected' ? 'danger' : 'warning'}`}>
              {PAYMENT_STATUS_LABEL[p.status]}
            </span>
          </div>
        ))}
      </div>
    </Section>
  );
}
