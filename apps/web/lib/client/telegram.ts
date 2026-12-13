'use client';

/** Минимальное описание Telegram WebApp API, которое мы используем. */
export interface TelegramWebApp {
  initData: string;
  version: string;
  platform: string;
  ready(): void;
  expand(): void;
  close(): void;
  setHeaderColor?(color: string): void;
  setBackgroundColor?(color: string): void;
  setBottomBarColor?(color: string): void;
  isVersionAtLeast?(version: string): boolean;
  openLink(url: string, options?: { try_instant_view?: boolean }): void;
  openTelegramLink(url: string): void;
  downloadFile?(params: { url: string; file_name: string }, callback?: (accepted: boolean) => void): void;
  showAlert?(message: string): void;
  BackButton: { show(): void; hide(): void; onClick(cb: () => void): void; offClick(cb: () => void): void };
  HapticFeedback?: {
    impactOccurred(style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft'): void;
    notificationOccurred(type: 'error' | 'success' | 'warning'): void;
    selectionChanged(): void;
  };
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

export function tg(): TelegramWebApp | null {
  if (typeof window === 'undefined') return null;
  return window.Telegram?.WebApp ?? null;
}

/** Открыто ли внутри Telegram (есть подписанные данные пользователя). */
export function inTelegram(): boolean {
  return !!tg()?.initData;
}

export function haptic(kind: 'light' | 'success' | 'error' | 'select' = 'light') {
  const h = tg()?.HapticFeedback;
  if (!h) return;
  try {
    if (kind === 'success' || kind === 'error') h.notificationOccurred(kind);
    else if (kind === 'select') h.selectionChanged();
    else h.impactOccurred('light');
  } catch {
    /* старые версии Telegram */
  }
}

/** Открыть ссылку во внешнем браузере (внутри Telegram) или в новой вкладке. */
export function openExternal(url: string) {
  const abs = new URL(url, window.location.origin).toString();
  const app = tg();
  if (app?.initData) app.openLink(abs);
  else window.open(abs, '_blank', 'noopener');
}

/** Скачать файл: в Telegram — через встроенное скачивание, иначе обычной ссылкой. */
export function downloadFile(url: string, fileName: string) {
  const abs = new URL(url, window.location.origin).toString();
  const app = tg();
  if (app?.initData && app.downloadFile && app.isVersionAtLeast?.('8.0')) {
    try {
      app.downloadFile({ url: abs, file_name: fileName });
      return;
    } catch {
      /* пробуем запасной способ */
    }
  }
  if (app?.initData) {
    app.openLink(abs);
    return;
  }
  const a = document.createElement('a');
  a.href = abs;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
