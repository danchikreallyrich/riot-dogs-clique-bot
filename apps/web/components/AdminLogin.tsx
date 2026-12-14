'use client';

import { useState } from 'react';
import { api, setToken } from '@/lib/client/api';
import { haptic } from '@/lib/client/telegram';
import type { Me } from './Providers';
import { Button, Card } from './ui';

/** Вход в админку по паролю команды. */
export function AdminLogin({ onSuccess }: { onSuccess: (user: Me) => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!password.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ token?: string; user: Me }>('/api/auth/admin', { body: { password } });
      if (r.token) setToken(r.token);
      haptic('success');
      onSuccess(r.user);
    } catch (err) {
      haptic('error');
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-login">
      <Card>
        <form className="stack-sm" onSubmit={submit}>
          <h2 className="h3">🔐 Вход в админку</h2>
          <p className="muted small">Только для команды RIOT DOGS CLIQUE. Введи пароль.</p>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Пароль"
            aria-label="Пароль"
            autoFocus
          />
          {error ? <p className="small" style={{ color: 'var(--danger)' }}>{error}</p> : null}
          <Button variant="primary" block loading={busy} disabled={!password.trim()}>
            Войти
          </Button>
        </form>
      </Card>
    </div>
  );
}
