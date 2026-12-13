'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  formatMoney,
  ORDER_STATUS_LABEL,
  ORDER_STATUS_LABEL_ARTIST,
  ORDER_STATUS_TONE,
  type OrderStatus,
  type Tone,
} from '@rdc/core/labels';

/* ───────────── Кнопки, бейджи, карточки ───────────── */

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  children,
  variant = 'secondary',
  loading,
  block,
  small,
  href,
  className = '',
  ...rest
}: {
  children: ReactNode;
  variant?: BtnVariant;
  loading?: boolean;
  block?: boolean;
  small?: boolean;
  href?: string;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const cls = `btn btn-${variant}${block ? ' btn-block' : ''}${small ? ' btn-sm' : ''} ${className}`;
  if (href) {
    return (
      <Link href={href} className={cls}>
        {children}
      </Link>
    );
  }
  return (
    <button className={cls} disabled={loading || rest.disabled} {...rest}>
      {loading ? <span className="spinner spinner-sm" aria-hidden /> : null}
      <span>{children}</span>
    </button>
  );
}

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function StatusBadge({ status, artist }: { status: OrderStatus; artist?: boolean }) {
  return (
    <Badge tone={ORDER_STATUS_TONE[status]}>
      {artist ? ORDER_STATUS_LABEL_ARTIST[status] : ORDER_STATUS_LABEL[status]}
    </Badge>
  );
}

export function Money({ amount, currency }: { amount: number; currency: string }) {
  return <span className="money">{formatMoney(amount, currency)}</span>;
}

export function Card({ children, className = '', onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  return (
    <div className={`card ${className}`} onClick={onClick} role={onClick ? 'button' : undefined}>
      {children}
    </div>
  );
}

export function Section({ title, children, aside }: { title?: ReactNode; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="section">
      {title ? (
        <div className="section-head">
          <h2>{title}</h2>
          {aside}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export function PageHeader({ title, subtitle, aside }: { title: ReactNode; subtitle?: ReactNode; aside?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle ? <p className="muted">{subtitle}</p> : null}
      </div>
      {aside}
    </header>
  );
}

export function Field({ label, hint, error, children }: { label: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      {children}
      {error ? <span className="field-error">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </label>
  );
}

export function Chips<T extends string | number>({
  items,
  value,
  onChange,
}: {
  items: { value: T; label: ReactNode }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="chips" role="tablist">
      {items.map((it) => (
        <button
          key={String(it.value)}
          type="button"
          role="tab"
          aria-selected={it.value === value}
          className={`chip${it.value === value ? ' active' : ''}`}
          onClick={() => onChange(it.value)}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="center-box">
      <span className="spinner" aria-hidden />
      {label ? <span className="muted">{label}</span> : null}
    </div>
  );
}

export function Empty({ title, text, action }: { title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {text ? <p className="muted">{text}</p> : null}
      {action}
    </div>
  );
}

export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="alert alert-danger">
      <span>{error}</span>
      {onRetry ? (
        <button className="link" onClick={onRetry}>
          Повторить
        </button>
      ) : null}
    </div>
  );
}

export function Alert({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return <div className={`alert alert-${tone}`}>{children}</div>;
}

export function KV({ rows }: { rows: [ReactNode, ReactNode][] }) {
  const visible = rows.filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== false);
  if (!visible.length) return null;
  return (
    <dl className="kv">
      {visible.map(([k, v], i) => (
        <div key={i}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ───────────── Загрузка данных ───────────── */

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({
    data: null,
    error: null,
    loading: true,
  });
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const load = useCallback(async (silent = false) => {
    if (!silent) setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await fnRef.current();
      setState({ data, error: null, loading: false });
    } catch (e) {
      setState((s) => ({ ...s, error: (e as Error).message, loading: false }));
    }
  }, []);
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return { ...state, reload: load, setData: (data: T) => setState((s) => ({ ...s, data })) };
}

/* ───────────── Всплывающие уведомления ───────────── */

type ToastItem = { id: number; text: string; tone: Tone };
let toastListener: ((t: ToastItem) => void) | null = null;
let toastId = 0;

export function toast(text: string, tone: Tone = 'neutral') {
  toastListener?.({ id: ++toastId, text, tone });
}

export function Toaster() {
  const [items, setItems] = useState<ToastItem[]>([]);
  useEffect(() => {
    toastListener = (t) => {
      setItems((list) => [...list, t]);
      setTimeout(() => setItems((list) => list.filter((x) => x.id !== t.id)), 3500);
    };
    return () => {
      toastListener = null;
    };
  }, []);
  return (
    <div className="toasts" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast toast-${t.tone}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
