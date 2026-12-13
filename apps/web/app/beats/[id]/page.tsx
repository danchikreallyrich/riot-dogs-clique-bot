'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { formatMoney } from '@rdc/core/labels';
import { api } from '@/lib/client/api';
import { haptic } from '@/lib/client/telegram';
import { Alert, Button, ErrorBox, Section, Spinner, toast, useAsync } from '@/components/ui';
import { PlayButton } from '@/components/Player';

interface BeatDetail {
  id: string;
  title: string;
  bpm: number | null;
  musicalKey: string | null;
  tags: string[];
  description: string | null;
  genreName: string | null;
  coverUrl: string | null;
  previewUrl: string | null;
  licenses: {
    licenseTypeId: number;
    name: string;
    description: string | null;
    delivers: string[];
    isExclusive: boolean;
    price: number;
  }[];
}

const DELIVERS: Record<string, string> = { mp3: 'MP3', wav: 'WAV', stems: 'Трекауты' };

export default function BeatPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const data = useAsync(() => api<{ beat: BeatDetail; currency: string }>(`/api/beats/${id}`), [id]);
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data.data && selected === null) setSelected(data.data.beat.licenses[0]?.licenseTypeId ?? null);
  }, [data.data, selected]);

  if (data.error) return <ErrorBox error={data.error} onRetry={() => data.reload()} />;
  if (!data.data) return <Spinner />;
  const { beat, currency } = data.data;
  const lic = beat.licenses.find((l) => l.licenseTypeId === selected);
  const track = beat.previewUrl
    ? { id: beat.id, title: beat.title, url: beat.previewUrl, cover: beat.coverUrl, subtitle: beat.genreName }
    : null;

  async function buy() {
    if (!lic) return;
    setBusy(true);
    try {
      const { order } = await api<{ order: { id: string } }>('/api/orders', {
        body: { type: 'beat', beatId: beat.id, licenseTypeId: lic.licenseTypeId },
      });
      haptic('success');
      router.push(`/orders/${order.id}`);
    } catch (e) {
      haptic('error');
      toast((e as Error).message, 'danger');
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="beat-hero">
        {beat.coverUrl ? (
          <img className="cover cover-lg" src={beat.coverUrl} alt="" />
        ) : (
          <div className="cover cover-lg cover-empty" style={{ fontSize: 28 }}>
            RDC
          </div>
        )}
        <PlayButton track={track} size="lg" />
      </div>

      <div className="stack-sm">
        <h1>{beat.title}</h1>
        <span className="muted">
          {[beat.genreName, beat.bpm ? `${beat.bpm} BPM` : null, beat.musicalKey].filter(Boolean).join(' · ')}
        </span>
        {beat.tags.length ? (
          <div className="tags">
            {beat.tags.map((t) => (
              <span key={t} className="tag">
                #{t}
              </span>
            ))}
          </div>
        ) : null}
        {beat.description ? <p className="pre">{beat.description}</p> : null}
      </div>

      <Section title="Лицензия">
        <div className="stack-sm">
          {beat.licenses.map((l) => (
            <button
              key={l.licenseTypeId}
              type="button"
              className={`option${selected === l.licenseTypeId ? ' selected' : ''}`}
              onClick={() => {
                haptic('select');
                setSelected(l.licenseTypeId);
              }}
            >
              <span className="radio-dot" aria-hidden />
              <span className="option-body">
                <strong>{l.name}</strong>
                <span className="muted small">{l.delivers.map((d) => DELIVERS[d] ?? d).join(' + ')}</span>
                {l.description ? <span className="muted small">{l.description}</span> : null}
              </span>
              <span className="option-price">{formatMoney(l.price, currency)}</span>
            </button>
          ))}
        </div>
        {lic?.isExclusive ? (
          <Alert tone="warning">После покупки эксклюзива бит снимается с продажи и становится только твоим.</Alert>
        ) : null}
      </Section>

      <Button variant="primary" block loading={busy} disabled={!lic} onClick={buy}>
        {lic ? `Купить за ${formatMoney(lic.price, currency)}` : 'Выбери лицензию'}
      </Button>
      <p className="muted small" style={{ textAlign: 'center' }}>
        Файлы без тега придут сразу после подтверждения оплаты — в заказ и в чат с ботом.
      </p>
    </div>
  );
}
