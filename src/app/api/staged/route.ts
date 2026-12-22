import prisma from '@/lib/db';
import { handle, ok, requireUser } from '@/lib/auth';
import { filterFromParams, serialize, stagedInclude, stagedWhere } from '@/lib/staged';
import { listWarehouses } from '@/lib/pos';
import { AKSES } from '@/lib/access';

// Data Rekap / Data All: daftar pesanan staging dengan filter + ringkasan status. ?ringkasan=wms juga menghitung status Scan / Cancel (Data All).
export const GET = handle(async (req: Request) => {
  await requireUser(AKSES.PESANAN);
  const sp = new URL(req.url).searchParams;
  const filter = filterFromParams(sp);
  const where = stagedWhere(filter);
  const tanpaProses = stagedWhere({ ...filter, proses: null }); // angka yang sama di tab Belum & Sudah diproses
  const page = Math.max(1, Number(sp.get('page')) || 1);
  const size = Math.min(200, Math.max(10, Number(sp.get('size')) || 50));

  const [rows, total, byMatch, byPrint, belum, sudah, belumResi, matchedBelumCetak, warehouses] = await Promise.all([
    prisma.stagedOrder.findMany({ where, include: stagedInclude, orderBy: [{ tanggal: 'desc' }, { id: 'desc' }], skip: (page - 1) * size, take: size }),
    prisma.stagedOrder.count({ where }),
    prisma.stagedOrder.groupBy({ by: ['matchStatus'], where, _count: { _all: true } }),
    prisma.stagedOrder.groupBy({ by: ['printStatus'], where, _count: { _all: true } }),
    prisma.stagedOrder.count({ where: stagedWhere({ ...filter, proses: 'BELUM' }) }),
    prisma.stagedOrder.count({ where: stagedWhere({ ...filter, proses: 'SUDAH' }) }),
    // Yang resinya = Order ID memakai label internal, jadi tidak menunggu PDF
    prisma.stagedOrder.count({ where: { AND: [tanpaProses, { matchStatus: 'WAITING_AWB', OR: [{ posTracking: null }, { NOT: { posTracking: { equals: prisma.stagedOrder.fields.orderCode } } }] }] } }),
    prisma.stagedOrder.count({ where: { AND: [where, { matchStatus: 'MATCHED', printStatus: 'NOT_PRINTED' }] } }),
    listWarehouses(),
  ]);
  const tanpaWms = stagedWhere({ ...filter, wms: null });
  const hitung = (wms: string) => prisma.stagedOrder.count({ where: { AND: [tanpaWms, stagedWhere({ wms })] } });
  const wms = sp.get('ringkasan') === 'wms'
    ? await Promise.all(['BELUM_SCAN', 'SUDAH_SCAN', 'DIAMBIL', 'DIBATALKAN'].map(hitung)).then(([belumScan, sudahScan, diambil, dibatalkan]) => ({ belumScan, sudahScan, diambil, dibatalkan }))
    : undefined;
  const namaGudang = new Map(warehouses.map((w) => [w.id, w.name]));

  const c = (arr: { _count: { _all: number } }[], k: string, key: 'matchStatus' | 'printStatus') =>
    (arr as unknown as Record<string, unknown>[]).filter((x) => x[key] === k).reduce((s, x) => s + (x._count as { _all: number })._all, 0);

  return ok({
    rows: rows.map((o) => ({ ...serialize(o), warehouseName: o.warehouseId ? namaGudang.get(o.warehouseId) ?? `Gudang #${o.warehouseId}` : null })),
    total,
    page,
    size,
    summary: {
      waiting: c(byMatch, 'WAITING_AWB', 'matchStatus'),
      matched: c(byMatch, 'MATCHED', 'matchStatus'),
      skipped: c(byMatch, 'SKIPPED', 'matchStatus'),
      notPrinted: c(byPrint, 'NOT_PRINTED', 'printStatus'),
      printed: c(byPrint, 'PRINTED', 'printStatus'),
      reprinted: c(byPrint, 'REPRINTED', 'printStatus'),
      belum,
      sudah,
      belumResi,
      matchedBelumCetak,
      wms,
    },
  });
});
