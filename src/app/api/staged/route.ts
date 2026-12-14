import prisma from '@/lib/db';
import { handle, ok, requireUser } from '@/lib/auth';
import { filterFromParams, serialize, stagedInclude, stagedWhere } from '@/lib/staged';
import { ROLES } from '@/lib/access';

// Data Rekap / Data All: daftar pesanan staging dengan filter + ringkasan status
export const GET = handle(async (req: Request) => {
  await requireUser(ROLES.RESI_WH);
  const sp = new URL(req.url).searchParams;
  const where = stagedWhere(filterFromParams(sp));
  const page = Math.max(1, Number(sp.get('page')) || 1);
  const size = Math.min(200, Math.max(10, Number(sp.get('size')) || 50));

  const [rows, total, byMatch, byPrint, syncFailed] = await Promise.all([
    prisma.stagedOrder.findMany({ where, include: stagedInclude, orderBy: [{ tanggal: 'desc' }, { id: 'desc' }], skip: (page - 1) * size, take: size }),
    prisma.stagedOrder.count({ where }),
    prisma.stagedOrder.groupBy({ by: ['matchStatus'], where, _count: { _all: true } }),
    prisma.stagedOrder.groupBy({ by: ['printStatus'], where, _count: { _all: true } }),
    prisma.stagedOrder.count({ where: { ...where, syncStatus: 'FAILED' } }),
  ]);

  const c = (arr: { _count: { _all: number } }[], k: string, key: 'matchStatus' | 'printStatus') =>
    (arr as unknown as Record<string, unknown>[]).filter((x) => x[key] === k).reduce((s, x) => s + (x._count as { _all: number })._all, 0);

  return ok({
    rows: rows.map(serialize),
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
      syncFailed,
    },
  });
});
