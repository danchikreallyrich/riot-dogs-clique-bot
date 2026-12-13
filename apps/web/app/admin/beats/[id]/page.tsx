'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { BEAT_STATUS_LABEL, type BeatStatus } from '@rdc/core/labels';
import { api, type UploadedFile } from '@/lib/client/api';
import { haptic } from '@/lib/client/telegram';
import { Button, ErrorBox, Field, Section, Spinner, toast, useAsync } from '@/components/ui';
import { FileUpload } from '@/components/FileUpload';

interface Catalog {
  currency: string;
  genres: { id: number; name: string; isActive: boolean }[];
  licenseTypes: { id: number; name: string; code: string; isExclusive: boolean }[];
}

interface BeatData {
  beat: {
    id: string;
    title: string;
    genreId: number | null;
    bpm: number | null;
    musicalKey: string | null;
    tags: string[];
    description: string | null;
    status: BeatStatus;
    coverFileId: string | null;
    previewFileId: string | null;
    mp3FileId: string | null;
    wavFileId: string | null;
    stemsFileId: string | null;
    licenses: { licenseTypeId: number; price: number; isActive: boolean }[];
  };
  files: Record<string, UploadedFile>;
}

type FileSlot = 'cover' | 'preview' | 'mp3' | 'wav' | 'stems';

export default function AdminBeatEditPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new';
  const router = useRouter();
  const catalog = useAsync(() => api<Catalog>('/api/admin/catalog'));
  const existing = useAsync(() => (isNew ? Promise.resolve(null) : api<BeatData>(`/api/admin/beats/${id}`)), [id]);

  const [form, setForm] = useState({ title: '', genreId: '', bpm: '', musicalKey: '', tags: '', description: '' });
  const [status, setStatus] = useState<BeatStatus>('draft');
  const [files, setFiles] = useState<Record<FileSlot, UploadedFile[]>>({ cover: [], preview: [], mp3: [], wav: [], stems: [] });
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(isNew);

  useEffect(() => {
    const d = existing.data;
    if (!d || loaded) return;
    const b = d.beat;
    setForm({
      title: b.title,
      genreId: b.genreId ? String(b.genreId) : '',
      bpm: b.bpm ? String(b.bpm) : '',
      musicalKey: b.musicalKey ?? '',
      tags: b.tags.join(', '),
      description: b.description ?? '',
    });
    setStatus(b.status);
    const pick = (fid: string | null) => (fid && d.files[fid] ? [d.files[fid]] : []);
    setFiles({
      cover: pick(b.coverFileId),
      preview: pick(b.previewFileId),
      mp3: pick(b.mp3FileId),
      wav: pick(b.wavFileId),
      stems: pick(b.stemsFileId),
    });
    setPrices(Object.fromEntries(b.licenses.filter((l) => l.isActive).map((l) => [String(l.licenseTypeId), String(l.price)])));
    setLoaded(true);
  }, [existing.data, loaded]);

  if (catalog.error || existing.error) return <ErrorBox error={(catalog.error ?? existing.error)!} />;
  if (!catalog.data || !loaded) return <Spinner />;
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((s) => ({ ...s, [k]: e.target.value }));
  const slot = (k: FileSlot) => ({ value: files[k], onChange: (v: UploadedFile[]) => setFiles((s) => ({ ...s, [k]: v })) });

  async function save(nextStatus: BeatStatus) {
    setBusy(true);
    try {
      const body = {
        title: form.title,
        genreId: form.genreId ? Number(form.genreId) : null,
        bpm: form.bpm ? Number(form.bpm) : null,
        musicalKey: form.musicalKey,
        tags: form.tags.split(',').map((t) => t.trim()).filter(Boolean),
        description: form.description,
        coverFileId: files.cover[0]?.id ?? null,
        previewFileId: files.preview[0]?.id ?? null,
        mp3FileId: files.mp3[0]?.id ?? null,
        wavFileId: files.wav[0]?.id ?? null,
        stemsFileId: files.stems[0]?.id ?? null,
        status: nextStatus,
        prices: Object.fromEntries(catalog.data!.licenseTypes.map((l) => [String(l.id), Number(prices[String(l.id)] || 0)])),
      };
      const res = isNew
        ? await api<{ id: string }>('/api/admin/beats', { body })
        : await api<{ id: string }>(`/api/admin/beats/${id}`, { method: 'PUT', body });
      haptic('success');
      toast(nextStatus === 'published' ? 'Бит в продаже' : 'Сохранено', 'success');
      setStatus(nextStatus);
      if (isNew) router.replace(`/admin/beats/${res.id}`);
    } catch (e) {
      haptic('error');
      toast((e as Error).message, 'danger');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="spread">
        <h2>{isNew ? 'Новый бит' : form.title || 'Бит'}</h2>
        {!isNew ? <span className="badge badge-neutral">{BEAT_STATUS_LABEL[status]}</span> : null}
      </div>

      <Section title="Информация">
        <Field label="Название *">
          <input value={form.title} onChange={set('title')} />
        </Field>
        <div className="grid2">
          <Field label="Жанр">
            <select value={form.genreId} onChange={set('genreId')}>
              <option value="">—</option>
              {catalog.data.genres
                .filter((g) => g.isActive || String(g.id) === form.genreId)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="BPM">
            <input inputMode="numeric" value={form.bpm} onChange={set('bpm')} />
          </Field>
        </div>
        <div className="grid2">
          <Field label="Тональность">
            <input value={form.musicalKey} onChange={set('musicalKey')} placeholder="F#m" />
          </Field>
          <Field label="Теги" hint="Через запятую">
            <input value={form.tags} onChange={set('tags')} placeholder="dark, 808" />
          </Field>
        </div>
        <Field label="Описание">
          <textarea rows={3} value={form.description} onChange={set('description')} />
        </Field>
      </Section>

      <Section title="Файлы">
        <Field label="Обложка" hint="Квадратная картинка">
          <FileUpload kind="beat_cover" accept="image/*" label="Загрузить обложку" {...slot('cover')} />
        </Field>
        <Field label="Превью с войстегом *" hint="Его слушают в каталоге — MP3">
          <FileUpload kind="beat_preview" accept="audio/*" label="Загрузить превью" {...slot('preview')} />
        </Field>
        <Field label="MP3 без тега" hint="Выдаётся после покупки">
          <FileUpload kind="beat_mp3" accept="audio/mpeg,.mp3" label="Загрузить MP3" {...slot('mp3')} />
        </Field>
        <Field label="WAV без тега">
          <FileUpload kind="beat_wav" accept=".wav,audio/wav" label="Загрузить WAV" {...slot('wav')} />
        </Field>
        <Field label="Трекауты" hint="Архив ZIP/RAR со всеми дорожками">
          <FileUpload kind="beat_stems" accept=".zip,.rar,.7z" label="Загрузить архив" {...slot('stems')} />
        </Field>
      </Section>

      <Section title={`Цены, ${catalog.data.currency}`}>
        <p className="muted small">Пустое поле — лицензия не продаётся.</p>
        <div className="price-grid">
          {catalog.data.licenseTypes.map((l) => (
            <PriceRow
              key={l.id}
              label={l.name}
              value={prices[String(l.id)] ?? ''}
              onChange={(v) => setPrices((s) => ({ ...s, [String(l.id)]: v }))}
            />
          ))}
        </div>
      </Section>

      <div className="grid2">
        <Button loading={busy} onClick={() => save(status === 'published' ? 'published' : status === 'sold' ? 'sold' : 'draft')}>
          Сохранить
        </Button>
        {status !== 'published' ? (
          <Button variant="primary" loading={busy} onClick={() => save('published')}>
            В продажу
          </Button>
        ) : (
          <Button variant="danger" loading={busy} onClick={() => save('archived')}>
            Снять с продажи
          </Button>
        )}
      </div>
    </div>
  );
}

function PriceRow({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <>
      <span>{label}</span>
      <input inputMode="numeric" value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))} placeholder="—" />
    </>
  );
}
