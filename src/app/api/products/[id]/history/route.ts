import { fail, handle, requireUser } from '@/lib/auth';
import { ROLES } from '@/lib/access';
import { getStockItem } from '@/lib/pos';
import { historyXlsxResponse } from '@/lib/historyXlsx';

type Ctx = { params: Promise<{ id: string }> };

// Download History Stock: riwayat stok POS (inventory_adjustments) untuk produk di gudang ini.
// Berisi penyesuaian dari WMS ([WMS kode]) maupun yang dilakukan langsung di POS.
export const GET = handle(async (_req: Request, ctx: Ctx) => {
  await requireUser(ROLES.KANTOR);
  const item = await getStockItem('product', Number((await ctx.params).id));
  if (!item) return fail('Produk tidak ditemukan.', 404);
  return historyXlsxResponse(item);
});
