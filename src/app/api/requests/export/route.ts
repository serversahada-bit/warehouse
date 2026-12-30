import prisma from '@/lib/db';
import { handle, requireUser } from '@/lib/auth';
import { AKSES } from '@/lib/access';
import { bacaTipe, whereRequest } from '@/lib/filterStok';
import { tglJam } from '@/lib/format';
import { warehouseInfo } from '@/lib/pos';
import { tabelXlsx } from '@/lib/tabelXlsx';

// Export Excel Inbound / Outbound Request: filter & hak lihatnya sama dengan daftar di layar, tanpa batas 300 baris.
export const GET = handle(async (req: Request) => {
  const me = await requireUser(AKSES.REQUEST);
  const sp = new URL(req.url).searchParams;
  const masuk = bacaTipe(sp) === 'INBOUND';
  const [rows, gudang] = await Promise.all([
    prisma.stockRequest.findMany({
      where: whereRequest(sp, me),
      orderBy: { requestedAt: 'desc' },
      include: { requestedBy: { select: { name: true } }, confirmedBy: { select: { name: true } } },
    }),
    warehouseInfo(),
  ]);
  const label = masuk ? 'Inbound' : 'Outbound';
  return tabelXlsx(`${label.toLowerCase()}-request`, `${label} Request`, [
    [`ID ${label} Req`, 22], ['Tanggal Req', 20], ['Status', 20], ['Jenis', 10], ['SKU', 30], ['Nama Barang', 40], ['Qty Request', 13], [masuk ? 'Qty Datang' : 'Qty Keluar', 13],
    ['Stok Sebelum', 14], ['Stok Sesudah', 14], ['Gudang', 22], ['Resi / Nopol', 22], ['Di-request oleh', 20], ['Dikonfirmasi oleh', 20], ['Waktu Konfirmasi', 20],
    ['Catatan', 40], ['Catatan WH', 30], ['Alasan Reject', 30],
  ], rows.map((r) => [
    r.kode, tglJam(r.requestedAt), r.status, r.itemType === 'gift' ? 'Hadiah' : 'Produk', r.productSku, r.productName, r.qtyRequest, r.qtyApproved,
    r.stockBefore, r.stockAfter, gudang.name, r.resiNopol, r.requestedBy.name, r.confirmedBy?.name ?? null, r.confirmedAt && tglJam(r.confirmedAt),
    r.catatan, r.catatanWh, r.rejectReason,
  ]));
});
