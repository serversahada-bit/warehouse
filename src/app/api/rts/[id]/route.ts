import { handle, ok, requireUser } from '@/lib/auth';
import { ROLES } from '@/lib/access';
import { approveRetur, hapusRetur } from '@/lib/retur';

type Ctx = { params: Promise<{ id: string }> };

// Approval Leader: { items: [{ itemType, productId, good, bad }], catatan }
export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireUser(ROLES.WH);
  const r = await approveRetur(Number((await ctx.params).id) || 0, await req.json(), me);
  return ok(r, `Retur ${r.kode} disetujui, stok sudah masuk.`);
});

export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  const me = await requireUser(ROLES.SCAN);
  return ok(null, `Retur ${await hapusRetur(Number((await ctx.params).id) || 0, me)} dihapus.`);
});
