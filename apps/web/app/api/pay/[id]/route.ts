import { AppError, getPayView } from '@rdc/core';
import { route } from '@/lib/server/http';

/** Данные для страницы оплаты (реквизиты, сумма). */
export const GET = route<{ id: string }>(
  async ({ params, user, payOrderId }) => {
    if (payOrderId && payOrderId !== params.id) throw new AppError('Ссылка оплаты от другого заказа', 403);
    return { order: await getPayView(user!.id, params.id) };
  },
  { allowPayToken: true },
);
