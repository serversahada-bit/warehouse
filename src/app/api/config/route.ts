import { handle, ok, requireUser } from '@/lib/auth';
import { posDbName, syncEnabled, warehouseInfo } from '@/lib/pos';

// Info integrasi untuk ditampilkan di UI (gudang aktif, database POS, status saklar sinkron)
export const GET = handle(async () => {
  await requireUser();
  return ok({ warehouse: await warehouseInfo(), posDb: posDbName(), syncEnabled: syncEnabled() });
});
