import { Readable } from 'node:stream';
import { AppError, canAccessFile, getUserById, openReadStream, PUBLIC_KINDS, requireFile, statFile, verifyToken } from '@rdc/core';
import { route } from '@/lib/server/http';

/**
 * Отдаёт файл. Публичные (превью, обложки) — всем; остальные — по подписанной ссылке ?t=…
 * или с токеном входа. Поддерживает перемотку аудио (Range).
 */
export const GET = route<{ id: string }>(
  async ({ req, params, user }) => {
    if (!/^[0-9a-f-]{36}$/.test(params.id)) throw new AppError('Файл не найден', 404);
    const file = await requireFile(params.id);
    const url = new URL(req.url);
    const isPublic = PUBLIC_KINDS.includes(file.kind);

    if (!isPublic) {
      let viewer = user;
      const signed = verifyToken(url.searchParams.get('t'), 'file');
      if (signed && signed.ref === file.id) viewer = (await getUserById(signed.sub)) ?? viewer;
      if (!(await canAccessFile(viewer, file))) throw new AppError('Нет доступа к файлу', 403);
    }

    const st = await statFile(file.storageKey);
    if (!st) throw new AppError('Файл не найден на сервере', 404);

    const headers = new Headers({
      'content-type': file.mimeType,
      'accept-ranges': 'bytes',
      'cache-control': isPublic ? 'public, max-age=86400' : 'private, no-store',
    });
    const encoded = encodeURIComponent(file.originalName);
    headers.set('content-disposition', `${url.searchParams.get('dl') ? 'attachment' : 'inline'}; filename*=UTF-8''${encoded}`);

    const range = req.headers.get('range');
    const m = range?.match(/^bytes=(\d*)-(\d*)$/);
    if (m && (m[1] || m[2])) {
      let start = m[1] ? Number(m[1]) : st.size - Number(m[2]);
      let end = m[1] && m[2] ? Number(m[2]) : st.size - 1;
      start = Math.max(0, start);
      end = Math.min(end, st.size - 1);
      if (start > end) {
        return new Response(null, { status: 416, headers: { 'content-range': `bytes */${st.size}` } });
      }
      headers.set('content-range', `bytes ${start}-${end}/${st.size}`);
      headers.set('content-length', String(end - start + 1));
      const stream = Readable.toWeb(openReadStream(file.storageKey, { start, end })) as ReadableStream;
      return new Response(stream, { status: 206, headers });
    }

    headers.set('content-length', String(st.size));
    return new Response(Readable.toWeb(openReadStream(file.storageKey)) as ReadableStream, { status: 200, headers });
  },
  { auth: 'optional' },
);
