'use client';

import { useEffect, useState } from 'react';
import { CURRENCIES } from '@rdc/core/labels';
import { api } from '@/lib/client/api';
import { useMe } from '@/components/Providers';
import { Badge, Button, ErrorBox, Field, Section, Spinner, toast, useAsync } from '@/components/ui';

interface Settings {
  currency: string;
  paymentDetails: string;
  paymentInExternalBrowser: boolean;
  supportContact: string;
}

export default function AdminSettingsPage() {
  const data = useAsync(() => api<{ settings: Settings }>('/api/admin/settings'));
  const genres = useAsync(() => api<{ genres: { id: number; name: string; isActive: boolean }[] }>('/api/admin/catalog'));
  const [s, setS] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [newGenre, setNewGenre] = useState('');
  const me = useMe();
  const [pw, setPw] = useState('');
  const [pwBusy, setPwBusy] = useState(false);

  useEffect(() => {
    if (data.data && !s) setS(data.data.settings);
  }, [data.data, s]);

  if (data.error) return <ErrorBox error={data.error} />;
  if (!s) return <Spinner />;

  async function save() {
    setBusy(true);
    try {
      const r = await api<{ settings: Settings }>('/api/admin/settings', { method: 'PUT', body: s });
      setS(r.settings);
      toast('Настройки сохранены', 'success');
    } catch (e) {
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function saveGenre(id: number | null, name: string, isActive = true) {
    try {
      await api('/api/admin/catalog', { body: { entity: 'genre', id, data: { name, isActive } } });
      setNewGenre('');
      genres.reload(true);
    } catch (e) {
      toast((e as Error).message, 'danger');
    }
  }

  return (
    <div className="stack">
      <Section title="Оплата">
        <Field label="Реквизиты" hint="Что видит артист при оплате: номер карты или телефона, банк, получатель">
          <textarea
            rows={5}
            value={s.paymentDetails}
            onChange={(e) => setS({ ...s, paymentDetails: e.target.value })}
            placeholder={'Карта: 0000 0000 0000 0000\nПолучатель: Имя Ф.'}
          />
        </Field>
        <Field label="Валюта цен">
          <select value={s.currency} onChange={(e) => setS({ ...s, currency: e.target.value })}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </Field>
        <label className="check">
          <input
            type="checkbox"
            checked={s.paymentInExternalBrowser}
            onChange={(e) => setS({ ...s, paymentInExternalBrowser: e.target.checked })}
          />
          Открывать оплату в браузере, а не внутри Telegram
        </label>
        <p className="muted small">
          Рекомендуем оставить включённым: по правилам Telegram цифровые товары внутри ботов продаются только за Stars.
        </p>
        <Field label="Контакт поддержки" hint="Показывается на странице оплаты и в /help">
          <input value={s.supportContact} onChange={(e) => setS({ ...s, supportContact: e.target.value })} placeholder="@manager" />
        </Field>
        <Button variant="primary" block loading={busy} onClick={save}>
          Сохранить
        </Button>
      </Section>

      {me.role === 'owner' ? (
        <Section title="Пароль админки">
          <p className="muted small">По этому паролю команда входит в админку. Сменить можно в любой момент.</p>
          <div className="inline-form">
            <input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Новый пароль" />
            <Button
              loading={pwBusy}
              disabled={pw.trim().length < 4}
              onClick={async () => {
                setPwBusy(true);
                try {
                  await api('/api/admin/password', { method: 'PUT', body: { password: pw } });
                  setPw('');
                  toast('Пароль сменён', 'success');
                } catch (e) {
                  toast((e as Error).message, 'danger');
                } finally {
                  setPwBusy(false);
                }
              }}
            >
              Сменить
            </Button>
          </div>
        </Section>
      ) : null}

      <Section title="Жанры">
        <div className="inline-form">
          <input value={newGenre} onChange={(e) => setNewGenre(e.target.value)} placeholder="Новый жанр" />
          <Button disabled={!newGenre.trim()} onClick={() => void saveGenre(null, newGenre.trim())}>
            Добавить
          </Button>
        </div>
        <div className="card" style={{ padding: '0 16px' }}>
          {genres.data?.genres.map((g) => (
            <div key={g.id} className="table-row">
              <span style={{ flex: 1 }}>{g.name}</span>
              {!g.isActive ? <Badge tone="danger">Скрыт</Badge> : null}
              <Button small variant="ghost" onClick={() => void saveGenre(g.id, g.name, !g.isActive)}>
                {g.isActive ? 'Скрыть' : 'Показать'}
              </Button>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}
