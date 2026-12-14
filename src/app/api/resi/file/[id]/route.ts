import prisma from '@/lib/db';
import { fail, handle, requireUser } from '@/lib/auth';
import { attachment, loadFile } from '@/lib/storage';
import { ROLES } from '@/lib/access';

type Ctx = { params: Promise<{ id: string }> };

// Download Resi individual (attachment, tidak membuka preview). Tidak mengubah status cetak.
export const GET = handle(async (_req: Request, ctx: Ctx) => {
  await requireUser(ROLES.RESI_WH);
  const f = await prisma.resiFile.findUnique({ where: { id: Number((await ctx.params).id) }, include: { order: { select: { orderCode: true } } } });
  if (!f) return fail('File resi tidak ditemukan.', 404);
  try {
    return attachment(await loadFile(f.filePath), `resi-${f.order.orderCode}-${f.awbNumber}.pdf`, 'application/pdf');
  } catch {
    return fail('File resi tidak ada di penyimpanan server.', 404);
  }
});
