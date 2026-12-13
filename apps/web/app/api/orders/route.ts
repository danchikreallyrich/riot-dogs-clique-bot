import { AppError, createBeatOrder, createDistributionOrder, createMixingOrder, listMyOrders } from '@rdc/core';
import { readJson, route } from '@/lib/server/http';

export const GET = route(async ({ user }) => ({ orders: await listMyOrders(user!.id) }));

/** Создание заказа любого типа. */
export const POST = route(async ({ req, user }) => {
  const body = await readJson<Record<string, any>>(req);
  switch (body.type) {
    case 'beat':
      return { order: await createBeatOrder(user!, { beatId: body.beatId, licenseTypeId: Number(body.licenseTypeId), comment: body.comment }) };
    case 'mixing':
      return {
        order: await createMixingOrder(user!, {
          serviceId: Number(body.serviceId),
          engineerId: body.engineerId ? Number(body.engineerId) : null,
          projectFileIds: Array.isArray(body.projectFileIds) ? body.projectFileIds : [],
          projectLink: body.projectLink,
          trackTitle: body.trackTitle,
          references: body.references,
          comment: body.comment,
        }),
      };
    case 'distribution':
      return {
        order: await createDistributionOrder(user!, {
          release: body.release,
          trackFileId: body.trackFileId,
          coverFileId: body.coverFileId,
          comment: body.comment,
        }),
      };
    default:
      throw new AppError('Неизвестный тип заказа');
  }
});
