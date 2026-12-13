'use client';

import Link from 'next/link';
import { useState } from 'react';
import { BEAT_STATUS_LABEL, formatMoney, type BeatStatus } from '@rdc/core/labels';
import { api } from '@/lib/client/api';
import { Badge, Button, Chips, Empty, ErrorBox, Spinner, useAsync } from '@/components/ui';
import { PlayButton } from '@/components/Player';

interface AdminBeat {
  id: string;
  title: string;
  status: BeatStatus;
  bpm: number | null;
  musicalKey: string | null;
  plays: number;
  genreName: string | null;
  coverUrl: string | null;
  previewUrl: string | null;
  minPrice: number | null;
}

const TONE: Record<BeatStatus, 'neutral' | 'success' | 'accent' | 'danger'> = {
  draft: 'neutral',
  published: 'success',
  sold: 'accent',
  archived: 'danger',
};

export default function AdminBeatsPage() {
  const data = useAsync(() => api<{ beats: AdminBeat[]; currency: string }>('/api/admin/beats'));
  const [filter, setFilter] = useState<'' | BeatStatus>('');
  const list = (data.data?.beats ?? []).filter((b) => !filter || b.status === filter);

  return (
    <div className="stack">
      <Button variant="primary" block href="/admin/beats/new">
        + Добавить бит
      </Button>
      <Chips
        value={filter}
        onChange={setFilter}
        items={[
          { value: '', label: 'Все' },
          { value: 'published', label: 'В продаже' },
          { value: 'draft', label: 'Черновики' },
          { value: 'sold', label: 'Проданы' },
          { value: 'archived', label: 'Архив' },
        ]}
      />
      {data.error ? <ErrorBox error={data.error} onRetry={() => data.reload()} /> : null}
      {!data.data && !data.error ? <Spinner /> : null}
      {data.data && !list.length ? <Empty title="Битов нет" text="Добавь первый бит — он появится в каталоге" /> : null}
      <div className="beat-list">
        {list.map((b) => (
          <Link key={b.id} href={`/admin/beats/${b.id}`} className="beat-row">
            {b.coverUrl ? <img className="cover" src={b.coverUrl} alt="" /> : <div className="cover cover-empty">RDC</div>}
            <div className="beat-meta">
              <strong>{b.title}</strong>
              <span className="muted small">
                {[b.genreName, b.bpm ? `${b.bpm} BPM` : null, `▶ ${b.plays}`].filter(Boolean).join(' · ')}
              </span>
              <span className="hstack">
                <Badge tone={TONE[b.status]}>{BEAT_STATUS_LABEL[b.status]}</Badge>
                {b.minPrice ? <span className="small">от {formatMoney(b.minPrice, data.data!.currency)}</span> : null}
              </span>
            </div>
            <PlayButton track={b.previewUrl ? { id: b.id, title: b.title, url: b.previewUrl, cover: b.coverUrl } : null} />
          </Link>
        ))}
      </div>
    </div>
  );
}
