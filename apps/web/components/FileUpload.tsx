'use client';

import { useRef, useState } from 'react';
import { formatBytes } from '@rdc/core/labels';
import { uploadFile, type UploadedFile } from '@/lib/client/api';
import { haptic } from '@/lib/client/telegram';

/**
 * Поле загрузки: файл сразу уходит на сервер, видно прогресс.
 * value — уже загруженные файлы; onChange получает новый список.
 */
export function FileUpload({
  kind,
  value,
  onChange,
  multiple,
  accept,
  label = 'Выбрать файл',
  hint,
  payToken,
  maxSizeMb,
  validate,
}: {
  kind: string;
  value: UploadedFile[];
  onChange: (files: UploadedFile[]) => void;
  multiple?: boolean;
  accept?: string;
  label?: string;
  hint?: string;
  payToken?: string;
  maxSizeMb?: number;
  /** Доп. проверка файла до загрузки (например, размер обложки). Вернуть текст ошибки или null. */
  validate?: (file: File) => Promise<string | null>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<{ name: string; progress: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handle(list: FileList | null) {
    if (!list?.length) return;
    setError(null);
    let current = multiple ? [...value] : [];
    for (const file of Array.from(list)) {
      if (maxSizeMb && file.size > maxSizeMb * 1024 * 1024) {
        setError(`«${file.name}» больше ${maxSizeMb} МБ`);
        continue;
      }
      if (validate) {
        const problem = await validate(file);
        if (problem) {
          setError(problem);
          continue;
        }
      }
      setBusy({ name: file.name, progress: 0 });
      try {
        const uploaded = await uploadFile(file, kind, {
          payToken,
          onProgress: (p) => setBusy({ name: file.name, progress: p }),
        });
        current = multiple ? [...current, uploaded] : [uploaded];
        onChange(current);
        haptic('success');
      } catch (e) {
        setError((e as Error).message);
        haptic('error');
      }
    }
    setBusy(null);
    if (inputRef.current) inputRef.current.value = '';
  }

  return (
    <div className="upload">
      {value.map((f) => (
        <div key={f.id} className="upload-file">
          <FileIcon />
          <span className="upload-name">{f.name}</span>
          <span className="muted small">{formatBytes(f.size)}</span>
          <button
            type="button"
            className="icon-btn"
            aria-label={`Убрать ${f.name}`}
            onClick={() => onChange(value.filter((x) => x.id !== f.id))}
          >
            ×
          </button>
        </div>
      ))}
      {busy ? (
        <div className="upload-file">
          <span className="spinner spinner-sm" aria-hidden />
          <span className="upload-name">{busy.name}</span>
          <span className="muted small">{Math.round(busy.progress * 100)}%</span>
          <div className="upload-bar">
            <div style={{ width: `${busy.progress * 100}%` }} />
          </div>
        </div>
      ) : null}
      {(multiple || !value.length) && !busy ? (
        <button type="button" className="upload-drop" onClick={() => inputRef.current?.click()}>
          <UploadIcon />
          <span>{value.length && multiple ? 'Добавить ещё' : label}</span>
          {hint ? <span className="muted small">{hint}</span> : null}
        </button>
      ) : null}
      {!multiple && value.length && !busy ? (
        <button type="button" className="link small" onClick={() => inputRef.current?.click()}>
          Заменить файл
        </button>
      ) : null}
      {error ? <span className="field-error">{error}</span> : null}
      <input
        ref={inputRef}
        type="file"
        hidden
        multiple={multiple}
        accept={accept}
        onChange={(e) => void handle(e.target.files)}
      />
    </div>
  );
}

function UploadIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
      <path
        d="M12 16V4m0 0l-5 5m5-5l5 5M4 20h16"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function FileIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
      <path d="M6 3h8l4 4v14H6z M14 3v4h4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

/** Проверка обложки: квадрат, минимум 3000×3000 (требование большинства площадок). */
export function checkCover(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    if (!/^image\/(jpeg|png)$/.test(file.type)) {
      resolve('Обложка должна быть JPG или PNG');
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      if (img.width !== img.height) resolve(`Обложка должна быть квадратной (сейчас ${img.width}×${img.height})`);
      else if (img.width < 3000) resolve(`Нужно минимум 3000×3000 пикселей (сейчас ${img.width}×${img.height})`);
      else resolve(null);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve('Не получилось открыть картинку');
    };
    img.src = url;
  });
}
