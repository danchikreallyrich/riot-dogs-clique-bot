import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { env } from './env';
import { AppError } from './errors';

/**
 * Хранилище файлов. Сейчас — папка на диске сервера (UPLOAD_DIR).
 * Позже можно заменить на S3 / Cloudflare R2, не меняя остальной код.
 */

const KEY_RE = /^\d{4}\/\d{2}\/[0-9a-f-]{36}$/;

function resolveKey(key: string): string {
  if (!KEY_RE.test(key)) throw new AppError('Некорректный ключ файла', 400);
  return path.join(env.uploadDir, key);
}

export async function saveStream(
  body: WebReadableStream<Uint8Array> | ReadableStream<Uint8Array> | NodeJS.ReadableStream,
  maxBytes = env.maxUploadBytes,
): Promise<{ storageKey: string; size: number }> {
  const now = new Date();
  const key = `${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}`;
  const target = resolveKey(key);
  await fsp.mkdir(path.dirname(target), { recursive: true });

  let size = 0;
  const limiter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      size += chunk.length;
      if (size > maxBytes) {
        cb(new AppError(`Файл больше ${Math.round(maxBytes / 1024 / 1024)} МБ`, 413));
        return;
      }
      cb(null, chunk);
    },
  });

  const source =
    'getReader' in (body as object)
      ? Readable.fromWeb(body as WebReadableStream<Uint8Array>)
      : (body as NodeJS.ReadableStream);

  try {
    await pipeline(source, limiter, fs.createWriteStream(target));
  } catch (err) {
    await fsp.rm(target, { force: true });
    throw err;
  }
  if (size === 0) {
    await fsp.rm(target, { force: true });
    throw new AppError('Пустой файл');
  }
  return { storageKey: key, size };
}

export function openReadStream(key: string, range?: { start: number; end: number }): fs.ReadStream {
  return fs.createReadStream(resolveKey(key), range);
}

export async function statFile(key: string): Promise<{ size: number } | null> {
  try {
    const st = await fsp.stat(resolveKey(key));
    return { size: st.size };
  } catch {
    return null;
  }
}

export async function readFileBuffer(key: string): Promise<Buffer> {
  return fsp.readFile(resolveKey(key));
}

export async function removeStored(key: string): Promise<void> {
  await fsp.rm(resolveKey(key), { force: true });
}
