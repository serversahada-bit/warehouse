import { handle, ok, requireUser } from '@/lib/auth';
import { generateOrders } from '@/lib/generate';
import { ROLES } from '@/lib/access';

// Generate Order: ambil / segarkan pesanan POS "processing" ke Data Rekap
export const POST = handle(async () => {
  const me = await requireUser(ROLES.RESI_WH);
  const r = await generateOrders(me.id, 'MANUAL');
  const lepas = r.resiDilepas ? ` ${r.resiDilepas} resi dilepas karena pesanan dikembalikan ke processing di POS.` : '';
  const msg = r.baru
    ? `${r.baru} pesanan baru masuk batch ${r.batch?.kode}. ${r.disegarkan} pesanan lama disegarkan.${lepas}`
    : `Tidak ada pesanan Processing / Ready To Ship baru. ${r.disegarkan} pesanan disegarkan${r.statusBerubah ? `, ${r.statusBerubah} status POS berubah` : ''}.${lepas}`;
  return ok(r, msg);
});
