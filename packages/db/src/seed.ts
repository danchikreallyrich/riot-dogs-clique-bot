import { loadRootEnv } from './env';
import { getDb, closeDb } from './client';
import { eq } from 'drizzle-orm';
import { engineers, engineerServices, genres, licenseTypes, services, settings, users } from './schema';

/**
 * Начальные данные. Скрипт можно запускать сколько угодно раз:
 * существующие записи не перезаписываются (то, что вы поменяли в админке, сохранится).
 */
loadRootEnv();
const db = getDb();

await db
  .insert(genres)
  .values(
    [
      ['Hyperpop', 'hyperpop'],
      ['Glo', 'glo'],
      ['Drill', 'drill'],
      ['Detroit', 'detroit'],
      ['Trap', 'trap'],
      ['Rage', 'rage'],
      ['Pluggnb', 'pluggnb'],
      ['Jersey', 'jersey'],
    ].map(([name, slug], i) => ({ name, slug, sort: i })),
  )
  .onConflictDoNothing();

await db
  .insert(licenseTypes)
  .values([
    {
      code: 'mp3',
      name: 'MP3 лизинг',
      description: 'MP3 320 kbps без тега. Для релизов и клипов с ограничением по прослушиваниям.',
      delivers: ['mp3'],
      sort: 0,
    },
    {
      code: 'wav',
      name: 'WAV лизинг',
      description: 'WAV + MP3 без тега. Лучшее качество для сведения.',
      delivers: ['mp3', 'wav'],
      sort: 1,
    },
    {
      code: 'stems',
      name: 'Трекауты',
      description: 'Все дорожки бита отдельно (WAV) + MP3 и WAV. Максимум свободы при сведении.',
      delivers: ['mp3', 'wav', 'stems'],
      sort: 2,
    },
    {
      code: 'exclusive',
      name: 'Эксклюзив',
      description: 'Полные права на бит. После покупки бит снимается с продажи.',
      delivers: ['mp3', 'wav', 'stems'],
      isExclusive: true,
      sort: 3,
    },
  ])
  .onConflictDoNothing();

await db
  .insert(services)
  .values([
    {
      code: 'mixing',
      kind: 'mixing',
      name: 'Сведение',
      description: 'Сведение вокала с битом: чистка, тюн, обработка, баланс.',
      basePrice: 0,
      revisionsIncluded: 2,
      needsEngineer: true,
      sort: 0,
    },
    {
      code: 'mastering',
      kind: 'mixing',
      name: 'Мастеринг',
      description: 'Финальная громкость и звучание трека под стриминги.',
      basePrice: 0,
      revisionsIncluded: 2,
      needsEngineer: true,
      sort: 1,
    },
    {
      code: 'mix_master',
      kind: 'mixing',
      name: 'Сведение + мастеринг',
      description: 'Полный цикл: от сырого вокала до готового трека.',
      basePrice: 0,
      revisionsIncluded: 2,
      needsEngineer: true,
      sort: 2,
    },
    {
      code: 'distribution',
      kind: 'distribution',
      name: 'Дистрибуция',
      description: 'Выпуск трека на стриминги: Spotify, Apple Music, Яндекс Музыка, VK Музыка и др.',
      basePrice: 0,
      revisionsIncluded: 0,
      needsEngineer: false,
      sort: 3,
    },
  ])
  .onConflictDoNothing();

await db
  .insert(settings)
  .values([
    { key: 'currency', value: 'RUB' },
    {
      key: 'paymentDetails',
      value: 'Реквизиты для оплаты ещё не заполнены. Админка → Настройки.',
    },
    { key: 'paymentInExternalBrowser', value: true },
    { key: 'supportContact', value: '' },
  ])
  .onConflictDoNothing();

/*
 * Команда по умолчанию. Добавляется один раз — дальше всё меняется в админке → Услуги.
 * Цена 0 = «цену называет команда» (её ставят в заказе).
 */
const [staffSeeded] = await db.select().from(settings).where(eq(settings.key, 'staffSeeded')).limit(1);
if (!staffSeeded) {
  const all = await db.select().from(services);
  const byCode = (codes: string[]) => all.filter((s) => codes.includes(s.code));
  const team = [
    {
      name: 'Coldi',
      telegramUsername: 'coldi_producer',
      bio: 'Сведение и мастеринг',
      services: byCode(['mixing', 'mastering', 'mix_master']),
      sort: 0,
    },
    {
      name: 'Lurkin',
      telegramUsername: 'lurkin',
      bio: 'Дистрибуция и отгрузка релизов',
      services: byCode(['distribution']),
      sort: 1,
    },
  ];
  for (const member of team) {
    const [eng] = await db
      .insert(engineers)
      .values({ name: member.name, telegramUsername: member.telegramUsername, bio: member.bio, sort: member.sort })
      .returning();
    if (member.services.length) {
      await db
        .insert(engineerServices)
        .values(member.services.map((s) => ({ engineerId: eng.id, serviceId: s.id, price: 0 })))
        .onConflictDoNothing();
    }
  }
  await db.insert(settings).values({ key: 'staffSeeded', value: true }).onConflictDoNothing();
  console.log('✓ Команда: @coldi_producer (сведение/мастеринг), @lurkin (дистрибуция)');
}
/*
 * Владельцы по @username. Каждый получает роль «Владелец» один раз — при первом входе в бота
 * (см. claimPendingOwner в users.ts). Уже назначенных повторно не добавляем.
 */
const OWNER_USERNAMES = ['coldi_producer', 'lurkin'];
const readList = async (key: string) => {
  const [row] = await db.select().from(settings).where(eq(settings.key, key)).limit(1);
  return Array.isArray(row?.value) ? (row.value as unknown[]).map((v) => String(v).toLowerCase()) : [];
};
const pendingOwners = await readList('pendingOwnerUsernames');
const claimedOwners = await readList('claimedOwnerUsernames');
const currentOwners = (await db.select({ username: users.username }).from(users).where(eq(users.role, 'owner')))
  .map((u) => u.username?.toLowerCase())
  .filter(Boolean);
const newOwners = OWNER_USERNAMES.filter(
  (u) => !pendingOwners.includes(u) && !claimedOwners.includes(u) && !currentOwners.includes(u),
);
if (newOwners.length) {
  const value = [...pendingOwners, ...newOwners];
  await db
    .insert(settings)
    .values({ key: 'pendingOwnerUsernames', value })
    .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
  console.log(`✓ Станут владельцами при первом входе: ${newOwners.map((u) => '@' + u).join(', ')}`);
}

console.log('✓ Начальные данные добавлены (жанры, лицензии, услуги, настройки)');
await closeDb();
