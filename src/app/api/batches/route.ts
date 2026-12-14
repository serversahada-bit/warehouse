import prisma from '@/lib/db';
import { handle, ok, requireUser } from '@/lib/auth';
import { ROLES } from '@/lib/access';

// Batch History: Batch ID, dibuat kapan/oleh siapa, jumlah pesanan, matched, unmatched, printed, unprinted.
// Angka dihitung langsung dari data pesanan yang sama dengan Data All.
export const GET = handle(async () => {
  await requireUser(ROLES.WH);
  const [batches, agg] = await Promise.all([
    prisma.orderBatch.findMany({ orderBy: { createdAt: 'desc' }, take: 300, include: { createdBy: { select: { username: true } } } }),
    prisma.stagedOrder.groupBy({ by: ['batchId', 'matchStatus', 'printStatus'], _count: { _all: true } }),
  ]);
  return ok(
    batches.map((b) => {
      const rows = agg.filter((a) => a.batchId === b.id);
      const sum = (f: (a: (typeof rows)[number]) => boolean) => rows.filter(f).reduce((s, a) => s + a._count._all, 0);
      return {
        id: b.id,
        kode: b.kode,
        sumber: b.sumber,
        createdAt: b.createdAt,
        createdBy: b.createdBy?.username ?? 'otomatis',
        total: sum(() => true),
        matched: sum((a) => a.matchStatus === 'MATCHED'),
        unmatched: sum((a) => a.matchStatus === 'WAITING_AWB'),
        skipped: sum((a) => a.matchStatus === 'SKIPPED'),
        printed: sum((a) => a.printStatus !== 'NOT_PRINTED'),
        unprinted: sum((a) => a.printStatus === 'NOT_PRINTED'),
      };
    }),
  );
});
