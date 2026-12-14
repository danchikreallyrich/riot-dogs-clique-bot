'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatMoney } from '@rdc/core/labels';
import { api, type UploadedFile } from '@/lib/client/api';
import { haptic } from '@/lib/client/telegram';
import { Alert, Button, ErrorBox, Field, PageHeader, Section, Spinner, toast, useAsync } from '@/components/ui';
import { FileUpload } from '@/components/FileUpload';

interface ServiceItem {
  id: number;
  code: string;
  kind: 'mixing' | 'distribution';
  name: string;
  description: string | null;
  basePrice: number;
  revisionsIncluded: number;
}
interface EngineerItem {
  id: number;
  name: string;
  bio: string | null;
  avatarUrl: string | null;
  prices: Record<string, number>;
}

export default function MixingPage() {
  const router = useRouter();
  const data = useAsync(() => api<{ currency: string; services: ServiceItem[]; engineers: EngineerItem[] }>('/api/services'));
  const [serviceId, setServiceId] = useState<number | null>(null);
  const [engineerId, setEngineerId] = useState<number | 'any'>('any');
  const [trackTitle, setTrackTitle] = useState('');
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [link, setLink] = useState('');
  const [references, setReferences] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  const services = useMemo(() => (data.data?.services ?? []).filter((s) => s.kind === 'mixing'), [data.data]);
  useEffect(() => {
    if (serviceId === null && services.length) setServiceId(services[0].id);
  }, [services, serviceId]);

  const service = services.find((s) => s.id === serviceId);
  const engineers = (data.data?.engineers ?? []).filter((e) => serviceId && e.prices[String(serviceId)] !== undefined);
  const engineerIds = engineers.map((e) => e.id).join(',');
  useEffect(() => {
    // Один звукорежиссёр на услугу — выбираем его сразу
    if (engineers.length === 1 && engineerId !== engineers[0].id) setEngineerId(engineers[0].id);
    else if (engineerId !== 'any' && !engineers.some((e) => e.id === engineerId)) setEngineerId('any');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engineerIds, engineerId]);

  if (data.error) return <ErrorBox error={data.error} onRetry={() => data.reload()} />;
  if (!data.data) return <Spinner />;
  const currency = data.data.currency;

  const engineer = engineers.find((e) => e.id === engineerId);
  const engineerPrice = engineer && serviceId ? engineer.prices[String(serviceId)] : 0;
  const onlyPrice = engineers.length === 1 && serviceId ? engineers[0].prices[String(serviceId)] : 0;
  const price = engineerPrice > 0 ? engineerPrice : engineerId === 'any' && onlyPrice > 0 ? onlyPrice : service?.basePrice ?? 0;

  async function submit() {
    if (!service) return;
    setBusy(true);
    try {
      const { order } = await api<{ order: { id: string } }>('/api/orders', {
        body: {
          type: 'mixing',
          serviceId: service.id,
          engineerId: engineerId === 'any' ? null : engineerId,
          projectFileIds: files.map((f) => f.id),
          projectLink: link.trim() || null,
          trackTitle,
          references,
          comment,
        },
      });
      haptic('success');
      router.push(`/orders/${order.id}`);
    } catch (e) {
      haptic('error');
      toast((e as Error).message, 'danger');
      setBusy(false);
    }
  }

  if (!services.length) {
    return (
      <>
        <PageHeader title="Сведение и мастеринг" />
        <Alert>Услуги временно недоступны. Загляни позже.</Alert>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Сведение и мастеринг" subtitle="Выбери услугу и звукорежиссёра, загрузи проект" />
      <div className="stack">
        <Section title="1. Услуга">
          <div className="stack-sm">
            {services.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`option${serviceId === s.id ? ' selected' : ''}`}
                onClick={() => {
                  haptic('select');
                  setServiceId(s.id);
                }}
              >
                <span className="radio-dot" aria-hidden />
                <span className="option-body">
                  <strong>{s.name}</strong>
                  {s.description ? <span className="muted small">{s.description}</span> : null}
                  <span className="muted small">Бесплатных правок: {s.revisionsIncluded}</span>
                </span>
              </button>
            ))}
          </div>
        </Section>

        <Section title="2. Звукорежиссёр">
          <div className="stack-sm">
            {engineers.map((e) => (
              <button
                key={e.id}
                type="button"
                className={`option${engineerId === e.id ? ' selected' : ''}`}
                onClick={() => {
                  haptic('select');
                  setEngineerId(e.id);
                }}
              >
                {e.avatarUrl ? (
                  <img src={e.avatarUrl} alt="" width={40} height={40} style={{ borderRadius: '50%', objectFit: 'cover' }} />
                ) : (
                  <span className="radio-dot" aria-hidden />
                )}
                <span className="option-body">
                  <strong>{e.name}</strong>
                  {e.bio ? <span className="muted small">{e.bio}</span> : null}
                </span>
                <span className="option-price">
                  {e.prices[String(serviceId)] > 0 ? formatMoney(e.prices[String(serviceId)], currency) : 'цену назовём'}
                </span>
              </button>
            ))}
            {engineers.length !== 1 && (
              <button
                type="button"
                className={`option${engineerId === 'any' ? ' selected' : ''}`}
                onClick={() => setEngineerId('any')}
              >
                <span className="radio-dot" aria-hidden />
                <span className="option-body">
                  <strong>Любой свободный</strong>
                  <span className="muted small">Команда сама назначит звукорежиссёра</span>
                </span>
                <span className="option-price">
                  {service && service.basePrice > 0 ? formatMoney(service.basePrice, currency) : 'цену назовём'}
                </span>
              </button>
            )}
          </div>
        </Section>

        <Section title="3. Проект">
          <Field label="Название трека">
            <input value={trackTitle} onChange={(e) => setTrackTitle(e.target.value)} placeholder="Например: Ночной город" />
          </Field>
          <Field label="Файлы проекта" hint="Дорожки вокала и бит (WAV), или архив ZIP/RAR. Можно несколько файлов.">
            <FileUpload
              kind="project"
              multiple
              value={files}
              onChange={setFiles}
              accept="audio/*,.zip,.rar,.7z,.wav,.aif,.aiff,.flac,.mp3"
              label="Загрузить файлы"
            />
          </Field>
          <Field label="…или ссылка на проект" hint="Google Drive, Dropbox, Яндекс Диск — открой доступ по ссылке">
            <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" inputMode="url" />
          </Field>
          <Field label="Референсы" hint="Треки, под звук которых хочешь попасть">
            <textarea rows={2} value={references} onChange={(e) => setReferences(e.target.value)} placeholder="Ссылки или названия" />
          </Field>
          <Field label="Пожелания">
            <textarea rows={3} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Что важно в звуке" />
          </Field>
        </Section>

        <div className="card spread">
          <span className="muted">Итого</span>
          <strong className="money">{price > 0 ? formatMoney(price, currency) : 'цену назначит команда'}</strong>
        </div>
        <Button variant="primary" block loading={busy} disabled={!service || (!files.length && !link.trim())} onClick={submit}>
          {price > 0 ? 'Оформить заказ' : 'Отправить заявку'}
        </Button>
        <p className="muted small" style={{ textAlign: 'center' }}>
          {price > 0
            ? 'После оформления откроется оплата. Работа начнётся, когда подтвердим платёж.'
            : 'Команда назначит цену и пришлёт её в бота, после этого можно будет оплатить.'}
        </p>
      </div>
    </>
  );
}
