import { getSettings, listEngineers, listServices } from '@rdc/core';
import { route } from '@/lib/server/http';

/** Услуги и звукорежиссёры с ценами — для форм заказа. */
export const GET = route(
  async () => {
    const [services, engineers, settings] = await Promise.all([listServices(), listEngineers(), getSettings()]);
    return {
      currency: settings.currency,
      services,
      engineers: engineers.map((e) => ({
        id: e.id,
        name: e.name,
        bio: e.bio,
        avatarUrl: e.avatarUrl,
        prices: e.prices,
      })),
    };
  },
  { auth: 'none' },
);
