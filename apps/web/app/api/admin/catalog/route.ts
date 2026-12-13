import {
  AppError,
  adminSaveEngineer,
  adminSaveGenre,
  adminSaveService,
  getSettings,
  listEngineers,
  listGenres,
  listLicenseTypes,
  listServices,
} from '@rdc/core';
import { readJson, route } from '@/lib/server/http';

/** Справочники для админки: жанры, лицензии, услуги, звукорежиссёры. */
export const GET = route(
  async () => {
    const [genres, licenseTypes, services, engineers, settings] = await Promise.all([
      listGenres(false),
      listLicenseTypes(),
      listServices({ onlyActive: false }),
      listEngineers({ onlyActive: false }),
      getSettings(),
    ]);
    return { currency: settings.currency, genres, licenseTypes, services, engineers };
  },
  { auth: 'manager' },
);

export const POST = route(
  async ({ req, user }) => {
    const b = await readJson<{ entity: string; id?: number | null; data: Record<string, any> }>(req);
    const id = b.id ? Number(b.id) : null;
    switch (b.entity) {
      case 'service':
        if (!id) throw new AppError('Не указана услуга');
        return { service: await adminSaveService(user!, id, b.data) };
      case 'engineer':
        return { id: await adminSaveEngineer(user!, id, b.data as Parameters<typeof adminSaveEngineer>[2]) };
      case 'genre':
        return { genre: await adminSaveGenre(user!, id, b.data as { name: string; isActive?: boolean }) };
      default:
        throw new AppError('Неизвестный раздел');
    }
  },
  { auth: 'manager' },
);
