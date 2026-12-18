import prisma from '@/lib/db';
import { handle, ok, requireUser } from '@/lib/auth';
import { ROLES } from '@/lib/access';
import { jumlahBatal } from '@/lib/batal';
import { produkDenganStok } from '@/lib/stok';
import { stagedWhere } from '@/lib/staged';

export const GET = handle(async () => {
  const me = await requireUser(ROLES.KANTOR);
  const leader = me.role === 'ADMIN_WH';
  const own = me.role === 'ADMIN_OPS' ? { requestedById: me.id } : {};

  const [products, byMatch, byPrint, rts, pendingIn, pendingOut, pendingRts, matchedUnprinted, syncFailed, syncFailedMp, total, pesananBatal, pendingOpname] = await Promise.all([
    produkDenganStok({ status: 'active' }),
    prisma.stagedOrder.groupBy({ by: ['matchStatus'], _count: { _all: true } }),
    prisma.stagedOrder.groupBy({ by: ['printStatus'], _count: { _all: true } }),
    prisma.returRts.count(),
    prisma.stockRequest.count({ where: { tipe: 'INBOUND', status: 'PENDING', ...own } }),
    prisma.stockRequest.count({ where: { tipe: 'OUTBOUND', status: 'PENDING', ...own } }),
    prisma.returRts.count({ where: { status: 'PENDING' } }),
    prisma.stagedOrder.count({ where: { matchStatus: 'MATCHED', printStatus: 'NOT_PRINTED' } }),
    prisma.stagedOrder.count({ where: stagedWhere({ syncStatus: 'FAILED', jenis: 'SOSCOM' }) }),
    prisma.stagedOrder.count({ where: stagedWhere({ syncStatus: 'FAILED', jenis: 'MARKETPLACE' }) }),
    prisma.stagedOrder.count(),
    leader ? jumlahBatal() : 0,
    leader ? prisma.stockOpname.count({ where: { status: 'PENDING' } }) : 0,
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
    pesananBatal,
    pendingOpname,
    matchedUnprinted,
    syncFailed, // Soscom
    syncFailedMp, // Marketplace
    stock: products.map((x) => ({ id: x.id, kode: x.product_code, sku: x.sku, nama: x.product_name, tersedia: x.stock, diproses: x.diproses, batal: x.batal, total: x.total, badStock: x.bad_stock })),
  });
});
