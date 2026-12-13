/**
 * Подписи, цвета статусов и форматирование.
 * Этот файл без серверного кода — его можно импортировать и в браузере.
 */
import type { OrderStatus, OrderType, UserRole, BeatStatus, PaymentStatus } from '@rdc/db/schema';

export type { OrderStatus, OrderType, UserRole, BeatStatus, PaymentStatus };

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  new: 'Новый',
  awaiting_payment: 'Ждёт оплаты',
  payment_review: 'Проверка оплаты',
  paid: 'Оплачен',
  in_progress: 'В работе',
  artist_review: 'На проверке у артиста',
  revisions: 'Правки',
  done: 'Готов',
  cancelled: 'Отменён',
};

/** Как статус выглядит для самого артиста. */
export const ORDER_STATUS_LABEL_ARTIST: Record<OrderStatus, string> = {
  ...ORDER_STATUS_LABEL,
  new: 'Ждёт цену от команды',
  artist_review: 'Ждёт твоей проверки',
};

export type Tone = 'neutral' | 'accent' | 'warning' | 'success' | 'danger';

export const ORDER_STATUS_TONE: Record<OrderStatus, Tone> = {
  new: 'neutral',
  awaiting_payment: 'warning',
  payment_review: 'warning',
  paid: 'accent',
  in_progress: 'accent',
  artist_review: 'warning',
  revisions: 'accent',
  done: 'success',
  cancelled: 'danger',
};

export const ORDER_STATUS_ORDER: OrderStatus[] = [
  'new',
  'awaiting_payment',
  'payment_review',
  'paid',
  'in_progress',
  'artist_review',
  'revisions',
  'done',
  'cancelled',
];

export const OPEN_STATUSES: OrderStatus[] = ['new', 'awaiting_payment', 'payment_review'];

export const ORDER_TYPE_LABEL: Record<OrderType, string> = {
  beat: 'Бит',
  mixing: 'Сведение / мастеринг',
  distribution: 'Дистрибуция',
};

export const ROLE_LABEL: Record<UserRole, string> = {
  artist: 'Артист',
  engineer: 'Звукорежиссёр',
  manager: 'Менеджер',
  owner: 'Владелец',
};

export const BEAT_STATUS_LABEL: Record<BeatStatus, string> = {
  draft: 'Черновик',
  published: 'В продаже',
  sold: 'Продан (эксклюзив)',
  archived: 'В архиве',
};

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  submitted: 'На проверке',
  confirmed: 'Подтверждён',
  rejected: 'Отклонён',
};

export const isStaff = (role: UserRole | undefined | null) => !!role && role !== 'artist';
export const canManage = (role: UserRole | undefined | null) => role === 'manager' || role === 'owner';

const CURRENCY_SUFFIX: Record<string, string> = {
  RUB: '₽',
  KGS: 'сом',
  KZT: '₸',
  UZS: 'сум',
  USD: '$',
  EUR: '€',
  USDT: 'USDT',
};

export const CURRENCIES = Object.keys(CURRENCY_SUFFIX);

export function formatMoney(amount: number, currency = 'RUB'): string {
  const n = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(amount);
  const suffix = CURRENCY_SUFFIX[currency] ?? currency;
  return currency === 'USD' || currency === 'EUR' ? `${suffix}${n}` : `${n} ${suffix}`;
}

export function formatDate(value: string | Date | null | undefined, withTime = true): string {
  if (!value) return '';
  const d = typeof value === 'string' ? new Date(value) : value;
  return d.toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'short',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : { year: 'numeric' }),
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} Б`;
  const units = ['КБ', 'МБ', 'ГБ'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`;
}
