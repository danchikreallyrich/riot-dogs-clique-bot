import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import {
  getDb,
  beats,
  beatLicenses,
  engineers,
  engineerServices,
  genres,
  licenseTypes,
  services,
  users,
  type BeatStatus,
  type User,
} from '@rdc/db';
import { AppError, forbidden, isUuid, notFound } from './errors';
import { canManage } from './labels';
import { publicFileUrl } from './files';

/* ───────────── Публичный каталог ───────────── */

export async function listGenres(onlyActive = true) {
  return getDb()
    .select()
    .from(genres)
    .where(onlyActive ? eq(genres.isActive, true) : undefined)
    .orderBy(asc(genres.sort), asc(genres.name));
}

const minPrice = sql<number | null>`(
  select min(${beatLicenses.price}) from ${beatLicenses}
  where ${beatLicenses.beatId} = ${beats.id} and ${beatLicenses.isActive} = true
)`.mapWith((v) => (v === null ? null : Number(v)));

export async function listPublishedBeats(params: { genre?: string; q?: string; limit?: number; offset?: number } = {}) {
  const conds = [eq(beats.status, 'published')];
  if (params.genre) conds.push(eq(genres.slug, params.genre));
  if (params.q?.trim()) {
    const q = `%${params.q.trim()}%`;
    conds.push(or(ilike(beats.title, q), sql`array_to_string(${beats.tags}, ' ') ilike ${q}`)!);
  }
  const rows = await getDb()
    .select({
      id: beats.id,
      title: beats.title,
      bpm: beats.bpm,
      musicalKey: beats.musicalKey,
      tags: beats.tags,
      coverFileId: beats.coverFileId,
      previewFileId: beats.previewFileId,
      genreName: genres.name,
      genreSlug: genres.slug,
      minPrice,
      publishedAt: beats.publishedAt,
    })
    .from(beats)
    .leftJoin(genres, eq(genres.id, beats.genreId))
    .where(and(...conds))
    .orderBy(desc(beats.publishedAt), desc(beats.createdAt))
    .limit(Math.min(params.limit ?? 50, 100))
    .offset(params.offset ?? 0);
  return rows.map((r) => ({
    ...r,
    coverUrl: publicFileUrl(r.coverFileId),
    previewUrl: publicFileUrl(r.previewFileId),
  }));
}

export async function getBeatLicenses(beatId: string, onlyActive = true) {
  return getDb()
    .select({
      licenseTypeId: licenseTypes.id,
      code: licenseTypes.code,
      name: licenseTypes.name,
      description: licenseTypes.description,
      delivers: licenseTypes.delivers,
      isExclusive: licenseTypes.isExclusive,
      price: beatLicenses.price,
      isActive: beatLicenses.isActive,
    })
    .from(beatLicenses)
    .innerJoin(licenseTypes, eq(licenseTypes.id, beatLicenses.licenseTypeId))
    .where(and(eq(beatLicenses.beatId, beatId), onlyActive ? eq(beatLicenses.isActive, true) : undefined))
    .orderBy(asc(licenseTypes.sort));
}

export async function getPublicBeat(id: string) {
  if (!isUuid(id)) throw notFound('Бит не найден');
  const [row] = await getDb()
    .select({ beat: beats, genreName: genres.name, genreSlug: genres.slug })
    .from(beats)
    .leftJoin(genres, eq(genres.id, beats.genreId))
    .where(eq(beats.id, id))
    .limit(1);
  if (!row || row.beat.status !== 'published') throw notFound('Бит не найден или уже продан');
  const b = row.beat;
  return {
    id: b.id,
    title: b.title,
    bpm: b.bpm,
    musicalKey: b.musicalKey,
    tags: b.tags,
    description: b.description,
    genreName: row.genreName,
    genreSlug: row.genreSlug,
    coverUrl: publicFileUrl(b.coverFileId),
    previewUrl: publicFileUrl(b.previewFileId),
    licenses: await getBeatLicenses(b.id),
  };
}

export async function countPlay(beatId: string) {
  await getDb()
    .update(beats)
    .set({ plays: sql`${beats.plays} + 1` })
    .where(eq(beats.id, beatId));
}

export async function listLicenseTypes() {
  return getDb().select().from(licenseTypes).orderBy(asc(licenseTypes.sort));
}

/* ───────────── Услуги и звукорежиссёры ───────────── */

export async function listServices(opts: { kind?: 'mixing' | 'distribution'; onlyActive?: boolean } = {}) {
  const conds = [];
  if (opts.kind) conds.push(eq(services.kind, opts.kind));
  if (opts.onlyActive ?? true) conds.push(eq(services.isActive, true));
  return getDb()
    .select()
    .from(services)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(asc(services.sort));
}

export async function getServiceByCode(code: string) {
  const [row] = await getDb().select().from(services).where(eq(services.code, code)).limit(1);
  return row ?? null;
}

/** Звукорежиссёры с их ценами на каждую услугу. */
export async function listEngineers(opts: { onlyActive?: boolean } = {}) {
  const db = getDb();
  const list = await db
    .select({ engineer: engineers, username: users.username, telegramId: users.telegramId })
    .from(engineers)
    .leftJoin(users, eq(users.id, engineers.userId))
    .where(opts.onlyActive ?? true ? eq(engineers.isActive, true) : undefined)
    .orderBy(asc(engineers.sort), asc(engineers.name));
  const prices = list.length
    ? await db
        .select()
        .from(engineerServices)
        .where(inArray(engineerServices.engineerId, list.map((l) => l.engineer.id)))
    : [];
  return list.map(({ engineer, username, telegramId }) => ({
    ...engineer,
    username: username ?? engineer.telegramUsername,
    telegramId,
    avatarUrl: publicFileUrl(engineer.avatarFileId),
    prices: Object.fromEntries(prices.filter((p) => p.engineerId === engineer.id).map((p) => [p.serviceId, p.price])),
  }));
}

/* ───────────── Админка: биты ───────────── */

export async function adminListBeats(status?: BeatStatus) {
  return getDb()
    .select({
      id: beats.id,
      title: beats.title,
      status: beats.status,
      bpm: beats.bpm,
      musicalKey: beats.musicalKey,
      plays: beats.plays,
      genreName: genres.name,
      coverFileId: beats.coverFileId,
      previewFileId: beats.previewFileId,
      minPrice,
      createdAt: beats.createdAt,
    })
    .from(beats)
    .leftJoin(genres, eq(genres.id, beats.genreId))
    .where(status ? eq(beats.status, status) : undefined)
    .orderBy(desc(beats.createdAt));
}

export async function adminGetBeat(id: string) {
  if (!isUuid(id)) throw notFound('Бит не найден');
  const [beat] = await getDb().select().from(beats).where(eq(beats.id, id)).limit(1);
  if (!beat) throw notFound('Бит не найден');
  return { ...beat, licenses: await getBeatLicenses(id, false) };
}

export interface BeatInput {
  title: string;
  genreId?: number | null;
  bpm?: number | null;
  musicalKey?: string | null;
  tags?: string[];
  description?: string | null;
  coverFileId?: string | null;
  previewFileId?: string | null;
  mp3FileId?: string | null;
  wavFileId?: string | null;
  stemsFileId?: string | null;
  status?: BeatStatus;
  /** licenseTypeId → цена (null/0 — лицензия не продаётся) */
  prices?: Record<string, number | null>;
}

export async function adminSaveBeat(actor: User, id: string | null, input: BeatInput) {
  if (!canManage(actor.role)) throw forbidden();
  const title = input.title?.trim();
  if (!title) throw new AppError('Укажи название бита');
  const bpm = input.bpm ? Math.round(Number(input.bpm)) : null;
  if (bpm !== null && (bpm < 40 || bpm > 300)) throw new AppError('BPM должен быть от 40 до 300');

  const values = {
    title: title.slice(0, 120),
    genreId: input.genreId || null,
    bpm,
    musicalKey: input.musicalKey?.trim().slice(0, 20) || null,
    tags: (input.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 15),
    description: input.description?.trim().slice(0, 2000) || null,
    coverFileId: input.coverFileId || null,
    previewFileId: input.previewFileId || null,
    mp3FileId: input.mp3FileId || null,
    wavFileId: input.wavFileId || null,
    stemsFileId: input.stemsFileId || null,
  };

  const prices = Object.entries(input.prices ?? {})
    .map(([k, v]) => ({ licenseTypeId: Number(k), price: v ? Math.round(Number(v)) : 0 }))
    .filter((p) => Number.isFinite(p.licenseTypeId));
  if (prices.some((p) => p.price < 0)) throw new AppError('Цена не может быть отрицательной');

  const status = input.status;
  if (status === 'published') {
    if (!values.previewFileId) throw new AppError('Чтобы выставить бит в продажу, загрузи превью');
    if (!prices.some((p) => p.price > 0)) throw new AppError('Укажи цену хотя бы для одной лицензии');
  }

  return getDb().transaction(async (tx) => {
    let beatId = id;
    if (beatId) {
      const [existing] = await tx.select().from(beats).where(eq(beats.id, beatId)).limit(1);
      if (!existing) throw notFound('Бит не найден');
      await tx
        .update(beats)
        .set({
          ...values,
          ...(status ? { status } : {}),
          ...(status === 'published' && !existing.publishedAt ? { publishedAt: new Date() } : {}),
          updatedAt: new Date(),
        })
        .where(eq(beats.id, beatId));
    } else {
      const [created] = await tx
        .insert(beats)
        .values({
          ...values,
          status: status ?? 'draft',
          publishedAt: status === 'published' ? new Date() : null,
          createdById: actor.id,
        })
        .returning({ id: beats.id });
      beatId = created.id;
    }

    for (const p of prices) {
      if (p.price > 0) {
        await tx
          .insert(beatLicenses)
          .values({ beatId: beatId!, licenseTypeId: p.licenseTypeId, price: p.price, isActive: true })
          .onConflictDoUpdate({
            target: [beatLicenses.beatId, beatLicenses.licenseTypeId],
            set: { price: p.price, isActive: true },
          });
      } else {
        await tx
          .update(beatLicenses)
          .set({ isActive: false })
          .where(and(eq(beatLicenses.beatId, beatId!), eq(beatLicenses.licenseTypeId, p.licenseTypeId)));
      }
    }
    return beatId!;
  });
}

/* ───────────── Админка: услуги, звукорежиссёры, жанры ───────────── */

export async function adminSaveService(
  actor: User,
  id: number,
  input: { name?: string; description?: string | null; basePrice?: number; revisionsIncluded?: number; isActive?: boolean },
) {
  if (!canManage(actor.role)) throw forbidden();
  const patch: Partial<typeof services.$inferInsert> = {};
  if (input.name !== undefined) {
    if (!input.name.trim()) throw new AppError('Название не может быть пустым');
    patch.name = input.name.trim().slice(0, 80);
  }
  if (input.description !== undefined) patch.description = input.description?.trim().slice(0, 1000) || null;
  if (input.basePrice !== undefined) patch.basePrice = Math.max(0, Math.round(Number(input.basePrice) || 0));
  if (input.revisionsIncluded !== undefined)
    patch.revisionsIncluded = Math.min(20, Math.max(0, Math.round(Number(input.revisionsIncluded) || 0)));
  if (input.isActive !== undefined) patch.isActive = !!input.isActive;
  const [row] = await getDb().update(services).set(patch).where(eq(services.id, id)).returning();
  if (!row) throw notFound('Услуга не найдена');
  return row;
}

export async function adminSaveEngineer(
  actor: User,
  id: number | null,
  input: {
    name: string;
    bio?: string | null;
    avatarFileId?: string | null;
    isActive?: boolean;
    /** Telegram ID или @username человека, который уже запускал бота */
    telegram?: string | null;
    /** serviceId → цена. null/пусто — не делает эту услугу, 0 — делает, цену называет команда */
    prices?: Record<string, number | string | null>;
  },
) {
  if (!canManage(actor.role)) throw forbidden();
  const name = input.name?.trim();
  if (!name) throw new AppError('Укажи имя звукорежиссёра');
  const db = getDb();

  let userId: string | null = null;
  let telegramUsername: string | null = null;
  const tg = input.telegram?.trim();
  if (tg) {
    const byId = /^\d+$/.test(tg);
    const uname = tg.replace(/^@/, '').replace(/^https?:\/\/t\.me\//i, '');
    if (!byId && !/^[a-zA-Z0-9_]{4,32}$/.test(uname)) throw new AppError('Укажи Telegram как @username или числовой ID');
    const [u] = await db
      .select()
      .from(users)
      .where(byId ? eq(users.telegramId, Number(tg)) : ilike(users.username, uname))
      .limit(1);
    if (u) {
      userId = u.id;
      telegramUsername = u.username;
      if (u.role === 'artist') await db.update(users).set({ role: 'engineer' }).where(eq(users.id, u.id));
    } else if (byId) {
      throw new AppError('Человек с таким ID ещё не запускал бота. Укажи @username — привяжется, когда он нажмёт «Старт».');
    } else {
      // Ещё не заходил в бота — привяжем автоматически, когда нажмёт «Старт»
      telegramUsername = uname;
    }
  }

  return db.transaction(async (tx) => {
    const values = {
      name: name.slice(0, 80),
      bio: input.bio?.trim().slice(0, 1000) || null,
      avatarFileId: input.avatarFileId || null,
      isActive: input.isActive ?? true,
      userId,
      telegramUsername,
    };
    let engineerId = id;
    if (engineerId) {
      const [row] = await tx.update(engineers).set(values).where(eq(engineers.id, engineerId)).returning();
      if (!row) throw notFound('Звукорежиссёр не найден');
    } else {
      const [row] = await tx.insert(engineers).values(values).returning();
      engineerId = row.id;
    }
    for (const [serviceId, price] of Object.entries(input.prices ?? {})) {
      const empty = price === null || price === undefined || price === '';
      const p = empty ? -1 : Math.round(Number(price));
      if (Number.isFinite(p) && p >= 0) {
        await tx
          .insert(engineerServices)
          .values({ engineerId: engineerId!, serviceId: Number(serviceId), price: p })
          .onConflictDoUpdate({ target: [engineerServices.engineerId, engineerServices.serviceId], set: { price: p } });
      } else {
        await tx
          .delete(engineerServices)
          .where(and(eq(engineerServices.engineerId, engineerId!), eq(engineerServices.serviceId, Number(serviceId))));
      }
    }
    return engineerId!;
  });
}

export async function adminSaveGenre(actor: User, id: number | null, input: { name: string; isActive?: boolean }) {
  if (!canManage(actor.role)) throw forbidden();
  const name = input.name?.trim();
  if (!name) throw new AppError('Укажи название жанра');
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9а-яё]+/gi, '-')
      .replace(/^-|-$/g, '') || `genre-${Date.now()}`;
  const db = getDb();
  if (id) {
    const [row] = await db
      .update(genres)
      .set({ name, isActive: input.isActive ?? true })
      .where(eq(genres.id, id))
      .returning();
    return row;
  }
  const [row] = await db.insert(genres).values({ name, slug, sort: 100 }).onConflictDoNothing().returning();
  if (!row) throw new AppError('Такой жанр уже есть');
  return row;
}
