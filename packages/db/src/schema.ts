import {
  pgTable,
  pgEnum,
  uuid,
  text,
  integer,
  bigint,
  boolean,
  timestamp,
  jsonb,
  serial,
  primaryKey,
  index,
} from 'drizzle-orm/pg-core';

/* ───────────── Справочники (enum) ───────────── */

export const userRole = pgEnum('user_role', ['artist', 'engineer', 'manager', 'owner']);

export const orderType = pgEnum('order_type', ['beat', 'mixing', 'distribution']);

export const orderStatus = pgEnum('order_status', [
  'new',
  'awaiting_payment',
  'payment_review',
  'paid',
  'in_progress',
  'artist_review',
  'revisions',
  'done',
  'cancelled',
]);

export const paymentStatus = pgEnum('payment_status', ['submitted', 'confirmed', 'rejected']);

export const beatStatus = pgEnum('beat_status', ['draft', 'published', 'sold', 'archived']);

export const serviceKind = pgEnum('service_kind', ['mixing', 'distribution']);

export const fileKind = pgEnum('file_kind', [
  'beat_preview',
  'beat_cover',
  'beat_mp3',
  'beat_wav',
  'beat_stems',
  'avatar',
  'project',
  'track',
  'cover',
  'receipt',
  'result',
  'other',
]);

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

/* ───────────── Пользователи ───────────── */

/** Один аккаунт на сайт и бота: человек определяется по Telegram ID. */
export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  telegramId: bigint('telegram_id', { mode: 'number' }).notNull().unique(),
  username: text('username'),
  firstName: text('first_name'),
  lastName: text('last_name'),
  photoUrl: text('photo_url'),
  artistName: text('artist_name'),
  role: userRole('role').notNull().default('artist'),
  /** Нажал «Старт» в боте — значит, ему можно писать уведомления. */
  botStarted: boolean('bot_started').notNull().default(false),
  isBlocked: boolean('is_blocked').notNull().default(false),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  ...timestamps,
});

/* ───────────── Файлы ───────────── */

export const files = pgTable(
  'files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id').references(() => users.id, { onDelete: 'set null' }),
    kind: fileKind('kind').notNull(),
    originalName: text('original_name').notNull(),
    mimeType: text('mime_type').notNull().default('application/octet-stream'),
    size: bigint('size', { mode: 'number' }).notNull().default(0),
    /** Где лежит файл в хранилище (диск или S3). */
    storageKey: text('storage_key').notNull(),
    /** К какому заказу относится (проект, чек, результат…). */
    orderId: uuid('order_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('files_order_idx').on(t.orderId)],
);

/* ───────────── Каталог битов ───────────── */

export const genres = pgTable('genres', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  sort: integer('sort').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
});

export const beats = pgTable(
  'beats',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: text('title').notNull(),
    genreId: integer('genre_id').references(() => genres.id, { onDelete: 'set null' }),
    bpm: integer('bpm'),
    musicalKey: text('musical_key'),
    tags: text('tags').array().notNull().default([]),
    description: text('description'),
    coverFileId: uuid('cover_file_id').references(() => files.id, { onDelete: 'set null' }),
    /** Превью с войстегом — его слушают в каталоге. */
    previewFileId: uuid('preview_file_id').references(() => files.id, { onDelete: 'set null' }),
    /** Файлы, которые выдаются после оплаты (по лицензии). */
    mp3FileId: uuid('mp3_file_id').references(() => files.id, { onDelete: 'set null' }),
    wavFileId: uuid('wav_file_id').references(() => files.id, { onDelete: 'set null' }),
    stemsFileId: uuid('stems_file_id').references(() => files.id, { onDelete: 'set null' }),
    status: beatStatus('status').notNull().default('draft'),
    plays: integer('plays').notNull().default(0),
    createdById: uuid('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index('beats_status_idx').on(t.status), index('beats_genre_idx').on(t.genreId)],
);

/** Типы лицензий: MP3, WAV, трекауты, эксклюзив. */
export const licenseTypes = pgTable('license_types', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description'),
  /** Какие файлы получает покупатель: mp3 / wav / stems. */
  delivers: text('delivers').array().notNull().default([]),
  isExclusive: boolean('is_exclusive').notNull().default(false),
  sort: integer('sort').notNull().default(0),
});

/** Цена конкретной лицензии на конкретный бит. */
export const beatLicenses = pgTable(
  'beat_licenses',
  {
    beatId: uuid('beat_id')
      .notNull()
      .references(() => beats.id, { onDelete: 'cascade' }),
    licenseTypeId: integer('license_type_id')
      .notNull()
      .references(() => licenseTypes.id, { onDelete: 'cascade' }),
    price: integer('price').notNull(),
    isActive: boolean('is_active').notNull().default(true),
  },
  (t) => [primaryKey({ columns: [t.beatId, t.licenseTypeId] })],
);

/* ───────────── Услуги и звукорежиссёры ───────────── */

export const services = pgTable('services', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  kind: serviceKind('kind').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  /** Цена, если у звукорежиссёра не указана своя. */
  basePrice: integer('base_price').notNull().default(0),
  revisionsIncluded: integer('revisions_included').notNull().default(2),
  needsEngineer: boolean('needs_engineer').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  sort: integer('sort').notNull().default(0),
});

export const engineers = pgTable('engineers', {
  id: serial('id').primaryKey(),
  /** Аккаунт звукорежиссёра в Telegram — чтобы слать ему заказы. */
  userId: uuid('user_id')
    .unique()
    .references(() => users.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  /** @username в Telegram без «@». Если человек ещё не нажимал «Старт», аккаунт привяжется, когда нажмёт. */
  telegramUsername: text('telegram_username'),
  bio: text('bio'),
  avatarFileId: uuid('avatar_file_id').references(() => files.id, { onDelete: 'set null' }),
  isActive: boolean('is_active').notNull().default(true),
  sort: integer('sort').notNull().default(0),
});

/** Своя цена звукорежиссёра на услугу. */
export const engineerServices = pgTable(
  'engineer_services',
  {
    engineerId: integer('engineer_id')
      .notNull()
      .references(() => engineers.id, { onDelete: 'cascade' }),
    serviceId: integer('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'cascade' }),
    price: integer('price').notNull(),
  },
  (t) => [primaryKey({ columns: [t.engineerId, t.serviceId] })],
);

/* ───────────── Заказы ───────────── */

/**
 * Один общий формат для всех заказов: бит, сведение/мастеринг, дистрибуция.
 * Новая услуга = новый type + свои поля в details, без новой таблицы.
 */
export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Короткий номер для людей: «Заказ #128». */
    number: serial('number').notNull().unique(),
    type: orderType('type').notNull(),
    status: orderStatus('status').notNull().default('new'),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    serviceId: integer('service_id').references(() => services.id, { onDelete: 'set null' }),
    engineerId: integer('engineer_id').references(() => engineers.id, { onDelete: 'set null' }),
    beatId: uuid('beat_id').references(() => beats.id, { onDelete: 'set null' }),
    licenseTypeId: integer('license_type_id').references(() => licenseTypes.id, {
      onDelete: 'set null',
    }),
    amount: integer('amount').notNull().default(0),
    currency: text('currency').notNull().default('RUB'),
    /** Данные формы: ссылка на проект, поля релиза и т.д. */
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    comment: text('comment'),
    revisionsIncluded: integer('revisions_included').notNull().default(0),
    revisionsUsed: integer('revisions_used').notNull().default(0),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('orders_user_idx').on(t.userId),
    index('orders_status_idx').on(t.status),
    index('orders_engineer_idx').on(t.engineerId),
  ],
);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull(),
    /** manual — перевод + чек. Потом добавятся stars, card и т.д. */
    method: text('method').notNull().default('manual'),
    status: paymentStatus('status').notNull().default('submitted'),
    receiptFileId: uuid('receipt_file_id').references(() => files.id, { onDelete: 'set null' }),
    note: text('note'),
    reviewedById: uuid('reviewed_by_id').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('payments_order_idx').on(t.orderId)],
);

/** История заказа: смена статусов, комментарии, назначения. */
export const orderEvents = pgTable(
  'order_events',
  {
    id: serial('id').primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    type: text('type').notNull(),
    fromStatus: orderStatus('from_status'),
    toStatus: orderStatus('to_status'),
    message: text('message'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('order_events_order_idx').on(t.orderId)],
);

/** Настройки, которые команда меняет в админке (реквизиты, валюта…). */
export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/* ───────────── Типы ───────────── */

export type User = typeof users.$inferSelect;
export type FileRow = typeof files.$inferSelect;
export type Genre = typeof genres.$inferSelect;
export type Beat = typeof beats.$inferSelect;
export type LicenseType = typeof licenseTypes.$inferSelect;
export type BeatLicense = typeof beatLicenses.$inferSelect;
export type Service = typeof services.$inferSelect;
export type Engineer = typeof engineers.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type Payment = typeof payments.$inferSelect;
export type OrderEvent = typeof orderEvents.$inferSelect;

export type UserRole = (typeof userRole.enumValues)[number];
export type OrderType = (typeof orderType.enumValues)[number];
export type OrderStatus = (typeof orderStatus.enumValues)[number];
export type PaymentStatus = (typeof paymentStatus.enumValues)[number];
export type BeatStatus = (typeof beatStatus.enumValues)[number];
export type FileKind = (typeof fileKind.enumValues)[number];
