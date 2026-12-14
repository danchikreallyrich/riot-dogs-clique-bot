'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { canManage, isStaff, ROLE_LABEL } from '@rdc/core/labels';
import { useAuth, useMe } from '@/components/Providers';
import { AdminLogin } from '@/components/AdminLogin';
import { Button } from '@/components/ui';
import { setToken } from '@/lib/client/api';
import { inTelegram } from '@/lib/client/telegram';

const TABS = [
  { href: '/admin', label: 'Заказы', manager: false },
  { href: '/admin/beats', label: 'Биты', manager: true },
  { href: '/admin/services', label: 'Услуги', manager: true },
  { href: '/admin/team', label: 'Команда', manager: true },
  { href: '/admin/settings', label: 'Настройки', manager: true },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = useMe();
  const { retry } = useAuth();
  const pathname = usePathname();
  if (!isStaff(me.role)) {
    // Вход по паролю: после него заново получаем профиль — уже с ролью «Владелец»
    return <AdminLogin onSuccess={() => retry()} />;
  }
  const webAdmin = me.telegramId <= 0 && !inTelegram();
  const manager = canManage(me.role);
  const active = (href: string) => (href === '/admin' ? pathname === '/admin' || pathname.startsWith('/admin/orders') : pathname.startsWith(href));
  return (
    <>
      <div className="spread" style={{ marginBottom: 12 }}>
        <h1>Админка</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span className="badge badge-accent">{ROLE_LABEL[me.role]}</span>
          {webAdmin ? (
            <Button
              small
              variant="ghost"
              onClick={() => {
                setToken(null);
                window.location.href = '/admin';
              }}
            >
              Выйти
            </Button>
          ) : null}
        </div>
      </div>
      <nav className="admin-nav">
        {TABS.filter((t) => manager || !t.manager).map((t) => (
          <Link key={t.href} href={t.href} className={active(t.href) ? 'active' : ''}>
            {t.label}
          </Link>
        ))}
      </nav>
      {children}
    </>
  );
}
