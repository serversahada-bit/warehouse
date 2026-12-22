import prisma from '@/lib/db';
import { fail, handle, HttpError, ok, requireUser } from '@/lib/auth';
import { kodeItem, nextStockKode } from '@/lib/kode';
import { assertBolehInbound, getStockItem, isItemType } from '@/lib/pos';
import { AKSES, CAN } from '@/lib/access';

const STATUSES = ['PENDING', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED'] as const;

// List Inbound / Outbound Request. Admin OPS (requester) hanya melihat pengajuan miliknya.
// Filter barang: itemType (product | gift) + productId (id produk atau id hadiah).
export const GET = handle(async (req: Request) => {
  const me = await requireUser(AKSES.REQUEST);
  const sp = new URL(req.url).searchParams;
  const tipe = sp.get('tipe') === 'OUTBOUND' ? 'OUTBOUND' : 'INBOUND';
  const status = sp.get('status');
  const productId = Number(sp.get('productId')) || undefined;
  const itemType = sp.get('itemType');

  const rows = await prisma.stockRequest.findMany({
    where: {
      tipe,
      ...(STATUSES.includes(status as (typeof STATUSES)[number]) ? { status: status as (typeof STATUSES)[number] } : {}),
      ...(isItemType(itemType) ? { itemType } : {}),
      ...(productId ? { productId } : {}),
      ...(CAN.approveStock(me) ? {} : { requestedById: me.id }), // tanpa izin Approve: hanya pengajuan sendiri
    },
    orderBy: [{ status: 'asc' }, { requestedAt: 'desc' }],
    take: 300,
    include: { requestedBy: { select: { id: true, name: true, username: true } }, confirmedBy: { select: { name: true, username: true } } },
  });
  return ok(rows);
});

// Admin OPS membuat request: Inbound Stock (barang masuk) / Outbound Stock (barang keluar) untuk produk
// atau hadiah. Stok belum berubah.
export const POST = handle(async (req: Request) => {
  const me = await requireUser('request.buat');
  const body = (await req.json()) as { tipe?: string; itemType?: string; productId?: number; qty?: number; resiNopol?: string; catatan?: string };
  const tipe = body.tipe === 'OUTBOUND' ? 'OUTBOUND' : 'INBOUND';
  const itemType = isItemType(body.itemType) ? body.itemType : 'product';
  const jenis = itemType === 'gift' ? 'Hadiah' : 'Produk';
  const qty = Number(body.qty);
  if (!body.productId) return fail(`${jenis} wajib dipilih.`);
  if (!Number.isInteger(qty) || qty <= 0) return fail('Quantity harus bilangan bulat lebih dari 0.');
  if (tipe === 'OUTBOUND' && !body.catatan?.trim()) return fail('Catatan/tujuan barang keluar wajib diisi.');

  const item = await getStockItem(itemType, Number(body.productId));
  if (!item || item.status !== 'active') return fail(`${jenis} tidak ditemukan / tidak aktif di POS.`, 404);
  if (tipe === 'INBOUND') assertBolehInbound(item);
  if (tipe === 'OUTBOUND' && qty > item.stock) return fail(`Good stock ${item.name} hanya ${item.stock} pcs.`, 409);

  const created = await prisma.$transaction(async (tx) => {
    const kode = await nextStockKode(tx, tipe === 'INBOUND' ? 'IB' : 'OB', kodeItem(item));
    return tx.stockRequest.create({
      data: {
        kode, tipe, itemType, productId: item.id, productSku: (item.sku ?? '-').slice(0, 100), productName: item.name.slice(0, 150), productCode: item.code,
        qtyRequest: qty, resiNopol: body.resiNopol?.trim().slice(0, 100) || null,
        catatan: body.catatan?.trim() || null, requestedById: me.id,
      },
    });
  }).catch((e) => {
    if (e?.code === 'P2002') throw new HttpError(409, 'Request bersamaan terdeteksi, silakan simpan ulang.');
    throw e;
  });

  return ok(created, `${tipe === 'INBOUND' ? 'Inbound' : 'Outbound'} request ${created.kode} terkirim, status PENDING menunggu approval Leader Warehouse.`);
});
