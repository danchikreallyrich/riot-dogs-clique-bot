import { and, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { engineers, getDb, settings, users, type User, type UserRole } from '@rdc/db';
import { env } from './env';
import { AppError, forbidden, isUuid, notFound } from './errors';
import type { TelegramUserData } from './telegram';

/** Создаёт или обновляет пользователя по данным Telegram. Один человек = одна запись. */
export async function upsertTelegramUser(
  tg: TelegramUserData,
  opts: { botStarted?: boolean } = {},
): Promise<User> {
  const db = getDb();
  const isOwner = env.ownerTelegramIds.includes(tg.id);
  const now = new Date();

  const [row] = await db
    .insert(users)
    .values({
      telegramId: tg.id,
      username: tg.username ?? null,
      firstName: tg.first_name ?? null,
      lastName: tg.last_name ?? null,
      photoUrl: tg.photo_url ?? null,
      role: isOwner ? 'owner' : 'artist',
      botStarted: opts.botStarted ?? false,
      lastSeenAt: now,
    })
    .onConflictDoUpdate({
      target: users.telegramId,
      set: {
        username: tg.username ?? null,
        firstName: tg.first_name ?? null,
        lastName: tg.last_name ?? null,
        ...(tg.photo_url ? { photoUrl: tg.photo_url } : {}),
        ...(opts.botStarted ? { botStarted: true } : {}),
        ...(isOwner ? { role: 'owner' as const } : {}),
        lastSeenAt: now,
        updatedAt: now,
      },
    })
    .returning();
  return linkStaffAccount(await claimPendingOwner(row));
}

const PENDING_OWNERS_KEY = 'pendingOwnerUsernames';
const CLAIMED_OWNERS_KEY = 'claimedOwnerUsernames';

/**
 * Владельцы, назначенные заранее по @username (например, @coldi_producer).
 * Срабатывает один раз: при первом входе человек становится владельцем, а username убирается из списка,
 * чтобы чужой аккаунт, занявший этот username позже, владельцем не стал.
 */
async function claimPendingOwner(user: User): Promise<User> {
  if (!user.username || user.role === 'owner' || user.telegramId <= 0) return user;
  const db = getDb();
  try {
    const [row] = await db.select().from(settings).where(eq(settings.key, PENDING_OWNERS_KEY)).limit(1);
    const list = Array.isArray(row?.value) ? (row.value as unknown[]).map((v) => String(v).toLowerCase()) : [];
    const uname = user.username.toLowerCase();
    if (!list.includes(uname)) return user;
    return await db.transaction(async (tx) => {
      await tx
        .update(settings)
        .set({ value: list.filter((u) => u !== uname), updatedAt: new Date() })
        .where(eq(settings.key, PENDING_OWNERS_KEY));
      // Запоминаем, что этот username уже использован, чтобы его не назначили повторно
      const [claimedRow] = await tx.select().from(settings).where(eq(settings.key, CLAIMED_OWNERS_KEY)).limit(1);
      const claimed = Array.isArray(claimedRow?.value) ? (claimedRow.value as unknown[]).map(String) : [];
      await tx
        .insert(settings)
        .values({ key: CLAIMED_OWNERS_KEY, value: [...new Set([...claimed, uname])] })
        .onConflictDoUpdate({ target: settings.key, set: { value: [...new Set([...claimed, uname])], updatedAt: new Date() } });
      const [updated] = await tx
        .update(users)
        .set({ role: 'owner', updatedAt: new Date() })
        .where(eq(users.id, user.id))
        .returning();
      console.log(`[users] @${user.username} стал владельцем`);
      return updated;
    });
  } catch (err) {
    console.warn('[users] не удалось назначить владельца:', (err as Error).message);
    return user;
  }
}

/**
 * Звукорежиссёра/исполнителя можно добавить по @username заранее.
 * Когда этот человек впервые заходит в бота, его аккаунт привязывается и он получает роль «Звукорежиссёр».
 */
async function linkStaffAccount(user: User): Promise<User> {
  if (!user.username) return user;
  const db = getDb();
  try {
    const linked = await db
      .update(engineers)
      .set({ userId: user.id })
      .where(and(sql`lower(${engineers.telegramUsername}) = ${user.username.toLowerCase()}`, isNull(engineers.userId)))
      .returning({ id: engineers.id });
    if (linked.length && user.role === 'artist') {
      const [row] = await db
        .update(users)
        .set({ role: 'engineer', updatedAt: new Date() })
        .where(eq(users.id, user.id))
        .returning();
      return row;
    }
  } catch (err) {
    console.warn('[users] не удалось привязать исполнителя:', (err as Error).message);
  }
  return user;
}

export async function getUserById(id: string): Promise<User | null> {
  if (!isUuid(id)) return null;
  const [row] = await getDb().select().from(users).where(eq(users.id, id)).limit(1);
  return row ?? null;
}

export async function getUserByTelegramId(telegramId: number): Promise<User | null> {
  const [row] = await getDb().select().from(users).where(eq(users.telegramId, telegramId)).limit(1);
  return row ?? null;
}

export function displayName(u: Pick<User, 'artistName' | 'firstName' | 'lastName' | 'username'> | null | undefined): string {
  if (!u) return 'Без имени';
  if (u.artistName) return u.artistName;
  const full = [u.firstName, u.lastName].filter(Boolean).join(' ');
  return full || (u.username ? `@${u.username}` : 'Без имени');
}

/** Менеджеры и владельцы, которым приходят уведомления о заказах и оплатах. */
export async function getManagers(): Promise<User[]> {
  return getDb()
    .select()
    .from(users)
    .where(and(inArray(users.role, ['manager', 'owner']), eq(users.isBlocked, false)));
}

export async function updateProfile(userId: string, input: { artistName?: string | null }): Promise<User> {
  const artistName = input.artistName?.trim() || null;
  if (artistName && artistName.length > 80) throw new AppError('Слишком длинный ник');
  const [row] = await getDb()
    .update(users)
    .set({ artistName, updatedAt: new Date() })
    .where(eq(users.id, userId))
    .returning();
  return row;
}

export async function listUsers(params: { q?: string; role?: UserRole; limit?: number } = {}) {
  const db = getDb();
  const conds = [];
  if (params.role) conds.push(eq(users.role, params.role));
  if (params.q) {
    const q = `%${params.q.replace(/^@/, '')}%`;
    conds.push(
      or(
        ilike(users.username, q),
        ilike(users.firstName, q),
        ilike(users.lastName, q),
        ilike(users.artistName, q),
        sql`${users.telegramId}::text ilike ${q}`,
      ),
    );
  }
  return db
    .select()
    .from(users)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(users.createdAt))
    .limit(params.limit ?? 100);
}

/** Смена роли. Только владелец может назначать менеджеров и других владельцев. */
export async function setUserRole(actor: User, userId: string, role: UserRole): Promise<User> {
  if (actor.role !== 'owner' && actor.role !== 'manager') throw forbidden();
  if ((role === 'owner' || role === 'manager') && actor.role !== 'owner') {
    throw forbidden('Назначать менеджеров и владельцев может только владелец');
  }
  const target = await getUserById(userId);
  if (!target) throw notFound('Пользователь не найден');
  if (target.role === 'owner' && actor.role !== 'owner') throw forbidden();
  if (target.id === actor.id && role !== actor.role) {
    throw new AppError('Свою роль поменять нельзя');
  }
  if (env.ownerTelegramIds.includes(target.telegramId) && role !== 'owner') {
    throw new AppError('Этот человек указан владельцем в настройках сервера (OWNER_TELEGRAM_IDS)');
  }
  const [row] = await getDb()
    .update(users)
    .set({ role, updatedAt: new Date() })
    .where(eq(users.id, userId))
    .returning();
  return row;
}
