'use client';

import Link from 'next/link';
import { isStaff } from '@rdc/core/labels';
import { Logo, useMe } from '@/components/Providers';
import { OrderCard, type OrderListItem } from '@/components/OrderCard';
import { Section, useAsync } from '@/components/ui';
import { api } from '@/lib/client/api';

export default function HomePage() {
  const me = useMe();
  const orders = useAsync(() => api<{ orders: OrderListItem[] }>('/api/orders'));
  const active = (orders.data?.orders ?? []).filter((o) => o.status !== 'done' && o.status !== 'cancelled').slice(0, 3);
  const staff = isStaff(me.role);
  const name = me.artistName || me.firstName || me.username || 'артист';

  return (
    <>
      <div className="home-hero">
        <Logo />
        {me.photoUrl ? <img src={me.photoUrl} alt="" width={44} height={44} style={{ borderRadius: '50%' }} /> : null}
      </div>
      <p className="muted" style={{ marginBottom: 16 }}>
        Йо, {name}! Что делаем сегодня?
      </p>

      <nav className="tiles">
        <Link href="/beats" className="tile tile-wide">
          <span className="tile-icon" aria-hidden>
            🎧
          </span>
          <div>
            <div className="tile-title">Биты</div>
            <span className="muted small">Слушай и покупай: лизинг или эксклюзив</span>
          </div>
        </Link>
        <Link href="/mixing" className="tile">
          <span className="tile-icon" aria-hidden>
            🎚
          </span>
          <div>
            <div className="tile-title">Сведение</div>
            <span className="muted small">и мастеринг</span>
          </div>
        </Link>
        <Link href="/distribution" className="tile">
          <span className="tile-icon" aria-hidden>
            🚀
          </span>
          <div>
            <div className="tile-title">Релиз</div>
            <span className="muted small">дистрибуция на стриминги</span>
          </div>
        </Link>
        <Link href="/orders" className="tile" style={staff ? undefined : { gridColumn: 'span 2', minHeight: 88 }}>
          <span className="tile-icon" aria-hidden>
            📦
          </span>
          <div>
            <div className="tile-title">Мои заказы</div>
            <span className="muted small">статусы и файлы</span>
          </div>
        </Link>
        {staff ? (
          <Link href="/admin" className="tile">
            <span className="tile-icon" aria-hidden>
              🛠
            </span>
            <div>
              <div className="tile-title">Админка</div>
              <span className="muted small">заказы и каталог</span>
            </div>
          </Link>
        ) : null}
      </nav>

      {active.length ? (
        <Section
          title="Активные заказы"
          aside={
            <Link href="/orders" className="link small">
              Все
            </Link>
          }
        >
          <div className="stack-sm">
            {active.map((o) => (
              <OrderCard key={o.id} order={o} href={`/orders/${o.id}`} />
            ))}
          </div>
        </Section>
      ) : null}

      {!staff ? (
        <div className="home-footer">
          <Link href="/admin" className="link small muted">
            🔐 Вход для команды
          </Link>
        </div>
      ) : null}
    </>
  );
}
