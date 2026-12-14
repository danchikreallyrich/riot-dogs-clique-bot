import type { FileRow, User } from '@rdc/db';
import { env } from './env';
import { botApi } from './telegram';
import { getManagers } from './users';
import { readFileBuffer } from './storage';

/**
 * Личные уведомления в Telegram. Отправляются от имени бота,
 * поэтому человек должен хотя бы раз нажать «Старт» в боте.
 */

export type NotifyButton =
  | { text: string; app: string } // открыть страницу мини-приложения, напр. '/orders/123'
  | { text: string; callback: string } // кнопка-действие, которую обрабатывает бот
  | { text: string; url: string }; // обычная ссылка

type Recipient = Pick<User, 'telegramId' | 'isBlocked'>;

function keyboard(buttons?: NotifyButton[][]) {
  if (!buttons?.length) return undefined;
  const rows = buttons
    .map((row) =>
      row
        .map((b) => {
          if ('app' in b) {
            // Кнопки мини-приложения работают только с https-адресом
            return env.webappIsHttps ? { text: b.text, web_app: { url: env.webappUrl + b.app } } : null;
          }
          if ('callback' in b) return { text: b.text, callback_data: b.callback };
          return { text: b.text, url: b.url };
        })
        .filter(Boolean),
    )
    .filter((row) => row.length);
  return rows.length ? { inline_keyboard: rows } : undefined;
}

export async function sendToUser(user: Recipient, html: string, buttons?: NotifyButton[][]): Promise<boolean> {
  // telegramId <= 0 — служебный аккаунт входа из браузера, ему писать некуда
  if (!env.botToken || user.isBlocked || user.telegramId <= 0) return false;
  try {
    await botApi('sendMessage', {
      chat_id: user.telegramId,
      text: html,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      reply_markup: keyboard(buttons),
    });
    return true;
  } catch (err) {
    console.warn(`[notify] не удалось отправить ${user.telegramId}:`, (err as Error).message);
    return false;
  }
}

/** Отправка файла в чат (Telegram принимает от бота файлы до 50 МБ). */
export async function sendFileToUser(
  user: Recipient,
  file: FileRow,
  captionHtml?: string,
  buttons?: NotifyButton[][],
): Promise<boolean> {
  if (!env.botToken || user.isBlocked || user.telegramId <= 0) return false;
  if (file.size > 49 * 1024 * 1024) return false;
  try {
    const buf = await readFileBuffer(file.storageKey);
    const isImage = /^image\/(jpeg|png|webp)$/.test(file.mimeType) && file.size < 10 * 1024 * 1024;
    const form = new FormData();
    form.set('chat_id', String(user.telegramId));
    form.set(isImage ? 'photo' : 'document', new Blob([new Uint8Array(buf)], { type: file.mimeType }), file.originalName);
    if (captionHtml) {
      form.set('caption', captionHtml.slice(0, 1000));
      form.set('parse_mode', 'HTML');
    }
    const kb = keyboard(buttons);
    if (kb) form.set('reply_markup', JSON.stringify(kb));
    await botApi(isImage ? 'sendPhoto' : 'sendDocument', form);
    return true;
  } catch (err) {
    console.warn(`[notify] не удалось отправить файл ${user.telegramId}:`, (err as Error).message);
    return false;
  }
}

export async function notifyManagers(
  html: string,
  buttons?: NotifyButton[][],
  opts: { exceptUserId?: string; file?: FileRow } = {},
): Promise<void> {
  const managers = await getManagers();
  await Promise.allSettled(
    managers
      .filter((m) => m.id !== opts.exceptUserId)
      .map(async (m) => {
        if (opts.file && (await sendFileToUser(m, opts.file, html, buttons))) return;
        await sendToUser(m, html, buttons);
      }),
  );
}

/** Запускает уведомление в фоне — ошибка Telegram не должна ломать заказ. */
export function fireAndForget(promise: Promise<unknown>): void {
  promise.catch((err) => console.warn('[notify]', (err as Error).message));
}
