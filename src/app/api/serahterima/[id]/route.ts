import { fail, handle, ok, requireUser } from '@/lib/auth';
import { ROLES } from '@/lib/access';
import { batalDiambil } from '@/lib/serahTerima';

type Ctx = { params: Promise<{ id: string }> };

// Leader membatalkan tanda Diambil Kurir
export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  const me = await requireUser(ROLES.WH);
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id)) return fail('Paket tidak ditemukan.', 404);
  return (await batalDiambil(id, me.username)) ? ok(null, 'Paket kembali ke Menunggu Kurir.') : fail('Paket ini belum ditandai Diambil Kurir.', 409);
});
