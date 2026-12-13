/** Ошибка, текст которой можно показать пользователю. */
export class AppError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const notFound = (what = 'Не найдено') => new AppError(what, 404);
export const forbidden = (what = 'Нет доступа') => new AppError(what, 403);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);
