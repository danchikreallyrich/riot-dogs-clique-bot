import { getDb, settings } from '@rdc/db';
import { CURRENCIES } from './labels';
import { AppError } from './errors';

export interface AppSettings {
  /** Валюта цен: RUB, KGS, USD… */
  currency: string;
  /** Реквизиты для ручной оплаты: номер карты/кошелька, банк, получатель. */
  paymentDetails: string;
  /** Открывать страницу оплаты во внешнем браузере (правила Telegram для цифровых товаров). */
  paymentInExternalBrowser: boolean;
  /** Контакт для вопросов, например @manager */
  supportContact: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  currency: 'RUB',
  paymentDetails: '',
  paymentInExternalBrowser: true,
  supportContact: '',
};

export async function getSettings(): Promise<AppSettings> {
  const rows = await getDb().select().from(settings);
  const result: AppSettings = { ...DEFAULT_SETTINGS };
  for (const row of rows) {
    if (row.key in result) (result as unknown as Record<string, unknown>)[row.key] = row.value;
  }
  return result;
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const db = getDb();
  const clean: Partial<AppSettings> = {};
  if (patch.currency !== undefined) {
    if (!CURRENCIES.includes(patch.currency)) throw new AppError('Неизвестная валюта');
    clean.currency = patch.currency;
  }
  if (patch.paymentDetails !== undefined) clean.paymentDetails = String(patch.paymentDetails).slice(0, 2000);
  if (patch.paymentInExternalBrowser !== undefined) clean.paymentInExternalBrowser = !!patch.paymentInExternalBrowser;
  if (patch.supportContact !== undefined) clean.supportContact = String(patch.supportContact).slice(0, 200);

  for (const [key, value] of Object.entries(clean)) {
    await db
      .insert(settings)
      .values({ key, value })
      .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
  }
  return getSettings();
}
