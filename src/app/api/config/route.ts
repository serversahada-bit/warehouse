import { handle, ok, requireUser } from '@/lib/auth';
import { ROLES } from '@/lib/access';
import { listWarehouses, posDbName, syncEnabled, warehouseInfo } from '@/lib/pos';

// Info integrasi untuk ditampilkan di UI (gudang aktif, semua gudang POS, database POS, status saklar sinkron)
export const GET = handle(async () => {
  await requireUser(ROLES.KANTOR);
  const [warehouse, warehouses] = await Promise.all([warehouseInfo(), listWarehouses()]);
  return ok({ warehouse, warehouses, posDb: posDbName(), syncEnabled: syncEnabled() });
});
