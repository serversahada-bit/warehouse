import prisma from '@/lib/db';
import { fail, handle, ok, requireUser } from '@/lib/auth';
import { ROLES } from '@/lib/access';
import { resetScan } from '@/lib/scan';

type Ctx = { params: Promise<{ id: string }> };

// Leader membatalkan scan yang salah
export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  const me = await requireUser(ROLES.WH);
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id)) return fail('Pesanan tidak ditemukan.', 404);
  const batal = await prisma.$transaction((tx) => resetScan(tx, id, 'Dibatalkan Leader', me.username));
  return batal ? ok(null, 'Scan dibatalkan.') : fail('Paket ini belum di-scan, atau sudah diambil kurir. Kalau salah tanda, batalkan dulu di Serah Terima Kurir.', 409);
});
