import { fail, handle, requireUser } from '@/lib/auth';
import { getStockItem } from '@/lib/pos';
import { historyXlsxResponse } from '@/lib/historyXlsx';

type Ctx = { params: Promise<{ id: string }> };

// Download History Stock hadiah (inventory_adjustments item_type = 'gift') di gudang ini.
export const GET = handle(async (_req: Request, ctx: Ctx) => {
  await requireUser('hadiah');
  const item = await getStockItem('gift', Number((await ctx.params).id));
  if (!item) return fail('Hadiah tidak ditemukan.', 404);
  return historyXlsxResponse(item);
});
