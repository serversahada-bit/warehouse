import { handle, ok, requireUser } from '@/lib/auth';
import { ROLES } from '@/lib/access';
import { hapusOpname, putuskanOpname } from '@/lib/opname';

type Ctx = { params: Promise<{ id: string }> };

// Leader: { action: 'APPROVE' | 'REJECT', alasan }
export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireUser(ROLES.WH);
  const { action, alasan } = (await req.json()) as { action?: unknown; alasan?: unknown };
  const kode = await putuskanOpname(Number((await ctx.params).id), action, String(alasan ?? '').trim().slice(0, 500) || null, me);
  return ok(null, action === 'APPROVE' ? `Opname ${kode} disetujui, stok sudah dikoreksi.` : `Opname ${kode} ditolak. Stok tidak berubah, silakan hitung ulang.`);
});

export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  const me = await requireUser(ROLES.SCAN);
  return ok(null, `Opname ${await hapusOpname(Number((await ctx.params).id), me)} dihapus.`);
});
