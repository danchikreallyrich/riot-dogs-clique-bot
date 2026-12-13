import { AppError, uploadFile } from '@rdc/core';
import { fileKind, type FileKind } from '@rdc/db/schema';
import { route } from '@/lib/server/http';

/**
 * Загрузка файла потоком (подходит для больших проектов).
 * Заголовки: x-file-kind — тип файла, x-file-name — имя (encodeURIComponent).
 */
export const POST = route(
  async ({ req, user, payOrderId }) => {
    const kind = req.headers.get('x-file-kind') as FileKind | null;
    if (!kind || !fileKind.enumValues.includes(kind)) throw new AppError('Неизвестный тип файла');
    if (payOrderId && kind !== 'receipt') throw new AppError('По ссылке оплаты можно загрузить только чек', 403);
    if (!req.body) throw new AppError('Пустой файл');
    let name = 'file';
    try {
      name = decodeURIComponent(req.headers.get('x-file-name') ?? 'file');
    } catch {
      /* оставим file */
    }
    const file = await uploadFile(user!, {
      kind,
      originalName: name,
      mimeType: req.headers.get('content-type') ?? 'application/octet-stream',
      body: req.body,
    });
    return { file: { id: file.id, name: file.originalName, size: file.size, kind: file.kind, mimeType: file.mimeType } };
  },
  { allowPayToken: true },
);
