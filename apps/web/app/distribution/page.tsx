'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatMoney } from '@rdc/core/labels';
import { api, type UploadedFile } from '@/lib/client/api';
import { haptic } from '@/lib/client/telegram';
import { Alert, Button, ErrorBox, Field, PageHeader, Section, Spinner, toast, useAsync } from '@/components/ui';
import { FileUpload, checkCover } from '@/components/FileUpload';
import { useMe } from '@/components/Providers';

function inDays(n: number) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

export default function DistributionPage() {
  const router = useRouter();
  const me = useMe();
  const data = useAsync(() =>
    api<{ currency: string; services: { id: number; kind: string; name: string; basePrice: number; description: string | null }[] }>(
      '/api/services',
    ),
  );
  const [f, setF] = useState({
    title: '',
    artist: me.artistName ?? '',
    feats: '',
    version: '',
    genre: '',
    releaseDate: inDays(14),
    language: 'Русский',
    explicit: false,
    isInstrumental: false,
    musicAuthors: '',
    lyricsAuthors: '',
    lyrics: '',
    comment: '',
  });
  const [track, setTrack] = useState<UploadedFile[]>([]);
  const [cover, setCover] = useState<UploadedFile[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setF((s) => ({ ...s, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value }));

  if (data.error) return <ErrorBox error={data.error} onRetry={() => data.reload()} />;
  if (!data.data) return <Spinner />;
  const service = data.data.services.find((s) => s.kind === 'distribution');
  if (!service) {
    return (
      <>
        <PageHeader title="Дистрибуция" />
        <Alert>Дистрибуция временно недоступна.</Alert>
      </>
    );
  }

  async function submit() {
    setBusy(true);
    try {
      const { comment, ...release } = f;
      const { order } = await api<{ order: { id: string } }>('/api/orders', {
        body: { type: 'distribution', release, comment, trackFileId: track[0]?.id, coverFileId: cover[0]?.id },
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
    <>
      <PageHeader title="Дистрибуция" subtitle="Выпустим трек на Spotify, Apple Music, Яндекс Музыку, VK Музыку и другие площадки" />
      <div className="stack">
        <Section title="Файлы">
          <Field label="Трек" hint="WAV 16/24 bit, 44.1 кГц — финальный мастер">
            <FileUpload kind="track" value={track} onChange={setTrack} accept=".wav,audio/wav,audio/x-wav,.flac" label="Загрузить трек" />
          </Field>
          <Field label="Обложка" hint="JPG или PNG, квадрат, минимум 3000×3000 px. Без ссылок, логотипов площадок и мелкого текста.">
            <FileUpload
              kind="cover"
              value={cover}
              onChange={setCover}
              accept="image/jpeg,image/png"
              label="Загрузить обложку"
              validate={checkCover}
              maxSizeMb={25}
            />
          </Field>
        </Section>

        <Section title="Релиз">
          <Field label="Название трека *">
            <input value={f.title} onChange={set('title')} />
          </Field>
          <Field label="Артист *" hint="Ник точно как на площадках">
            <input value={f.artist} onChange={set('artist')} />
          </Field>
          <Field label="Фиты" hint="Через запятую, если есть">
            <input value={f.feats} onChange={set('feats')} />
          </Field>
          <div className="grid2">
            <Field label="Жанр *">
              <input value={f.genre} onChange={set('genre')} placeholder="Hyperpop" />
            </Field>
            <Field label="Язык">
              <input value={f.language} onChange={set('language')} />
            </Field>
          </div>
          <div className="grid2">
            <Field label="Дата релиза *" hint="Лучше за 2+ недели — для питчинга">
              <input type="date" value={f.releaseDate} min={inDays(0)} onChange={set('releaseDate')} />
            </Field>
            <Field label="Версия" hint="Speed up, Remix…">
              <input value={f.version} onChange={set('version')} />
            </Field>
          </div>
          <label className="check">
            <input type="checkbox" checked={f.explicit} onChange={set('explicit')} />
            Есть мат / 18+
          </label>
          <label className="check">
            <input type="checkbox" checked={f.isInstrumental} onChange={set('isInstrumental')} />
            Инструментал (без слов)
          </label>
        </Section>

        <Section title="Авторы">
          <Field label="Авторы музыки *" hint="Настоящие имя и фамилия, через запятую">
            <input value={f.musicAuthors} onChange={set('musicAuthors')} />
          </Field>
          {!f.isInstrumental ? (
            <>
              <Field label="Авторы текста *" hint="Настоящие имя и фамилия, через запятую">
                <input value={f.lyricsAuthors} onChange={set('lyricsAuthors')} />
              </Field>
              <Field label="Текст песни" hint="Необязательно — для синхронизации текста на площадках">
                <textarea rows={5} value={f.lyrics} onChange={set('lyrics')} />
              </Field>
            </>
          ) : null}
          <Field label="Комментарий для команды">
            <textarea rows={2} value={f.comment} onChange={set('comment')} />
          </Field>
        </Section>

        <div className="card spread">
          <span className="muted">Стоимость</span>
          <strong className="money">
            {service.basePrice > 0 ? formatMoney(service.basePrice, data.data.currency) : 'цену назначит команда'}
          </strong>
        </div>
        <Button variant="primary" block loading={busy} disabled={!track.length || !cover.length} onClick={submit}>
          Отправить релиз
        </Button>
      </div>
    </>
  );
}
