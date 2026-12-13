'use client';

import { useEffect, useState } from 'react';
import { ROLE_LABEL, type UserRole } from '@rdc/core/labels';
import { api } from '@/lib/client/api';
import { useMe } from '@/components/Providers';
import { Alert, Chips, Empty, ErrorBox, Spinner, toast, useAsync } from '@/components/ui';

interface UserRow {
  id: string;
  telegramId: number;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
  artistName: string | null;
  role: UserRole;
  botStarted: boolean;
}

const ROLES: UserRole[] = ['artist', 'engineer', 'manager', 'owner'];

export default function AdminTeamPage() {
  const me = useMe();
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  const [role, setRole] = useState<'' | UserRole>('');
  useEffect(() => {
    const t = setTimeout(() => setDq(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const data = useAsync(() => api<{ users: UserRow[] }>(`/api/admin/users?q=${encodeURIComponent(dq)}&role=${role}`), [dq, role]);

  async function changeRole(u: UserRow, next: UserRole) {
    try {
      await api('/api/admin/users', { body: { userId: u.id, role: next } });
      toast(`${u.firstName ?? u.username ?? 'Пользователь'}: ${ROLE_LABEL[next]}`, 'success');
      data.reload(true);
    } catch (e) {
      toast((e as Error).message, 'danger');
      data.reload(true);
    }
  }

  return (
    <div className="stack">
      <Alert>
        Здесь все, кто заходил в бота. Чтобы добавить человека в команду — попроси его нажать «Старт» в боте, найди тут и
        поменяй роль. Менеджеров и владельцев назначает только владелец.
      </Alert>
      <input placeholder="Поиск: имя, @username, ID" value={q} onChange={(e) => setQ(e.target.value)} />
      <Chips
        value={role}
        onChange={setRole}
        items={[{ value: '', label: 'Все' }, ...ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))]}
      />
      {data.error ? <ErrorBox error={data.error} /> : null}
      {!data.data && !data.error ? <Spinner /> : null}
      {data.data && !data.data.users.length ? <Empty title="Никого не нашли" /> : null}
      <div className="card" style={{ padding: '0 16px' }}>
        {data.data?.users.map((u) => (
          <div key={u.id} className="table-row">
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong>{u.artistName || [u.firstName, u.lastName].filter(Boolean).join(' ') || 'Без имени'}</strong>
              <div className="muted small">
                {u.username ? `@${u.username} · ` : ''}ID {u.telegramId}
                {!u.botStarted ? ' · не запускал бота' : ''}
              </div>
            </div>
            <select
              style={{ width: 150 }}
              value={u.role}
              disabled={u.id === me.id}
              onChange={(e) => void changeRole(u, e.target.value as UserRole)}
              aria-label="Роль"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABEL[r]}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
    </div>
  );
}
