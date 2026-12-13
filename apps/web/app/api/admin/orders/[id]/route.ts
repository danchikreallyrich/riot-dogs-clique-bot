import {
  AppError,
  addComment,
  assignEngineer,
  cancelOrder,
  canManage,
  changeStatus,
  confirmPayment,
  deliverResult,
  getOrderView,
  listEngineers,
  rejectPayment,
  setOrderPrice,
  ORDER_STATUS_ORDER,
} from '@rdc/core';
import type { OrderStatus } from '@rdc/db/schema';
import { readJson, route } from '@/lib/server/http';

export const GET = route<{ id: string }>(
  async ({ params, user }) => {
    const view = await getOrderView(user!, params.id);
    const engineers = canManage(user!.role)
      ? (await listEngineers({ onlyActive: false })).map((e) => ({
          id: e.id,
          name: e.name,
          isActive: e.isActive,
          hasAccount: !!e.userId,
          price: view.order.serviceId ? e.prices[view.order.serviceId] ?? null : null,
        }))
      : [];
    return { ...view, engineers };
  },
  { auth: 'staff' },
);

/** Действия команды с заказом. */
export const POST = route<{ id: string }>(
  async ({ req, params, user }) => {
    const b = await readJson<Record<string, any>>(req);
    const actor = user!;
    switch (b.action) {
      case 'confirmPayment':
        await confirmPayment(actor, String(b.paymentId));
        break;
      case 'rejectPayment':
        await rejectPayment(actor, String(b.paymentId), b.reason);
        break;
      case 'assign':
        await assignEngineer(actor, params.id, b.engineerId ? Number(b.engineerId) : null);
        break;
      case 'setPrice':
        await setOrderPrice(actor, params.id, Number(b.amount));
        break;
      case 'setStatus':
        if (!ORDER_STATUS_ORDER.includes(b.status as OrderStatus)) throw new AppError('Неизвестный статус');
        await changeStatus(actor, params.id, b.status as OrderStatus, b.message);
        break;
      case 'deliver':
        await deliverResult(actor, params.id, Array.isArray(b.fileIds) ? b.fileIds : [], b.message);
        break;
      case 'comment':
        await addComment(actor, params.id, String(b.message ?? ''));
        break;
      case 'cancel':
        await cancelOrder(actor, params.id, b.reason);
        break;
      default:
        throw new AppError('Неизвестное действие');
    }
    return { ok: true };
  },
  { auth: 'staff' },
);
