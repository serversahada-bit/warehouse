import prisma from '@/lib/db';
import { handle, ok, requireUser } from '@/lib/auth';
import { listProducts } from '@/lib/pos';

export const GET = handle(async () => {
  const me = await requireUser();
  const own = me.role === 'ADMIN_OPS' ? { requestedById: me.id } : {};

  const [products, byMatch, byPrint, rts, pendingIn, pendingOut, pendingRts, matchedUnprinted, syncFailed, total] = await Promise.all([
    listProducts({ status: 'active' }),
    prisma.stagedOrder.groupBy({ by: ['matchStatus'], _count: { _all: true } }),
    prisma.stagedOrder.groupBy({ by: ['printStatus'], _count: { _all: true } }),
    prisma.returRts.count(),
    prisma.stockRequest.count({ where: { tipe: 'INBOUND', status: 'PENDING', ...own } }),
    prisma.stockRequest.count({ where: { tipe: 'OUTBOUND', status: 'PENDING', ...own } }),
    prisma.returRts.count({ where: { status: 'PENDING' } }),
    prisma.stagedOrder.count({ where: { matchStatus: 'MATCHED', printStatus: 'NOT_PRINTED' } }),
    prisma.stagedOrder.count({ where: { syncStatus: 'FAILED' } }),
    prisma.stagedOrder.count(),
  ]);
  const m = (k: string) => byMatch.find((b) => b.matchStatus === k)?._count._all ?? 0;
  const p = (k: string) => byPrint.find((b) => b.printStatus === k)?._count._all ?? 0;

  return ok({
    orders: {
      pending: m('WAITING_AWB'), // menunggu resi
      shipping: p('PRINTED') + p('REPRINTED'), // resi sudah dicetak -> siap/keluar gudang
      rts,
      total,
    },
    pendingInbound: pendingIn,
    pendingOutbound: pendingOut,
    pendingRts,
    matchedUnprinted,
    syncFailed,
    stock: products.map((x) => ({ id: x.id, kode: x.product_code, sku: x.sku, nama: x.product_name, goodStock: x.stock, badStock: x.bad_stock })),
  });
});
