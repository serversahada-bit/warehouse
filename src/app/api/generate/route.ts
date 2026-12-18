import { fail, handle, ok, requireUser } from '@/lib/auth';
import { generateOrders } from '@/lib/generate';
import { listWarehouses } from '@/lib/pos';
import { ROLES } from '@/lib/access';
import { isJenis } from '@/lib/types';

// Generate Order: ambil / segarkan pesanan POS "ready_to_ship" ke Data Rekap.
// Body { warehouseIds, jenis } = gudang POS yang dicentang (tanpa itu: gudang utama WMS) dan SOSCOM / MARKETPLACE (tanpa itu: keduanya).
export const POST = handle(async (req: Request) => {
  await requireUser(ROLES.RESI_WH);
  const body = (await req.json().catch(() => null)) as { warehouseIds?: unknown; jenis?: unknown } | null;
  let ids: number[] | undefined;
  if (body?.warehouseIds !== undefined) {
    if (!Array.isArray(body.warehouseIds) || !body.warehouseIds.length) return fail('Pilih minimal satu gudang.');
    ids = [...new Set(body.warehouseIds.map(Number))];
    const valid = new Set((await listWarehouses()).map((w) => w.id));
    if (ids.some((id) => !valid.has(id))) return fail('Gudang tidak ditemukan di POS. Muat ulang halaman lalu pilih lagi.');
  }
  const r = await generateOrders(ids, isJenis(body?.jenis) ? body.jenis : undefined);
  const lepas = r.resiDilepas ? ` ${r.resiDilepas} resi dilepas karena pesanan dikembalikan ke processing di POS (keluar dari daftar sampai Ready To Ship lagi).` : '';
  const msg = r.baru
    ? `${r.baru} pesanan baru ditarik dari POS. ${r.disegarkan} pesanan lama disegarkan.${lepas}`
    : `Tidak ada pesanan Ready To Ship baru. ${r.disegarkan} pesanan disegarkan${r.statusBerubah ? `, ${r.statusBerubah} status POS berubah` : ''}.${lepas}`;
  return ok(r, msg);
});
