import { adminGetBeat, adminSaveBeat, getFile } from '@rdc/core';
import { readJson, route } from '@/lib/server/http';

export const GET = route<{ id: string }>(
  async ({ params }) => {
    const beat = await adminGetBeat(params.id);
    // Имена загруженных файлов — чтобы показать их в форме
    const ids = [beat.coverFileId, beat.previewFileId, beat.mp3FileId, beat.wavFileId, beat.stemsFileId];
    const fileRows = await Promise.all(ids.map((id) => (id ? getFile(id) : null)));
    const files = Object.fromEntries(
      fileRows.filter((f) => !!f).map((f) => [f!.id, { id: f!.id, name: f!.originalName, size: f!.size }]),
    );
    return { beat, files };
  },
  { auth: 'manager' },
);

export const PUT = route<{ id: string }>(
  async ({ req, params, user }) => ({ id: await adminSaveBeat(user!, params.id, await readJson(req)) }),
  { auth: 'manager' },
);
