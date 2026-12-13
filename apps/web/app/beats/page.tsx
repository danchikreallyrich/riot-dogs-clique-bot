'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatMoney } from '@rdc/core/labels';
import { api } from '@/lib/client/api';
import { Chips, Empty, ErrorBox, PageHeader, Spinner, useAsync } from '@/components/ui';
import { PlayButton } from '@/components/Player';

interface BeatItem {
  id: string;
  title: string;
  bpm: number | null;
  musicalKey: string | null;
  tags: string[];
  genreName: string | null;
  coverUrl: string | null;
  previewUrl: string | null;
  minPrice: number | null;
}

export default function BeatsPage() {
  const router = useRouter();
  const [genre, setGenre] = useState('');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const genres = useAsync(() => api<{ genres: { id: number; name: string; slug: string }[] }>('/api/genres'));
  const beats = useAsync(
    () =>
      api<{ beats: BeatItem[]; currency: string }>(
        `/api/beats?genre=${encodeURIComponent(genre)}&q=${encodeURIComponent(debounced)}`,
      ),
    [genre, debounced],
  );

  return (
    <>
      <PageHeader title="Биты" subtitle="Жми ▶ чтобы послушать превью" />
      <div className="stack">
        <div className="search">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
            <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          <input
            type="search"
            placeholder="Название или тег"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Поиск битов"
          />
        </div>
        <Chips
          value={genre}
          onChange={setGenre}
          items={[{ value: '', label: 'Все' }, ...(genres.data?.genres ?? []).map((g) => ({ value: g.slug, label: g.name }))]}
        />

        {beats.error ? <ErrorBox error={beats.error} onRetry={() => beats.reload()} /> : null}
        {beats.loading && !beats.data ? <Spinner /> : null}
        {beats.data && !beats.data.beats.length ? (
          <Empty
            title="Пока пусто"
            text={genre || debounced ? 'Попробуй другой жанр или запрос' : 'Скоро здесь появятся новые биты'}
          />
        ) : null}

        <div className="beat-list">
          {beats.data?.beats.map((b) => (
            <div key={b.id} className="beat-row" onClick={() => router.push(`/beats/${b.id}`)}>
              {b.coverUrl ? (
                <img className="cover" src={b.coverUrl} alt="" loading="lazy" />
              ) : (
                <div className="cover cover-empty">RDC</div>
              )}
              <div className="beat-meta">
                <strong>{b.title}</strong>
                <span className="muted small">
                  {[b.genreName, b.bpm ? `${b.bpm} BPM` : null, b.musicalKey].filter(Boolean).join(' · ')}
                </span>
                {b.minPrice ? <span className="price-from">от {formatMoney(b.minPrice, beats.data!.currency)}</span> : null}
              </div>
              <PlayButton
                track={
                  b.previewUrl
                    ? { id: b.id, title: b.title, url: b.previewUrl, cover: b.coverUrl, subtitle: b.genreName }
                    : null
                }
              />
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
