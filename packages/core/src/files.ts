import { and, eq, inArray, isNull } from 'drizzle-orm';
import {
  getDb,
  files,
  orders,
  engineers,
  beats,
  licenseTypes,
  type FileKind,
  type FileRow,
  type User,
} from '@rdc/db';
import { AppError, forbidden, isUuid, notFound } from './errors';
import { canManage } from './labels';
import { saveStream } from './storage';
import { signToken, FILE_TTL } from './session';

/** Что может загружать артист, а что — только команда. */
export const ARTIST_UPLOAD_KINDS: FileKind[] = ['project', 'track', 'cover', 'receipt'];
export const STAFF_UPLOAD_KINDS: FileKind[] = [
  'beat_preview',
  'beat_cover',
  'beat_mp3',
  'beat_wav',
  'beat_stems',
  'avatar',
  'result',
  'other',
];
/** Эти файлы видны всем (превью битов, обложки, аватарки). */
export const PUBLIC_KINDS: FileKind[] = ['beat_preview', 'beat_cover', 'avatar'];

export async function uploadFile(
  user: User,
  input: {
    kind: FileKind;
    originalName: string;
    mimeType: string;
    body: Parameters<typeof saveStream>[0];
  },
): Promise<FileRow> {
  const allowed = user.role === 'artist' ? ARTIST_UPLOAD_KINDS : [...ARTIST_UPLOAD_KINDS, ...STAFF_UPLOAD_KINDS];
  if (!allowed.includes(input.kind)) throw forbidden('Нельзя загрузить такой файл');
  if (input.kind === 'receipt' || input.kind === 'cover' || input.kind === 'beat_cover' || input.kind === 'avatar') {
    // Чеки и обложки — картинки или PDF, ограничим размер
    const { storageKey, size } = await saveStream(input.body, 25 * 1024 * 1024);
    return insert(user, input, storageKey, size);
  }
  const { storageKey, size } = await saveStream(input.body);
  return insert(user, input, storageKey, size);
}

async function insert(
  user: User,
  input: { kind: FileKind; originalName: string; mimeType: string },
  storageKey: string,
  size: number,
): Promise<FileRow> {
  const [row] = await getDb()
    .insert(files)
    .values({
      ownerId: user.id,
      kind: input.kind,
      originalName: input.originalName.slice(0, 200) || 'file',
      mimeType: input.mimeType || 'application/octet-stream',
      size,
      storageKey,
    })
    .returning();
  return row;
}

export async function getFile(id: string): Promise<FileRow | null> {
  if (!isUuid(id)) return null;
  const [row] = await getDb().select().from(files).where(eq(files.id, id)).limit(1);
  return row ?? null;
}

/**
 * Привязывает загруженные файлы к заказу. Проверяет, что это файлы этого человека,
 * нужного типа и ещё ни к чему не привязаны.
 */
export async function attachFilesToOrder(
  exec: Pick<ReturnType<typeof getDb>, 'select' | 'update'>,
  ownerId: string,
  orderId: string,
  fileIds: string[],
  kinds: FileKind[],
): Promise<FileRow[]> {
  if (!fileIds.length) return [];
  if (!fileIds.every(isUuid)) throw new AppError('Файл не найден');
  const rows = await exec
    .select()
    .from(files)
    .where(and(inArray(files.id, fileIds), eq(files.ownerId, ownerId), isNull(files.orderId)));
  if (rows.length !== new Set(fileIds).size || rows.some((f) => !kinds.includes(f.kind))) {
    throw new AppError('Файл не найден или уже прикреплён к другому заказу');
  }
  await exec.update(files).set({ orderId }).where(inArray(files.id, fileIds));
  return rows;
}

/** Может ли человек скачать файл. */
export async function canAccessFile(user: User | null, file: FileRow): Promise<boolean> {
  if (PUBLIC_KINDS.includes(file.kind)) return true;
  if (!user) return false;
  if (canManage(user.role)) return true;
  if (file.ownerId === user.id) return true;

  const db = getDb();
  if (file.orderId) {
    const [order] = await db.select().from(orders).where(eq(orders.id, file.orderId)).limit(1);
    if (!order) return false;
    if (order.userId === user.id) return true;
    if (user.role === 'engineer' && order.engineerId) {
      const [eng] = await db.select().from(engineers).where(eq(engineers.id, order.engineerId)).limit(1);
      if (eng?.userId === user.id) return true;
    }
    return false;
  }

  // Файлы бита (mp3/wav/stems) — доступны тем, кто купил подходящую лицензию
  if (file.kind === 'beat_mp3' || file.kind === 'beat_wav' || file.kind === 'beat_stems') {
    const column =
      file.kind === 'beat_mp3' ? beats.mp3FileId : file.kind === 'beat_wav' ? beats.wavFileId : beats.stemsFileId;
    const need = file.kind === 'beat_mp3' ? 'mp3' : file.kind === 'beat_wav' ? 'wav' : 'stems';
    const bought = await db
      .select({ delivers: licenseTypes.delivers })
      .from(orders)
      .innerJoin(beats, eq(beats.id, orders.beatId))
      .innerJoin(licenseTypes, eq(licenseTypes.id, orders.licenseTypeId))
      .where(and(eq(orders.userId, user.id), eq(column, file.id), inArray(orders.status, ['paid', 'done'])));
    return bought.some((b) => b.delivers.includes(need));
  }
  return false;
}

/** Ссылка на скачивание, которая работает без входа (на 6 часов). */
export function signedFileUrl(fileId: string, userId: string, download = true): string {
  const t = signToken({ sub: userId, scope: 'file', ref: fileId }, FILE_TTL);
  return `/api/files/${fileId}?t=${encodeURIComponent(t)}${download ? '&dl=1' : ''}`;
}

export function publicFileUrl(fileId: string | null | undefined): string | null {
  return fileId ? `/api/files/${fileId}` : null;
}

export async function requireFile(id: string): Promise<FileRow> {
  const f = await getFile(id);
  if (!f) throw notFound('Файл не найден');
  return f;
}
