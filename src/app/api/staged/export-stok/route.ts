import ExcelJS from 'exceljs';
import prisma from '@/lib/db';
import { handle, requireUser } from '@/lib/auth';
import { attachment } from '@/lib/storage';
import { stagedWhere, type StagedFilter } from '@/lib/staged';
import { stampWib } from '@/lib/format';
import { namaHadiah } from '@/lib/types';

// Export Data Stok: total Qty per SKU yang keluar dari pesanan terpilih (ids) atau sesuai filter.
// Hadiah jadi baris sendiri. Pesanan yang di-cancel tidak dihitung.
export const POST = handle(async (req: Request) => {
  await requireUser('batch.operasi');
  const body = (await req.json()) as { ids?: number[]; filter?: StagedFilter };
  const where = { AND: [stagedWhere({ ...(body.filter ?? {}), ids: body.ids?.map(Number) }), { dibatalkanAt: null }] };
  const [items, jumlahPesanan] = await Promise.all([
    prisma.stagedOrderItem.findMany({ where: { order: where }, select: { sku: true, productName: true, isGift: true, qty: true } }),
    prisma.stagedOrder.count({ where }),
  ]);

  const total = new Map<string, { sku: string; nama: string; hadiah: boolean; qty: number }>();
  for (const i of items) {
    const kunci = `${i.isGift ? 'H' : 'P'}:${(i.sku ?? i.productName).trim().toUpperCase()}`;
    const ada = total.get(kunci) ?? { sku: i.sku ?? '-', nama: i.isGift ? namaHadiah(i.productName) : i.productName, hadiah: i.isGift, qty: 0 };
    ada.qty += i.qty;
    total.set(kunci, ada);
  }
  const rows = [...total.values()].sort((a, b) => Number(a.hadiah) - Number(b.hadiah) || a.sku.localeCompare(b.sku));

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Data Stok');
  const cols = [['SKU', 28], ['Nama Barang', 48], ['Jenis', 10], ['Total Qty', 11]] as const;
  const header = ws.addRow(cols.map((c) => c[0]));
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.eachCell((c) => (c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4C1D95' } }));
  cols.forEach((c, i) => (ws.getColumn(i + 1).width = c[1]));
  for (const r of rows) ws.addRow([r.sku, r.nama, r.hadiah ? 'Hadiah' : 'Produk', r.qty]);
  const akhir = ws.addRow(['TOTAL', `${jumlahPesanan} pesanan (tanpa yang di-cancel)`, '', rows.reduce((s, r) => s + r.qty, 0)]);
  akhir.font = { bold: true };

  const buf = await wb.xlsx.writeBuffer();
  return attachment(buf as ArrayBuffer, `data-stok-${stampWib()}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
});
