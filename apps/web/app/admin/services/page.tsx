'use client';

import { useState } from 'react';
import { formatMoney } from '@rdc/core/labels';
import { api, type UploadedFile } from '@/lib/client/api';
import { Badge, Button, Card, ErrorBox, Field, Section, Spinner, toast, useAsync } from '@/components/ui';
import { FileUpload } from '@/components/FileUpload';

interface ServiceRow {
  id: number;
  code: string;
  kind: 'mixing' | 'distribution';
  name: string;
  description: string | null;
  basePrice: number;
  revisionsIncluded: number;
  isActive: boolean;
}
interface EngineerRow {
  id: number;
  name: string;
  bio: string | null;
  isActive: boolean;
  avatarFileId: string | null;
  avatarUrl: string | null;
  username: string | null;
  telegramId: number | null;
  prices: Record<string, number>;
}
interface CatalogData {
  currency: string;
  services: ServiceRow[];
  engineers: EngineerRow[];
}

export default function AdminServicesPage() {
  const data = useAsync(() => api<CatalogData>('/api/admin/catalog'));
  const [editing, setEditing] = useState<number | 'new' | null>(null);

  if (data.error) return <ErrorBox error={data.error} onRetry={() => data.reload()} />;
  if (!data.data) return <Spinner />;
  const { services, engineers, currency } = data.data;
  const mixingServices = services.filter((s) => s.kind === 'mixing');
  const reload = () => data.reload(true);

  return (
    <div className="stack">
      <Section title="Услуги">
        <p className="muted small">
          Базовая цена используется, когда артист выбирает «любой звукорежиссёр». 0 — цену назначает менеджер вручную.
        </p>
        {services.map((s) => (
          <ServiceCard key={s.id} service={s} currency={currency} onSaved={reload} />
        ))}
      </Section>

      <Section
        title="Звукорежиссёры и команда"
        aside={
          editing === null ? (
            <Button small onClick={() => setEditing('new')}>
              + Добавить
            </Button>
          ) : null
        }
      >
        {editing === 'new' ? (
          <EngineerForm services={mixingServices} currency={currency} onDone={() => { setEditing(null); reload(); }} onCancel={() => setEditing(null)} />
        ) : null}
        {engineers.map((e) =>
          editing === e.id ? (
            <EngineerForm
              key={e.id}
              engineer={e}
              services={mixingServices}
              currency={currency}
              onDone={() => {
                setEditing(null);
                reload();
              }}
              onCancel={() => setEditing(null)}
            />
          ) : (
            <Card key={e.id} onClick={() => setEditing(e.id)}>
              <div className="spread">
                <div className="hstack">
                  {e.avatarUrl ? <img src={e.avatarUrl} alt="" width={40} height={40} style={{ borderRadius: '50%', objectFit: 'cover' }} /> : null}
                  <div className="stack-sm" style={{ gap: 2 }}>
                    <strong>{e.name}</strong>
                    <span className="muted small">
                      {e.username ? `@${e.username}` : e.telegramId ? `ID ${e.telegramId}` : 'Telegram не привязан'}
                    </span>
                  </div>
                </div>
                {!e.isActive ? <Badge tone="danger">Скрыт</Badge> : null}
              </div>
              <div className="tags" style={{ marginTop: 10 }}>
                {mixingServices
                  .filter((s) => e.prices[String(s.id)] !== undefined)
                  .map((s) => (
                    <span key={s.id} className="tag">
                      {s.name}: {e.prices[String(s.id)] > 0 ? formatMoney(e.prices[String(s.id)], currency) : 'цена по заказу'}
                    </span>
                  ))}
              </div>
            </Card>
          ),
        )}
        {!engineers.length && editing !== 'new' ? <p className="muted small">Звукорежиссёров пока нет.</p> : null}
      </Section>
    </div>
  );
}

function ServiceCard({ service, currency, onSaved }: { service: ServiceRow; currency: string; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({
    name: service.name,
    description: service.description ?? '',
    basePrice: String(service.basePrice),
    revisionsIncluded: String(service.revisionsIncluded),
    isActive: service.isActive,
  });
  const [busy, setBusy] = useState(false);
  if (!open) {
    return (
      <Card onClick={() => setOpen(true)}>
        <div className="spread">
          <strong>{service.name}</strong>
          {service.isActive ? (
            <span className="money">{service.basePrice ? formatMoney(service.basePrice, currency) : 'цена вручную'}</span>
          ) : (
            <Badge tone="danger">Выключена</Badge>
          )}
        </div>
        {service.kind === 'mixing' ? <span className="muted small">Бесплатных правок: {service.revisionsIncluded}</span> : null}
      </Card>
    );
  }
  return (
    <Card>
      <div className="stack-sm">
        <Field label="Название">
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="Описание">
          <textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>
        <div className="grid2">
          <Field label={`Базовая цена, ${currency}`}>
            <input inputMode="numeric" value={f.basePrice} onChange={(e) => setF({ ...f, basePrice: e.target.value.replace(/\D/g, '') })} />
          </Field>
          {service.kind === 'mixing' ? (
            <Field label="Бесплатных правок">
              <input inputMode="numeric" value={f.revisionsIncluded} onChange={(e) => setF({ ...f, revisionsIncluded: e.target.value.replace(/\D/g, '') })} />
            </Field>
          ) : null}
        </div>
        <label className="check">
          <input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} />
          Услуга доступна артистам
        </label>
        <div className="grid2">
          <Button onClick={() => setOpen(false)}>Отмена</Button>
          <Button
            variant="primary"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api('/api/admin/catalog', {
                  body: {
                    entity: 'service',
                    id: service.id,
                    data: { ...f, basePrice: Number(f.basePrice || 0), revisionsIncluded: Number(f.revisionsIncluded || 0) },
                  },
                });
                toast('Сохранено', 'success');
                setOpen(false);
                onSaved();
              } catch (e) {
                toast((e as Error).message, 'danger');
              } finally {
                setBusy(false);
              }
            }}
          >
            Сохранить
          </Button>
        </div>
      </div>
    </Card>
  );
}

function EngineerForm({
  engineer,
  services,
  currency,
  onDone,
  onCancel,
}: {
  engineer?: EngineerRow;
  services: ServiceRow[];
  currency: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [f, setF] = useState({
    name: engineer?.name ?? '',
    bio: engineer?.bio ?? '',
    telegram: engineer?.username ? `@${engineer.username}` : engineer?.telegramId ? String(engineer.telegramId) : '',
    isActive: engineer?.isActive ?? true,
  });
  const [avatar, setAvatar] = useState<UploadedFile[]>(
    engineer?.avatarFileId ? [{ id: engineer.avatarFileId, name: 'Аватар', size: 0, kind: 'avatar', mimeType: 'image/*' }] : [],
  );
  const [prices, setPrices] = useState<Record<string, string>>(
    Object.fromEntries(
      services.map((s) => {
        const p = engineer?.prices[String(s.id)];
        return [String(s.id), p === undefined || p === null ? '' : String(p)];
      }),
    ),
  );
  const [busy, setBusy] = useState(false);

  return (
    <Card>
      <div className="stack-sm">
        <h3 className="h3">{engineer ? 'Редактировать' : 'Новый звукорежиссёр'}</h3>
        <Field label="Имя *">
          <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="О себе" hint="Видят артисты при выборе">
          <textarea rows={2} value={f.bio} onChange={(e) => setF({ ...f, bio: e.target.value })} placeholder="Свожу hyperpop и glo, 5 лет опыта" />
        </Field>
        <Field label="Telegram" hint="@username или ID. Человек должен один раз нажать «Старт» в боте — тогда ему будут приходить заказы.">
          <input value={f.telegram} onChange={(e) => setF({ ...f, telegram: e.target.value })} placeholder="@username" />
        </Field>
        <Field label="Аватар">
          <FileUpload kind="avatar" accept="image/*" value={avatar} onChange={setAvatar} label="Загрузить фото" maxSizeMb={10} />
        </Field>
        <span className="label">Цены, {currency}: пусто — не делает, 0 — цену называет команда в заказе</span>
        <div className="price-grid">
          {services.map((s) => (
            <PriceInput
              key={s.id}
              label={s.name}
              value={prices[String(s.id)] ?? ''}
              onChange={(v) => setPrices((p) => ({ ...p, [String(s.id)]: v }))}
            />
          ))}
        </div>
        <label className="check">
          <input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} />
          Показывать артистам
        </label>
        <div className="grid2">
          <Button onClick={onCancel}>Отмена</Button>
          <Button
            variant="primary"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api('/api/admin/catalog', {
                  body: {
                    entity: 'engineer',
                    id: engineer?.id ?? null,
                    data: {
                      ...f,
                      avatarFileId: avatar[0]?.id ?? null,
                      prices: Object.fromEntries(Object.entries(prices).map(([k, v]) => [k, v === '' ? null : Number(v)])),
                    },
                  },
                });
                toast('Сохранено', 'success');
                onDone();
              } catch (e) {
                toast((e as Error).message, 'danger');
              } finally {
                setBusy(false);
              }
            }}
          >
            Сохранить
          </Button>
        </div>
      </div>
    </Card>
  );
}

function PriceInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <>
      <span className="small">{label}</span>
      <input inputMode="numeric" value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} placeholder="—" />
    </>
  );
}
