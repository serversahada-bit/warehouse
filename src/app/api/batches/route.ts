import prisma from '@/lib/db';
import { fail, handle, ok, requireUser } from '@/lib/auth';
import { AKSES } from '@/lib/access';
import { SUMBER_BATCH } from '@/lib/batch';
import { WIB_MS, dateOnly } from '@/lib/format';
import { listWarehouses } from '@/lib/pos';
import { filterFromParams } from '@/lib/staged';
import { MARKETPLACE, type Jenis } from '@/lib/types';

// Batch History: satu baris per klik Upload Resi / Generate Label (lihat lib/batch.ts).
// Printed / unprinted dihitung langsung dari status cetak resi pesanannya, sama dengan Data All.
// ?tanggal=YYYY-MM-DD -> hanya batch yang dibuat pada tanggal itu (WIB).
// ?gudang=1,3 -> hanya batch yang berisi pesanan gudang itu, dan hanya pesanan itu yang dihitung.
export const GET = handle(async (req: Request) => {
  await requireUser(AKSES.BATCH);
  const sp = new URL(req.url).searchParams;
  const tanggal = sp.get('tanggal');
  const gudang = filterFromParams(sp).gudang ?? [];
  const mulai = tanggal ? dateOnly(tanggal).getTime() - WIB_MS : null;
  if (Number.isNaN(mulai)) return fail('Tanggal tidak valid.');
  const [batches, warehouses] = await Promise.all([prisma.orderBatch.findMany({
    where: { sumber: { in: [...SUMBER_BATCH] }, orders: { some: gudang.length ? { order: { warehouseId: { in: gudang } } } : {} }, ...(mulai === null ? {} : { createdAt: { gte: new Date(mulai), lt: new Date(mulai + 86400000) } }) },
    orderBy: { createdAt: 'desc' },
    take: 300,
    include: { createdBy: { select: { username: true } }, orders: { select: { order: { select: { printStatus: true, warehouseId: true, source: true } } } } },
  }), listWarehouses()]);
  const nama = new Map(warehouses.map((w) => [w.id, w.name]));
  return ok(
    batches.map((b) => {
      const orders = b.orders.map((x) => x.order).filter((o) => !gudang.length || (o.warehouseId !== null && gudang.includes(o.warehouseId)));
      const unprinted = orders.filter((o) => o.printStatus === 'NOT_PRINTED').length;
      const per = new Map<string, number>();
      for (const o of orders) {
        const g = o.warehouseId ? nama.get(o.warehouseId) ?? `Gudang #${o.warehouseId}` : 'Tanpa gudang';
        per.set(g, (per.get(g) ?? 0) + 1);
      }
      const jenis = new Set<Jenis>(orders.map((o) => (o.source === MARKETPLACE ? 'MARKETPLACE' : 'SOSCOM')));
      return {
        id: b.id, kode: b.kode, sumber: b.sumber, createdAt: b.createdAt, createdBy: b.createdBy?.username ?? '-',
        lastPrintAt: b.lastPrintAt, lastPrintBy: b.lastPrintBy, keterangan: b.keterangan, keteranganAt: b.keteranganAt, keteranganBy: b.keteranganBy,
        total: orders.length, printed: orders.length - unprinted, unprinted, sebagian: orders.length < b.orders.length,
        gudang: [...per].map(([g, jumlah]) => ({ nama: g, jumlah })), jenis: [...jenis].sort().reverse(),
      };
    }),
  );
});
