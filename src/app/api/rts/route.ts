import prisma from '@/lib/db';
import { fail, handle, ok, requireUser } from '@/lib/auth';
import { dateOnly } from '@/lib/format';
import { kodeItem, nextStockKode } from '@/lib/kode';
import { getStockItem, isItemType } from '@/lib/pos';
import { ROLES } from '@/lib/access';

export const GET = handle(async (req: Request) => {
  await requireUser(ROLES.STOCK);
  const sp = new URL(req.url).searchParams;
  const status = sp.get('status');
  const productId = Number(sp.get('productId')) || undefined;
  const itemType = sp.get('itemType');
  const rows = await prisma.returRts.findMany({
    where: {
      ...(status === 'PENDING' || status === 'APPROVED' || status === 'REJECTED' ? { status } : {}),
      ...(isItemType(itemType) ? { itemType } : {}),
      ...(productId ? { productId } : {}),
    },
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
    take: 300,
    include: {
      createdBy: { select: { name: true } },
      confirmedBy: { select: { name: true } },
      stagedOrder: { select: { orderCode: true, customerName: true, courierName: true } },
    },
  });
  return ok(rows);
});

// Tambah Inbound RTS (Leader Warehouse): Produk/Hadiah, No. Resi, Quantity, Tanggal, Keterangan -> PENDING.
// Stok POS baru berubah saat Approval. Resi dicocokkan ke pesanan di Data Rekap (hanya ditautkan, tidak mengubah POS).
export const POST = handle(async (req: Request) => {
  const me = await requireUser(ROLES.WH);
  const body = (await req.json()) as { itemType?: string; productId?: number; qty?: number; tanggal?: string; noResi?: string; keterangan?: string };
  const itemType = isItemType(body.itemType) ? body.itemType : 'product';
  const jenis = itemType === 'gift' ? 'Hadiah' : 'Produk';
  const qty = Number(body.qty);
  if (!body.productId) return fail(`${jenis} wajib dipilih.`);
  if (!Number.isInteger(qty) || qty <= 0) return fail('Quantity harus bilangan bulat lebih dari 0.');
  if (!body.tanggal) return fail('Tanggal wajib diisi.');
  const item = await getStockItem(itemType, Number(body.productId));
  if (!item) return fail(`${jenis} tidak ditemukan di POS.`, 404);
  const noResi = body.noResi?.trim() || null;

  const created = await prisma.$transaction(async (tx) => {
    const order = noResi
      ? await tx.stagedOrder.findFirst({ where: { OR: [{ awbNumber: noResi }, { posTracking: noResi }] }, select: { id: true } })
      : null;
    const kode = await nextStockKode(tx, 'IBRTS', kodeItem(item));
    return tx.returRts.create({
      data: {
        kode, itemType, productId: item.id, productSku: (item.sku ?? '-').slice(0, 100), productName: item.name.slice(0, 150), productCode: item.code,
        qty, noResi, stagedOrderId: order?.id ?? null, tanggal: dateOnly(body.tanggal!),
        keterangan: body.keterangan?.trim() || null, createdById: me.id,
      },
    });
  });

  return ok(created, `Inbound RTS ${created.kode} tersimpan, menunggu Approval.`);
});
