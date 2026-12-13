import { loadRootEnv } from './env';
import { getDb, closeDb } from './client';
import { genres, licenseTypes, services, settings } from './schema';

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

console.log('✓ Начальные данные добавлены (жанры, лицензии, услуги, настройки)');
await closeDb();
