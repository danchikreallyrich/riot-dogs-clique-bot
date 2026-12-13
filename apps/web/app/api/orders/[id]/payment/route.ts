import { AppError, submitPayment } from '@rdc/core';
import { readJson, route } from '@/lib/server/http';

/** Артист отправляет чек об оплате. Работает и по ссылке оплаты во внешнем браузере. */
export const POST = route<{ id: string }>(
  async ({ req, params, user, payOrderId }) => {
    if (payOrderId && payOrderId !== params.id) throw new AppError('Ссылка оплаты от другого заказа', 403);
    const body = await readJson<{ receiptFileId?: string; note?: string }>(req);
    if (!body.receiptFileId) throw new AppError('Загрузи чек или скриншот оплаты');
    const { order } = await submitPayment(user!, params.id, body.receiptFileId, body.note);
    return { ok: true, orderStatus: order.status };
  },
  { allowPayToken: true },
);
