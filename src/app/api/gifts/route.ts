import { handle, ok, requireUser } from '@/lib/auth';
import { listGifts } from '@/lib/pos';

// Daftar hadiah = master hadiah POS (gifts) + stok gudang ini (warehouse_gift_stock).
// Master hadiah (nama, SKU, status) tetap dikelola di POS; WMS mengubah stoknya lewat request/RTS.
export const GET = handle(async (req: Request) => {
  await requireUser();
  const sp = new URL(req.url).searchParams;
  const status = sp.get('status');
  const gifts = await listGifts({
    q: sp.get('q')?.trim() || undefined,
    status: status === 'inactive' || status === 'all' ? status : 'active',
  });
  return ok(gifts);
});
