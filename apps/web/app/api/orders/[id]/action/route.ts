import { AppError, addComment, artistReview, cancelOrder } from '@rdc/core';
import { readJson, route } from '@/lib/server/http';

/** Действия артиста: принять работу / попросить правки / отменить / написать команде. */
export const POST = route<{ id: string }>(async ({ req, params, user }) => {
  const body = await readJson<{ action: string; comment?: string }>(req);
  switch (body.action) {
    case 'accept':
      await artistReview(user!, params.id, 'accept', body.comment);
      break;
    case 'revise':
      await artistReview(user!, params.id, 'revise', body.comment);
      break;
    case 'cancel':
      await cancelOrder(user!, params.id, body.comment);
      break;
    case 'comment':
      await addComment(user!, params.id, body.comment ?? '');
      break;
    default:
      throw new AppError('Неизвестное действие');
  }
  return { ok: true };
});
