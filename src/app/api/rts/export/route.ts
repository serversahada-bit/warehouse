import prisma from '@/lib/db';
import { handle, requireUser } from '@/lib/auth';
import { whereRetur } from '@/lib/filterStok';
import { tgl, tglJam } from '@/lib/format';
import { returInclude } from '@/lib/retur';
import { tabelXlsx } from '@/lib/tabelXlsx';

// Export Excel Inbound RTS: filter sama dengan daftar di layar, tanpa batas 300 paket. Satu baris = satu barang, data paketnya diulang.
export const GET = handle(async (req: Request) => {
  await requireUser('inboundrts');
  const rows = await prisma.returRts.findMany({ where: whereRetur(new URL(req.url).searchParams), orderBy: { id: 'desc' }, include: returInclude });
  return tabelXlsx('inbound-rts', 'Inbound RTS', [
    ['ID Retur', 20], ['Tanggal RTS', 14], ['Status', 12], ['Metode', 10], ['Order ID', 18], ['No. Resi', 24], ['Penerima', 26], ['Ekspedisi', 18],
    ['Jenis', 10], ['SKU', 30], ['Nama Barang', 40], ['Isi Paket', 11], ['Good', 9], ['Bad', 9], ['Kurang', 9],
    ['Di-input oleh', 20], ['Waktu Input', 20], ['Disetujui oleh', 20], ['Waktu Disetujui', 20], ['Keterangan', 40], ['Catatan Leader', 40],
  ], rows.flatMap((r) => r.items.map((i) => [
    r.kode, tgl(r.tanggal), r.status, r.metode, r.orderCode, r.noResi, r.customerName, r.courierName,
    i.itemType === 'gift' ? 'Hadiah' : 'Produk', i.productSku, i.productName, i.qty, i.qtyGood, i.qtyBad, i.qty - i.qtyGood - i.qtyBad,
    r.createdBy.name, tglJam(r.createdAt), r.confirmedBy?.name ?? null, r.confirmedAt && tglJam(r.confirmedAt), r.keterangan, r.catatanWh,
  ])));
});
