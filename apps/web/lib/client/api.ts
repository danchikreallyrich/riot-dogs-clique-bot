'use client';

const TOKEN_KEY = 'rdc_token';
let memoryToken: string | null = null;

export function setToken(token: string | null) {
  memoryToken = token;
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* sessionStorage может быть недоступен */
  }
}

export function getToken(): string | null {
  if (memoryToken) return memoryToken;
  try {
    memoryToken = sessionStorage.getItem(TOKEN_KEY);
  } catch {
    memoryToken = null;
  }
  return memoryToken;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Токен из ссылки оплаты (страница /pay во внешнем браузере). */
  payToken?: string;
}

export async function api<T = any>(path: string, opts: ApiOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  if (opts.payToken) headers['x-pay-token'] = opts.payToken;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';

  let res: Response;
  try {
    res = await fetch(path, {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new ApiError('Нет связи с сервером. Проверь интернет.', 0);
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(json.error ?? 'Ошибка сервера', res.status);
  return json as T;
}

export interface UploadedFile {
  id: string;
  name: string;
  size: number;
  kind: string;
  mimeType: string;
}

/** Загрузка файла с прогрессом (0…1). */
export function uploadFile(
  file: File,
  kind: string,
  opts: { onProgress?: (p: number) => void; payToken?: string; signal?: AbortSignal } = {},
): Promise<UploadedFile> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/uploads');
    const token = getToken();
    if (token) xhr.setRequestHeader('authorization', `Bearer ${token}`);
    if (opts.payToken) xhr.setRequestHeader('x-pay-token', opts.payToken);
    xhr.setRequestHeader('x-file-kind', kind);
    xhr.setRequestHeader('x-file-name', encodeURIComponent(file.name));
    xhr.setRequestHeader('content-type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) opts.onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      let json: any = {};
      try {
        json = JSON.parse(xhr.responseText);
      } catch {
        /* пусто */
      }
      if (xhr.status >= 200 && xhr.status < 300) resolve(json.file);
      else reject(new ApiError(json.error ?? 'Не удалось загрузить файл', xhr.status));
    };
    xhr.onerror = () => reject(new ApiError('Связь оборвалась при загрузке. Попробуй ещё раз.', 0));
    xhr.onabort = () => reject(new ApiError('Загрузка отменена', 0));
    opts.signal?.addEventListener('abort', () => xhr.abort());
    xhr.send(file);
  });
}
