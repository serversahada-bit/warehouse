import prisma from '@/lib/db';
import { handle, HttpError, ok, requireUser } from '@/lib/auth';
import { AKSES, CAN, punya, punyaSalah } from '@/lib/access';
import { jumlahBatal } from '@/lib/batal';
import { jumlahMenungguKurir } from '@/lib/serahTerima';
import { produkDenganStok } from '@/lib/stok';

// Dashboard, dan angka di menu sidebar (?ringkas=1, untuk semua user). Tiap angka hanya dihitung kalau user punya menunya.
export const GET = handle(async (req: Request) => {
  const me = await requireUser();
  const ringkas = new URL(req.url).searchParams.get('ringkas') === '1';
  if (!ringkas && !punya(me, 'dashboard')) throw new HttpError(403, 'Anda tidak punya akses untuk aksi ini.');
  const own = CAN.approveStock(me) ? {} : { requestedById: me.id }; // tanpa izin Approve: hanya pengajuan sendiri
  const request = punyaSalah(me, AKSES.REQUEST);
  const nol = Promise.resolve(0);

  const [pendingIn, pendingOut, pendingRts, pesananBatal, pendingOpname, matchedUnprinted, menungguKurir] = await Promise.all([
    request ? prisma.stockRequest.count({ where: { tipe: 'INBOUND', status: 'PENDING', ...own } }) : nol,
    request ? prisma.stockRequest.count({ where: { tipe: 'OUTBOUND', status: 'PENDING', ...own } }) : nol,
    punya(me, 'inboundrts') ? prisma.returRts.count({ where: { status: 'PENDING' } }) : nol,
    punya(me, 'pesananbatal') ? jumlahBatal() : nol,
    CAN.approveOpname(me) ? prisma.stockOpname.count({ where: { status: 'PENDING' } }) : nol,
    prisma.stagedOrder.count({ where: { matchStatus: 'MATCHED', printStatus: 'NOT_PRINTED', dibatalkanAt: null } }),
    punya(me, 'serahterima') ? jumlahMenungguKurir() : nol,
  ]);
  const angka = { pendingInbound: pendingIn, pendingOutbound: pendingOut, pendingRts, pesananBatal, pendingOpname, matchedUnprinted, menungguKurir };
  if (ringkas) return ok(angka);

  const [products, byMatch, byPrint, rts, total] = await Promise.all([
    produkDenganStok({ status: 'active' }),
    prisma.stagedOrder.groupBy({ by: ['matchStatus'], _count: { _all: true } }),
    prisma.stagedOrder.groupBy({ by: ['printStatus'], _count: { _all: true } }),
    prisma.returRts.count(),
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
    ...angka,
    stock: products.map((x) => ({ id: x.id, kode: x.product_code, sku: x.sku, nama: x.product_name, tersedia: x.stock, diproses: x.diproses, batal: x.batal, total: x.total, badStock: x.bad_stock })),
  });
});
