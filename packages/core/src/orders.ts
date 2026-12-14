import { and, asc, desc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import {
  getDb,
  orders,
  payments,
  orderEvents,
  beats,
  beatLicenses,
  licenseTypes,
  services,
  engineers,
  engineerServices,
  files,
  users,
  type Db,
  type Order,
  type OrderStatus,
  type OrderType,
  type User,
  type FileRow,
} from '@rdc/db';
import { AppError, forbidden, isUuid, notFound } from './errors';
import { canManage, formatMoney, ORDER_STATUS_LABEL_ARTIST, OPEN_STATUSES } from './labels';
import { escapeHtml } from './telegram';
import { displayName, getUserById } from './users';
import { getSettings } from './settings';
import { attachFilesToOrder, signedFileUrl } from './files';
import { fireAndForget, notifyManagers, sendFileToUser, sendToUser, type NotifyButton } from './notify';
import { env } from './env';
import { signToken, PAY_TTL } from './session';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type Exec = Db | Tx;

/* ───────────── Вспомогательное ───────────── */

type Details = Record<string, any>;

export function orderTitle(o: Pick<Order, 'type' | 'details'>): string {
  const d = (o.details ?? {}) as Details;
  if (o.type === 'beat') return `Бит «${d.beatTitle ?? '—'}» · ${d.licenseName ?? ''}`;
  if (o.type === 'mixing') return `${d.serviceName ?? 'Сведение'}${d.trackTitle ? ` · «${d.trackTitle}»` : ''}`;
  return `Дистрибуция «${d.release?.title ?? '—'}»`;
}

export const orderLabel = (o: Pick<Order, 'type' | 'details' | 'number'>) => `#${o.number} · ${orderTitle(o)}`;

const appBtn = (text: string, path: string): NotifyButton => ({ text, app: path });

async function addEvent(
  exec: Exec,
  e: { orderId: string; actorId?: string | null; type: string; fromStatus?: OrderStatus | null; toStatus?: OrderStatus | null; message?: string | null },
) {
  await exec.insert(orderEvents).values({
    orderId: e.orderId,
    actorId: e.actorId ?? null,
    type: e.type,
    fromStatus: e.fromStatus ?? null,
    toStatus: e.toStatus ?? null,
    message: e.message?.slice(0, 2000) ?? null,
  });
}

async function getOrderOrThrow(exec: Exec, id: string, lock = false): Promise<Order> {
  if (!isUuid(id)) throw notFound('Заказ не найден');
  const q = exec.select().from(orders).where(eq(orders.id, id)).limit(1);
  const [row] = lock ? await q.for('update') : await q;
  if (!row) throw notFound('Заказ не найден');
  return row;
}

async function engineerAccount(engineerId: number | null | undefined): Promise<User | null> {
  if (!engineerId) return null;
  const [row] = await getDb()
    .select({ user: users })
    .from(engineers)
    .innerJoin(users, eq(users.id, engineers.userId))
    .where(eq(engineers.id, engineerId))
    .limit(1);
  return row?.user ?? null;
}

/**
 * Если услугу делает ровно один активный исполнитель — заказ сразу уходит ему.
 * Для дистрибуции берём первого (по порядку) исполнителя, который её делает.
 */
async function autoPerformer(serviceId: number, opts: { first?: boolean } = {}) {
  const rows = await getDb()
    .select({ id: engineers.id, name: engineers.name, price: engineerServices.price })
    .from(engineerServices)
    .innerJoin(engineers, eq(engineers.id, engineerServices.engineerId))
    .where(and(eq(engineerServices.serviceId, serviceId), eq(engineers.isActive, true)))
    .orderBy(asc(engineers.sort), asc(engineers.id));
  if (opts.first) return rows[0] ?? null;
  return rows.length === 1 ? rows[0] : null;
}

async function isAssignedEngineer(user: User, order: Order): Promise<boolean> {
  if (user.role !== 'engineer' || !order.engineerId) return false;
  const acc = await engineerAccount(order.engineerId);
  return acc?.id === user.id;
}

function notifyArtist(order: Order, html: string, buttons?: NotifyButton[][]) {
  fireAndForget(
    (async () => {
      const artist = await getUserById(order.userId);
      if (artist) await sendToUser(artist, html, buttons ?? [[appBtn('Открыть заказ', `/orders/${order.id}`)]]);
    })(),
  );
}

function notifyEngineerOrManagers(order: Order, html: string, exceptUserId?: string) {
  fireAndForget(
    (async () => {
      const eng = await engineerAccount(order.engineerId);
      const buttons = [[appBtn('Открыть заказ', `/admin/orders/${order.id}`)]];
      if (eng && eng.id !== exceptUserId) await sendToUser(eng, html, buttons);
      await notifyManagers(html, buttons, { exceptUserId: exceptUserId ?? eng?.id });
    })(),
  );
}

function artistLine(user: User) {
  return `${escapeHtml(displayName(user))}${user.username ? ` (@${escapeHtml(user.username)})` : ''}`;
}

/** Ссылка на страницу оплаты, которая открывается и во внешнем браузере. */
export function createPayLink(userId: string, orderId: string): string {
  const t = signToken({ sub: userId, scope: 'pay', ref: orderId }, PAY_TTL);
  return `${env.webappUrl}/pay/${orderId}?t=${encodeURIComponent(t)}`;
}

/* ───────────── Создание заказов ───────────── */

export async function createBeatOrder(user: User, input: { beatId: string; licenseTypeId: number; comment?: string }) {
  if (!isUuid(input.beatId)) throw new AppError('Бит не найден');
  const db = getDb();
  const [row] = await db
    .select({ beat: beats, price: beatLicenses.price, isActive: beatLicenses.isActive, lic: licenseTypes })
    .from(beats)
    .innerJoin(
      beatLicenses,
      and(eq(beatLicenses.beatId, beats.id), eq(beatLicenses.licenseTypeId, Number(input.licenseTypeId))),
    )
    .innerJoin(licenseTypes, eq(licenseTypes.id, beatLicenses.licenseTypeId))
    .where(eq(beats.id, input.beatId))
    .limit(1);
  if (!row || row.beat.status !== 'published' || !row.isActive) {
    throw new AppError('Эта лицензия сейчас недоступна');
  }

  // Не создаём дубль, если такой же заказ уже ждёт оплаты
  const [dup] = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.userId, user.id),
        eq(orders.beatId, row.beat.id),
        eq(orders.licenseTypeId, row.lic.id),
        inArray(orders.status, OPEN_STATUSES),
      ),
    )
    .limit(1);
  if (dup) return dup;

  const { currency } = await getSettings();
  const order = await db.transaction(async (tx) => {
    const [o] = await tx
      .insert(orders)
      .values({
        type: 'beat',
        status: 'awaiting_payment',
        userId: user.id,
        beatId: row.beat.id,
        licenseTypeId: row.lic.id,
        amount: row.price,
        currency,
        comment: input.comment?.trim().slice(0, 1000) || null,
        details: {
          beatTitle: row.beat.title,
          licenseName: row.lic.name,
          licenseCode: row.lic.code,
          isExclusive: row.lic.isExclusive,
        },
      })
      .returning();
    await addEvent(tx, { orderId: o.id, actorId: user.id, type: 'created', toStatus: o.status });
    return o;
  });

  fireAndForget(
    notifyManagers(
      `🆕 <b>Новый заказ ${escapeHtml(orderLabel(order))}</b>\nСумма: ${formatMoney(order.amount, order.currency)}\nАртист: ${artistLine(user)}\n\nЖдём оплату.`,
      [[appBtn('Открыть заказ', `/admin/orders/${order.id}`)]],
    ),
  );
  return order;
}

export interface MixingInput {
  serviceId: number;
  engineerId?: number | null;
  projectFileIds?: string[];
  projectLink?: string | null;
  trackTitle?: string | null;
  references?: string | null;
  comment?: string | null;
}

export async function createMixingOrder(user: User, input: MixingInput) {
  const db = getDb();
  const [service] = await db
    .select()
    .from(services)
    .where(and(eq(services.id, Number(input.serviceId)), eq(services.kind, 'mixing'), eq(services.isActive, true)))
    .limit(1);
  if (!service) throw new AppError('Выбери услугу');

  let amount = service.basePrice;
  let engineerName: string | null = null;
  let engineerId: number | null = null;
  if (input.engineerId) {
    const [eng] = await db
      .select({ engineer: engineers, price: engineerServices.price })
      .from(engineers)
      .leftJoin(
        engineerServices,
        and(eq(engineerServices.engineerId, engineers.id), eq(engineerServices.serviceId, service.id)),
      )
      .where(and(eq(engineers.id, Number(input.engineerId)), eq(engineers.isActive, true)))
      .limit(1);
    if (!eng) throw new AppError('Звукорежиссёр не найден');
    if (eng.price === null) throw new AppError(`${eng.engineer.name} не берёт заказы на «${service.name}»`);
    // 0 — цену называет команда
    if (eng.price > 0) amount = eng.price;
    engineerName = eng.engineer.name;
    engineerId = eng.engineer.id;
  } else {
    const only = await autoPerformer(service.id);
    if (only) {
      if (only.price > 0) amount = only.price;
      engineerName = only.name;
      engineerId = only.id;
    }
  }

  const link = input.projectLink?.trim() || null;
  if (link && !/^https?:\/\/\S+$/i.test(link)) throw new AppError('Ссылка на проект должна начинаться с http:// или https://');
  const fileIds = [...new Set(input.projectFileIds ?? [])];
  if (!fileIds.length && !link) throw new AppError('Загрузи проект или дай ссылку на него');

  const { currency } = await getSettings();
  const order = await db.transaction(async (tx) => {
    const [o] = await tx
      .insert(orders)
      .values({
        type: 'mixing',
        status: amount > 0 ? 'awaiting_payment' : 'new',
        userId: user.id,
        serviceId: service.id,
        engineerId,
        amount,
        currency,
        revisionsIncluded: service.revisionsIncluded,
        comment: input.comment?.trim().slice(0, 2000) || null,
        details: {
          serviceName: service.name,
          serviceCode: service.code,
          engineerName,
          trackTitle: input.trackTitle?.trim().slice(0, 120) || null,
          projectLink: link,
          references: input.references?.trim().slice(0, 1000) || null,
        },
      })
      .returning();
    await attachFilesToOrder(tx, user.id, o.id, fileIds, ['project']);
    await addEvent(tx, { orderId: o.id, actorId: user.id, type: 'created', toStatus: o.status });
    return o;
  });

  notifyEngineerOrManagers(
    order,
    `🆕 <b>Новый заказ ${escapeHtml(orderLabel(order))}</b>\n` +
      `Звукорежиссёр: ${escapeHtml(engineerName ?? 'любой — назначьте')}\n` +
      `Сумма: ${amount > 0 ? formatMoney(amount, currency) : 'нужно назначить цену'}\nАртист: ${artistLine(user)}`,
  );
  return order;
}

export interface ReleaseInfo {
  title: string;
  artist: string;
  feats?: string | null;
  version?: string | null;
  genre: string;
  releaseDate: string;
  explicit: boolean;
  language?: string | null;
  musicAuthors: string;
  lyricsAuthors?: string | null;
  isInstrumental?: boolean;
  lyrics?: string | null;
}

export async function createDistributionOrder(
  user: User,
  input: { release: ReleaseInfo; trackFileId: string; coverFileId: string; comment?: string | null },
) {
  const db = getDb();
  const [service] = await db
    .select()
    .from(services)
    .where(and(eq(services.kind, 'distribution'), eq(services.isActive, true)))
    .orderBy(asc(services.sort))
    .limit(1);
  if (!service) throw new AppError('Дистрибуция сейчас недоступна');

  const r = input.release ?? ({} as ReleaseInfo);
  const clean = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const release = {
    title: clean(r.title, 120),
    artist: clean(r.artist, 120),
    feats: clean(r.feats, 200) || null,
    version: clean(r.version, 60) || null,
    genre: clean(r.genre, 60),
    releaseDate: clean(r.releaseDate, 10),
    explicit: !!r.explicit,
    language: clean(r.language, 40) || null,
    musicAuthors: clean(r.musicAuthors, 300),
    lyricsAuthors: clean(r.lyricsAuthors, 300) || null,
    isInstrumental: !!r.isInstrumental,
    lyrics: clean(r.lyrics, 10000) || null,
  };
  if (!release.title) throw new AppError('Укажи название трека');
  if (!release.artist) throw new AppError('Укажи имя артиста');
  if (!release.genre) throw new AppError('Укажи жанр');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(release.releaseDate)) throw new AppError('Укажи дату релиза');
  const today = new Date().toISOString().slice(0, 10);
  if (release.releaseDate < today) throw new AppError('Дата релиза не может быть в прошлом');
  if (!release.musicAuthors) throw new AppError('Укажи авторов музыки (имя и фамилия)');
  if (!release.isInstrumental && !release.lyricsAuthors) throw new AppError('Укажи авторов текста (имя и фамилия)');
  if (!input.trackFileId) throw new AppError('Загрузи трек');
  if (!input.coverFileId) throw new AppError('Загрузи обложку');

  const { currency } = await getSettings();
  // Дистрибуцию сразу получает ответственный за отгрузку
  const performer = await autoPerformer(service.id, { first: true });
  const amount = performer && performer.price > 0 ? performer.price : service.basePrice;
  const order = await db.transaction(async (tx) => {
    const [o] = await tx
      .insert(orders)
      .values({
        type: 'distribution',
        status: amount > 0 ? 'awaiting_payment' : 'new',
        userId: user.id,
        serviceId: service.id,
        engineerId: performer?.id ?? null,
        amount,
        currency,
        comment: input.comment?.trim().slice(0, 2000) || null,
        details: { serviceName: service.name, engineerName: performer?.name ?? null, release },
      })
      .returning();
    await attachFilesToOrder(tx, user.id, o.id, [input.trackFileId], ['track']);
    await attachFilesToOrder(tx, user.id, o.id, [input.coverFileId], ['cover']);
    await addEvent(tx, { orderId: o.id, actorId: user.id, type: 'created', toStatus: o.status });
    return o;
  });

  notifyEngineerOrManagers(
    order,
    `🆕 <b>Новый заказ ${escapeHtml(orderLabel(order))}</b>\nАртист: ${artistLine(user)}\nДата релиза: ${release.releaseDate}\n` +
      `Сумма: ${amount > 0 ? formatMoney(amount, currency) : 'нужно назначить цену'}`,
  );
  return order;
}

/* ───────────── Оплата ───────────── */

export async function submitPayment(user: User, orderId: string, receiptFileId: string, note?: string | null) {
  const db = getDb();
  const result = await db.transaction(async (tx) => {
    const order = await getOrderOrThrow(tx, orderId, true);
    if (order.userId !== user.id) throw forbidden();
    if (order.status !== 'awaiting_payment') throw new AppError('Этот заказ сейчас не ждёт оплаты');
    if (order.amount <= 0) throw new AppError('Цена заказа ещё не назначена');
    const [receipt] = await attachFilesToOrder(tx, user.id, order.id, [receiptFileId], ['receipt']);
    const [payment] = await tx
      .insert(payments)
      .values({
        orderId: order.id,
        amount: order.amount,
        currency: order.currency,
        method: 'manual',
        status: 'submitted',
        receiptFileId: receipt.id,
        note: note?.trim().slice(0, 500) || null,
      })
      .returning();
    const [updated] = await tx
      .update(orders)
      .set({ status: 'payment_review', updatedAt: new Date() })
      .where(eq(orders.id, order.id))
      .returning();
    await addEvent(tx, {
      orderId: order.id,
      actorId: user.id,
      type: 'payment_submitted',
      fromStatus: order.status,
      toStatus: 'payment_review',
      message: note ?? null,
    });
    return { order: updated, payment, receipt };
  });

  fireAndForget(
    notifyManagers(
      `💸 <b>Чек по заказу ${escapeHtml(orderLabel(result.order))}</b>\n` +
        `Сумма: ${formatMoney(result.order.amount, result.order.currency)}\nАртист: ${artistLine(user)}` +
        (result.payment.note ? `\nКомментарий: ${escapeHtml(result.payment.note)}` : '') +
        `\n\nПроверь поступление и подтверди.`,
      [
        [
          { text: '✅ Подтвердить', callback: `pay:ok:${result.payment.id}` },
          { text: '❌ Отклонить', callback: `pay:no:${result.payment.id}` },
        ],
        [appBtn('Открыть заказ', `/admin/orders/${result.order.id}`)],
      ],
      { file: result.receipt },
    ),
  );
  return result;
}

export async function confirmPayment(actor: User, paymentId: string) {
  if (!canManage(actor.role)) throw forbidden('Подтверждать оплату могут менеджеры и владельцы');
  const db = getDb();

  const res = await db.transaction(async (tx) => {
    if (!isUuid(paymentId)) throw notFound('Платёж не найден');
    const [payment] = await tx.select().from(payments).where(eq(payments.id, paymentId)).for('update').limit(1);
    if (!payment) throw notFound('Платёж не найден');
    if (payment.status !== 'submitted') throw new AppError('Этот платёж уже обработан');
    const order = await getOrderOrThrow(tx, payment.orderId, true);
    if (order.status !== 'payment_review') throw new AppError('Заказ не ждёт проверки оплаты');

    await tx
      .update(payments)
      .set({ status: 'confirmed', reviewedById: actor.id, reviewedAt: new Date() })
      .where(eq(payments.id, payment.id));

    let next: OrderStatus;
    if (order.type === 'beat') next = 'done';
    else if (order.type === 'mixing') next = order.engineerId ? 'in_progress' : 'paid';
    else next = 'in_progress';

    const now = new Date();
    const [updated] = await tx
      .update(orders)
      .set({ status: next, paidAt: now, updatedAt: now, ...(next === 'done' ? { completedAt: now } : {}) })
      .where(eq(orders.id, order.id))
      .returning();
    await addEvent(tx, { orderId: order.id, actorId: actor.id, type: 'payment_confirmed', fromStatus: order.status, toStatus: next });

    // Эксклюзив: снимаем бит с продажи и отменяем чужие неоплаченные заказы на него
    let cancelled: Order[] = [];
    if (order.type === 'beat' && (order.details as Details).isExclusive && order.beatId) {
      await tx.update(beats).set({ status: 'sold', updatedAt: now }).where(eq(beats.id, order.beatId));
      cancelled = await tx
        .update(orders)
        .set({ status: 'cancelled', updatedAt: now })
        .where(
          and(eq(orders.beatId, order.beatId), sql`${orders.id} <> ${order.id}`, inArray(orders.status, OPEN_STATUSES)),
        )
        .returning();
      for (const c of cancelled) {
        await addEvent(tx, {
          orderId: c.id,
          actorId: actor.id,
          type: 'status_change',
          fromStatus: c.status,
          toStatus: 'cancelled',
          message: 'Бит продан эксклюзивно',
        });
      }
    }
    return { order: updated, cancelled };
  });

  const o = res.order;
  const d = o.details as Details;
  if (o.type === 'beat') {
    fireAndForget(
      (async () => {
        const artist = await getUserById(o.userId);
        if (!artist) return;
        await sendToUser(
          artist,
          `✅ <b>Оплата подтверждена!</b>\nБит «${escapeHtml(d.beatTitle)}» (${escapeHtml(d.licenseName)}) твой. Файлы — в заказе.`,
          [[appBtn('Скачать файлы', `/orders/${o.id}`)]],
        );
        for (const f of await beatDeliverables(o)) await sendFileToUser(artist, f.file, escapeHtml(f.label));
      })(),
    );
  } else if (o.type === 'mixing') {
    notifyArtist(
      o,
      o.status === 'in_progress'
        ? `✅ <b>Оплата подтверждена.</b> ${escapeHtml(d.engineerName ?? 'Звукорежиссёр')} берёт заказ #${o.number} в работу.`
        : `✅ <b>Оплата подтверждена.</b> Скоро назначим звукорежиссёра на заказ #${o.number}.`,
    );
    if (o.status === 'in_progress') {
      fireAndForget(
        (async () => {
          const eng = await engineerAccount(o.engineerId);
          if (eng)
            await sendToUser(eng, `🎚 <b>Новый заказ в работу: ${escapeHtml(orderLabel(o))}</b>\nОплата подтверждена.`, [
              [appBtn('Открыть заказ', `/admin/orders/${o.id}`)],
            ]);
        })(),
      );
    }
  } else {
    notifyArtist(o, `✅ <b>Оплата подтверждена.</b> Готовим релиз «${escapeHtml(d.release?.title)}» к отправке на площадки.`);
    fireAndForget(
      (async () => {
        const eng = await engineerAccount(o.engineerId);
        if (eng)
          await sendToUser(eng, `🚀 <b>Релиз оплачен — можно отгружать: ${escapeHtml(orderLabel(o))}</b>`, [
            [appBtn('Открыть заказ', `/admin/orders/${o.id}`)],
          ]);
      })(),
    );
  }
  for (const c of res.cancelled) {
    notifyArtist(c, `Заказ #${c.number} отменён: бит «${escapeHtml((c.details as Details).beatTitle)}» только что купили эксклюзивно.`, [
      [appBtn('Смотреть другие биты', '/beats')],
    ]);
  }
  return o;
}

export async function rejectPayment(actor: User, paymentId: string, reason?: string | null) {
  if (!canManage(actor.role)) throw forbidden('Отклонять оплату могут менеджеры и владельцы');
  const db = getDb();
  const note = reason?.trim().slice(0, 500) || 'Платёж не найден. Проверь сумму и реквизиты.';
  const order = await db.transaction(async (tx) => {
    if (!isUuid(paymentId)) throw notFound('Платёж не найден');
    const [payment] = await tx.select().from(payments).where(eq(payments.id, paymentId)).for('update').limit(1);
    if (!payment) throw notFound('Платёж не найден');
    if (payment.status !== 'submitted') throw new AppError('Этот платёж уже обработан');
    await tx
      .update(payments)
      .set({ status: 'rejected', note, reviewedById: actor.id, reviewedAt: new Date() })
      .where(eq(payments.id, payment.id));
    const [o] = await tx
      .update(orders)
      .set({ status: 'awaiting_payment', updatedAt: new Date() })
      .where(eq(orders.id, payment.orderId))
      .returning();
    await addEvent(tx, {
      orderId: o.id,
      actorId: actor.id,
      type: 'payment_rejected',
      fromStatus: 'payment_review',
      toStatus: 'awaiting_payment',
      message: note,
    });
    return o;
  });
  notifyArtist(
    order,
    `❌ <b>Оплата по заказу #${order.number} не подтверждена.</b>\nПричина: ${escapeHtml(note)}\n\nПроверь и отправь чек ещё раз.`,
  );
  return order;
}

/* ───────────── Работа с заказом (команда) ───────────── */

export async function assignEngineer(actor: User, orderId: string, engineerId: number | null) {
  if (!canManage(actor.role)) throw forbidden();
  const db = getDb();
  const order = await getOrderOrThrow(db, orderId);
  if (order.type !== 'mixing') throw new AppError('Звукорежиссёра можно назначить только на сведение/мастеринг');
  if (order.status === 'done' || order.status === 'cancelled') throw new AppError('Заказ уже закрыт');

  let engineerName: string | null = null;
  let price: number | null = null;
  if (engineerId) {
    const [eng] = await db
      .select({ engineer: engineers, price: engineerServices.price })
      .from(engineers)
      .leftJoin(
        engineerServices,
        and(eq(engineerServices.engineerId, engineers.id), eq(engineerServices.serviceId, order.serviceId ?? -1)),
      )
      .where(eq(engineers.id, engineerId))
      .limit(1);
    if (!eng) throw notFound('Звукорежиссёр не найден');
    engineerName = eng.engineer.name;
    price = eng.price;
  }

  const patch: Partial<typeof orders.$inferInsert> = {
    engineerId,
    details: { ...(order.details as Details), engineerName },
    updatedAt: new Date(),
  };
  let next = order.status;
  if (order.status === 'new' || order.status === 'awaiting_payment') {
    if (price) {
      patch.amount = price;
      next = 'awaiting_payment';
    }
  } else if (order.status === 'paid' && engineerId) {
    next = 'in_progress';
  }
  patch.status = next;

  const updated = await db.transaction(async (tx) => {
    const [o] = await tx.update(orders).set(patch).where(eq(orders.id, order.id)).returning();
    await addEvent(tx, {
      orderId: o.id,
      actorId: actor.id,
      type: 'assigned',
      fromStatus: order.status !== next ? order.status : null,
      toStatus: order.status !== next ? next : null,
      message: engineerName ? `Звукорежиссёр: ${engineerName}` : 'Звукорежиссёр снят с заказа',
    });
    return o;
  });

  if (engineerId && ['paid', 'in_progress', 'revisions'].includes(updated.status)) {
    fireAndForget(
      (async () => {
        const eng = await engineerAccount(engineerId);
        if (eng)
          await sendToUser(eng, `🎚 <b>Тебе назначен заказ ${escapeHtml(orderLabel(updated))}</b>`, [
            [appBtn('Открыть заказ', `/admin/orders/${updated.id}`)],
          ]);
      })(),
    );
  }
  if (order.status !== next) {
    if (next === 'awaiting_payment') {
      notifyArtist(updated, `💰 Цена заказа #${updated.number}: <b>${formatMoney(updated.amount, updated.currency)}</b>. Можно оплачивать.`, [
        [appBtn('Оплатить', `/orders/${updated.id}`)],
      ]);
    } else if (next === 'in_progress') {
      notifyArtist(updated, `🎚 ${escapeHtml(engineerName ?? 'Звукорежиссёр')} взял заказ #${updated.number} в работу.`);
    }
  }
  return updated;
}

export async function setOrderPrice(actor: User, orderId: string, amount: number) {
  if (!canManage(actor.role)) throw forbidden();
  const value = Math.round(Number(amount));
  if (!Number.isFinite(value) || value <= 0) throw new AppError('Укажи цену больше нуля');
  const db = getDb();
  const order = await getOrderOrThrow(db, orderId);
  if (order.status !== 'new' && order.status !== 'awaiting_payment') {
    throw new AppError('Цену можно менять только до оплаты');
  }
  const updated = await db.transaction(async (tx) => {
    const [o] = await tx
      .update(orders)
      .set({ amount: value, status: 'awaiting_payment', updatedAt: new Date() })
      .where(eq(orders.id, order.id))
      .returning();
    await addEvent(tx, {
      orderId: o.id,
      actorId: actor.id,
      type: 'price_set',
      fromStatus: order.status !== 'awaiting_payment' ? order.status : null,
      toStatus: order.status !== 'awaiting_payment' ? 'awaiting_payment' : null,
      message: `Цена: ${formatMoney(value, o.currency)}`,
    });
    return o;
  });
  notifyArtist(updated, `💰 Цена заказа #${updated.number}: <b>${formatMoney(updated.amount, updated.currency)}</b>. Можно оплачивать.`, [
    [appBtn('Оплатить', `/orders/${updated.id}`)],
  ]);
  return updated;
}

const ENGINEER_ALLOWED: OrderStatus[] = ['in_progress', 'artist_review'];

export async function changeStatus(actor: User, orderId: string, to: OrderStatus, message?: string | null) {
  const db = getDb();
  const order = await getOrderOrThrow(db, orderId);
  const manager = canManage(actor.role);
  if (!manager) {
    if (!(await isAssignedEngineer(actor, order))) throw forbidden();
    if (!ENGINEER_ALLOWED.includes(to)) throw forbidden('Звукорежиссёр может ставить только «В работе» и «На проверке»');
  }
  if (order.status === to) return order;
  if (to === 'payment_review') throw new AppError('Этот статус ставится автоматически, когда артист присылает чек');

  const now = new Date();
  const updated = await db.transaction(async (tx) => {
    const [o] = await tx
      .update(orders)
      .set({
        status: to,
        updatedAt: now,
        ...(to === 'done' ? { completedAt: now } : {}),
        ...(to === 'paid' && !order.paidAt ? { paidAt: now } : {}),
      })
      .where(eq(orders.id, order.id))
      .returning();
    await addEvent(tx, { orderId: o.id, actorId: actor.id, type: 'status_change', fromStatus: order.status, toStatus: to, message });
    return o;
  });
  notifyArtist(
    updated,
    `Заказ #${updated.number}: <b>${ORDER_STATUS_LABEL_ARTIST[to]}</b>` + (message?.trim() ? `\n\n${escapeHtml(message.trim())}` : ''),
  );
  return updated;
}

export async function deliverResult(actor: User, orderId: string, fileIds: string[], message?: string | null) {
  const db = getDb();
  const order = await getOrderOrThrow(db, orderId);
  if (!canManage(actor.role) && !(await isAssignedEngineer(actor, order))) throw forbidden();
  if (order.type === 'beat') throw new AppError('Для битов результат выдаётся автоматически');
  if (!['paid', 'in_progress', 'revisions'].includes(order.status)) {
    throw new AppError('Результат можно отправить, когда заказ оплачен и в работе');
  }
  const ids = [...new Set(fileIds ?? [])];
  if (order.type === 'mixing' && !ids.length) throw new AppError('Загрузи файл с результатом');
  if (!ids.length && !message?.trim()) throw new AppError('Добавь файл или сообщение для артиста');

  const next: OrderStatus = order.type === 'mixing' ? 'artist_review' : 'done';
  const now = new Date();
  const { updated, attached } = await db.transaction(async (tx) => {
    const attached = await attachFilesToOrder(tx, actor.id, order.id, ids, ['result']);
    const [o] = await tx
      .update(orders)
      .set({ status: next, updatedAt: now, ...(next === 'done' ? { completedAt: now } : {}) })
      .where(eq(orders.id, order.id))
      .returning();
    await addEvent(tx, { orderId: o.id, actorId: actor.id, type: 'result', fromStatus: order.status, toStatus: next, message });
    return { updated: o, attached };
  });

  const d = updated.details as Details;
  const left = updated.revisionsIncluded - updated.revisionsUsed;
  const text =
    updated.type === 'mixing'
      ? `🎧 <b>Готово!</b> ${escapeHtml(d.engineerName ?? 'Звукорежиссёр')} прислал результат по заказу #${updated.number}.\n` +
        `Послушай и прими работу или попроси правки (бесплатных осталось: ${Math.max(0, left)}).` +
        (message?.trim() ? `\n\n💬 ${escapeHtml(message.trim())}` : '')
      : `🚀 <b>Релиз «${escapeHtml(d.release?.title)}» отправлен на площадки!</b>` +
        (message?.trim() ? `\n\n${escapeHtml(message.trim())}` : '');
  fireAndForget(
    (async () => {
      const artist = await getUserById(updated.userId);
      if (!artist) return;
      await sendToUser(artist, text, [[appBtn(updated.type === 'mixing' ? 'Принять или попросить правки' : 'Открыть заказ', `/orders/${updated.id}`)]]);
      for (const f of attached) await sendFileToUser(artist, f, escapeHtml(f.originalName));
    })(),
  );
  return updated;
}

export async function cancelOrder(actor: User, orderId: string, reason?: string | null) {
  const db = getDb();
  const order = await getOrderOrThrow(db, orderId);
  const isOwner = order.userId === actor.id;
  if (!canManage(actor.role)) {
    if (!isOwner) throw forbidden();
    if (!OPEN_STATUSES.includes(order.status) || order.status === 'payment_review') {
      throw new AppError('Этот заказ уже нельзя отменить самому — напиши менеджеру');
    }
  }
  if (order.status === 'done' || order.status === 'cancelled') throw new AppError('Заказ уже закрыт');
  const updated = await db.transaction(async (tx) => {
    const [o] = await tx.update(orders).set({ status: 'cancelled', updatedAt: new Date() }).where(eq(orders.id, order.id)).returning();
    await addEvent(tx, { orderId: o.id, actorId: actor.id, type: 'status_change', fromStatus: order.status, toStatus: 'cancelled', message: reason });
    return o;
  });
  if (isOwner) {
    fireAndForget(notifyManagers(`Артист отменил заказ ${escapeHtml(orderLabel(updated))}`, [[appBtn('Открыть', `/admin/orders/${updated.id}`)]]));
  } else {
    notifyArtist(updated, `Заказ #${updated.number} отменён.` + (reason?.trim() ? `\nПричина: ${escapeHtml(reason.trim())}` : ''));
  }
  return updated;
}

/* ───────────── Действия артиста ───────────── */

export async function artistReview(user: User, orderId: string, action: 'accept' | 'revise', comment?: string | null) {
  const db = getDb();
  const order = await getOrderOrThrow(db, orderId);
  if (order.userId !== user.id) throw forbidden();
  if (order.status !== 'artist_review') throw new AppError('Сейчас заказ не ждёт твоей проверки');
  const text = comment?.trim() ?? '';

  if (action === 'accept') {
    const now = new Date();
    const updated = await db.transaction(async (tx) => {
      const [o] = await tx
        .update(orders)
        .set({ status: 'done', completedAt: now, updatedAt: now })
        .where(eq(orders.id, order.id))
        .returning();
      await addEvent(tx, { orderId: o.id, actorId: user.id, type: 'accepted', fromStatus: order.status, toStatus: 'done', message: text || null });
      return o;
    });
    notifyEngineerOrManagers(updated, `🎉 Артист принял работу по заказу ${escapeHtml(orderLabel(updated))}` + (text ? `\n\n💬 ${escapeHtml(text)}` : ''));
    return updated;
  }

  if (order.revisionsUsed >= order.revisionsIncluded) {
    throw new AppError('Бесплатные правки закончились. Напиши менеджеру — договоритесь о доплате.');
  }
  if (text.length < 3) throw new AppError('Опиши, что поправить');
  const updated = await db.transaction(async (tx) => {
    const [o] = await tx
      .update(orders)
      .set({ status: 'revisions', revisionsUsed: order.revisionsUsed + 1, updatedAt: new Date() })
      .where(eq(orders.id, order.id))
      .returning();
    await addEvent(tx, { orderId: o.id, actorId: user.id, type: 'revision_requested', fromStatus: order.status, toStatus: 'revisions', message: text });
    return o;
  });
  notifyEngineerOrManagers(
    updated,
    `🔁 <b>Правки по заказу ${escapeHtml(orderLabel(updated))}</b> (${updated.revisionsUsed} из ${updated.revisionsIncluded})\n\n💬 ${escapeHtml(text)}`,
  );
  return updated;
}

export async function addComment(actor: User, orderId: string, message: string) {
  const text = message?.trim();
  if (!text) throw new AppError('Напиши сообщение');
  const db = getDb();
  const order = await getOrderOrThrow(db, orderId);
  const isArtist = order.userId === actor.id;
  if (!isArtist && !canManage(actor.role) && !(await isAssignedEngineer(actor, order))) throw forbidden();
  await addEvent(db, { orderId: order.id, actorId: actor.id, type: 'comment', message: text });
  if (isArtist) {
    notifyEngineerOrManagers(order, `💬 <b>${escapeHtml(displayName(actor))}</b> по заказу ${escapeHtml(orderLabel(order))}:\n\n${escapeHtml(text)}`, actor.id);
  } else {
    notifyArtist(order, `💬 <b>Сообщение по заказу #${order.number}</b>\n\n${escapeHtml(text)}`);
  }
}

/* ───────────── Чтение ───────────── */

async function beatDeliverables(order: Order): Promise<{ label: string; file: FileRow }[]> {
  if (order.type !== 'beat' || !order.beatId || !order.licenseTypeId) return [];
  const db = getDb();
  const [row] = await db
    .select({ beat: beats, lic: licenseTypes })
    .from(beats)
    .innerJoin(licenseTypes, eq(licenseTypes.id, order.licenseTypeId))
    .where(eq(beats.id, order.beatId))
    .limit(1);
  if (!row) return [];
  const wanted: { label: string; id: string | null }[] = [];
  if (row.lic.delivers.includes('mp3')) wanted.push({ label: 'MP3', id: row.beat.mp3FileId });
  if (row.lic.delivers.includes('wav')) wanted.push({ label: 'WAV', id: row.beat.wavFileId });
  if (row.lic.delivers.includes('stems')) wanted.push({ label: 'Трекауты', id: row.beat.stemsFileId });
  const ids = wanted.map((w) => w.id).filter((x): x is string => !!x);
  if (!ids.length) return [];
  const rows = await db.select().from(files).where(inArray(files.id, ids));
  return wanted
    .map((w) => ({ label: w.label, file: rows.find((r) => r.id === w.id)! }))
    .filter((w) => !!w.file);
}

/** Полная карточка заказа — для артиста и для команды. */
export async function getOrderView(viewer: User, orderId: string) {
  const db = getDb();
  const order = await getOrderOrThrow(db, orderId);
  const isArtist = order.userId === viewer.id;
  const manager = canManage(viewer.role);
  const engineer = await isAssignedEngineer(viewer, order);
  if (!isArtist && !manager && !engineer) throw forbidden();

  const [artist] = await db.select().from(users).where(eq(users.id, order.userId)).limit(1);
  const fileRows = await db.select().from(files).where(eq(files.orderId, order.id)).orderBy(asc(files.createdAt));
  const paymentRows = await db.select().from(payments).where(eq(payments.orderId, order.id)).orderBy(desc(payments.createdAt));
  const events = await db
    .select({ event: orderEvents, actor: users })
    .from(orderEvents)
    .leftJoin(users, eq(users.id, orderEvents.actorId))
    .where(eq(orderEvents.orderId, order.id))
    .orderBy(asc(orderEvents.createdAt));

  const fileView = (f: FileRow) => ({
    id: f.id,
    kind: f.kind,
    name: f.originalName,
    size: f.size,
    mimeType: f.mimeType,
    url: signedFileUrl(f.id, viewer.id),
    inlineUrl: signedFileUrl(f.id, viewer.id, false),
  });

  const downloads =
    order.type === 'beat' && (order.status === 'paid' || order.status === 'done')
      ? (await beatDeliverables(order)).map((d) => ({ label: d.label, ...fileView(d.file) }))
      : [];

  const settingsNow = order.status === 'awaiting_payment' ? await getSettings() : null;

  return {
    order: {
      id: order.id,
      number: order.number,
      type: order.type,
      status: order.status,
      title: orderTitle(order),
      amount: order.amount,
      currency: order.currency,
      details: order.details as Details,
      comment: order.comment,
      engineerId: order.engineerId,
      serviceId: order.serviceId,
      beatId: order.beatId,
      revisionsIncluded: order.revisionsIncluded,
      revisionsUsed: order.revisionsUsed,
      createdAt: order.createdAt,
      paidAt: order.paidAt,
      completedAt: order.completedAt,
    },
    artist:
      manager || engineer
        ? { id: artist.id, name: displayName(artist), username: artist.username, telegramId: artist.telegramId }
        : null,
    files: fileRows.map(fileView),
    downloads,
    payments: paymentRows.map((p) => ({
      id: p.id,
      status: p.status,
      amount: p.amount,
      currency: p.currency,
      note: p.note,
      createdAt: p.createdAt,
      reviewedAt: p.reviewedAt,
      receipt: (() => {
        const f = fileRows.find((x) => x.id === p.receiptFileId);
        return f ? fileView(f) : null;
      })(),
    })),
    events: events.map(({ event, actor }) => ({
      id: event.id,
      type: event.type,
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      message: event.message,
      createdAt: event.createdAt,
      actorName: actor ? (actor.id === order.userId ? displayName(actor) : `${displayName(actor)} · команда`) : null,
    })),
    payment: settingsNow
      ? {
          details: settingsNow.paymentDetails,
          supportContact: settingsNow.supportContact,
          external: settingsNow.paymentInExternalBrowser,
          link: isArtist ? createPayLink(viewer.id, order.id) : null,
        }
      : null,
    permissions: {
      isArtist,
      manage: manager,
      engineer,
      canCancel: isArtist && (order.status === 'new' || order.status === 'awaiting_payment'),
      canPay: isArtist && order.status === 'awaiting_payment' && order.amount > 0,
      canReview: isArtist && order.status === 'artist_review',
      revisionsLeft: Math.max(0, order.revisionsIncluded - order.revisionsUsed),
    },
  };
}

export type OrderView = Awaited<ReturnType<typeof getOrderView>>;

export async function listMyOrders(userId: string) {
  const rows = await getDb().select().from(orders).where(eq(orders.userId, userId)).orderBy(desc(orders.createdAt)).limit(100);
  return rows.map((o) => ({
    id: o.id,
    number: o.number,
    type: o.type,
    status: o.status,
    title: orderTitle(o),
    amount: o.amount,
    currency: o.currency,
    createdAt: o.createdAt,
  }));
}

export async function adminListOrders(
  actor: User,
  filters: { status?: OrderStatus | 'active'; type?: OrderType; mine?: boolean } = {},
) {
  const db = getDb();
  const conds = [];
  if (!canManage(actor.role)) {
    if (actor.role !== 'engineer') throw forbidden();
    const own = await db.select({ id: engineers.id }).from(engineers).where(eq(engineers.userId, actor.id));
    if (!own.length) return [];
    conds.push(inArray(orders.engineerId, own.map((e) => e.id)));
  }
  if (filters.status === 'active') conds.push(notInArray(orders.status, ['done', 'cancelled']));
  else if (filters.status) conds.push(eq(orders.status, filters.status));
  if (filters.type) conds.push(eq(orders.type, filters.type));

  const rows = await db
    .select({ order: orders, artist: users, engineerName: engineers.name })
    .from(orders)
    .innerJoin(users, eq(users.id, orders.userId))
    .leftJoin(engineers, eq(engineers.id, orders.engineerId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(
      sql`case when ${orders.status} = 'payment_review' then 0 when ${orders.status} in ('paid','revisions') then 1 else 2 end`,
      desc(orders.updatedAt),
    )
    .limit(200);
  return rows.map(({ order: o, artist, engineerName }) => ({
    id: o.id,
    number: o.number,
    type: o.type,
    status: o.status,
    title: orderTitle(o),
    amount: o.amount,
    currency: o.currency,
    artistName: displayName(artist),
    artistUsername: artist.username,
    engineerName,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  }));
}

/** Сводка для главной админки. */
export async function adminStats(actor: User) {
  if (!canManage(actor.role)) return null;
  const db = getDb();
  const [counts] = await db
    .select({
      review: sql<number>`count(*) filter (where ${orders.status} = 'payment_review')`.mapWith(Number),
      waitingEngineer: sql<number>`count(*) filter (where ${orders.status} = 'paid' and ${orders.type} = 'mixing')`.mapWith(Number),
      inWork: sql<number>`count(*) filter (where ${orders.status} in ('in_progress','revisions'))`.mapWith(Number),
      revenue30: sql<number>`coalesce(sum(${orders.amount}) filter (where ${orders.paidAt} > now() - interval '30 days'), 0)`.mapWith(Number),
    })
    .from(orders);
  return counts;
}

/** Для страницы оплаты по ссылке (во внешнем браузере). */
export async function getPayView(userId: string, orderId: string) {
  const db = getDb();
  const order = await getOrderOrThrow(db, orderId);
  if (order.userId !== userId) throw forbidden();
  const s = await getSettings();
  const [lastRejected] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.orderId, order.id), eq(payments.status, 'rejected')))
    .orderBy(desc(payments.createdAt))
    .limit(1);
  return {
    id: order.id,
    number: order.number,
    title: orderTitle(order),
    status: order.status,
    amount: order.amount,
    currency: order.currency,
    paymentDetails: s.paymentDetails,
    supportContact: s.supportContact,
    lastRejection: order.status === 'awaiting_payment' ? lastRejected?.note ?? null : null,
  };
}

