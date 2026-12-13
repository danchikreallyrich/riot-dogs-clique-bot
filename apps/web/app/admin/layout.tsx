'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { canManage, isStaff, ROLE_LABEL } from '@rdc/core/labels';
import { useMe } from '@/components/Providers';
import { Empty } from '@/components/ui';

const TABS = [
  { href: '/admin', label: 'Заказы', manager: false },
  { href: '/admin/beats', label: 'Биты', manager: true },
  { href: '/admin/services', label: 'Услуги', manager: true },
  { href: '/admin/team', label: 'Команда', manager: true },
  { href: '/admin/settings', label: 'Настройки', manager: true },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const me = useMe();
  const pathname = usePathname();
  if (!isStaff(me.role)) {
    return <Empty title="Нет доступа" text="Этот раздел — только для команды RIOT DOGS CLIQUE." />;
  }
  const manager = canManage(me.role);
  const active = (href: string) => (href === '/admin' ? pathname === '/admin' || pathname.startsWith('/admin/orders') : pathname.startsWith(href));
  return (
    <>
      <div className="spread" style={{ marginBottom: 12 }}>
        <h1>Админка</h1>
        <span className="badge badge-accent">{ROLE_LABEL[me.role]}</span>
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
