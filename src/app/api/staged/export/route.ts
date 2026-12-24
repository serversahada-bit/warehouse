import ExcelJS from 'exceljs';
import prisma from '@/lib/db';
import { handle, requireUser } from '@/lib/auth';
import { attachment } from '@/lib/storage';
import { stagedInclude, stagedWhere, type StagedFilter } from '@/lib/staged';
import { kodeBatch, labelSumber, namaHadiah, statusWms } from '@/lib/types';
import { stampWib, tglJam } from '@/lib/format';

const MATCH_LABEL: Record<string, string> = { WAITING_AWB: 'Waiting AWB', MATCHED: 'Matched', SKIPPED: 'Skipped' };
const PRINT_LABEL: Record<string, string> = { NOT_PRINTED: 'Not Printed', PRINTED: 'Printed', REPRINTED: 'Reprinted' };

// Export Excel (.xlsx) berdasarkan pilihan (ids) atau filter. Tidak mengubah status cetak.
// tanpaStatusPos (Data All): kolom Status Pesanan (POS) tidak ikut, karena Data All tidak menarik status dari POS,
// dan ditambah kolom rincian SKU Produk n | Qty Produk n.
export const POST = handle(async (req: Request) => {
  await requireUser('batch.operasi');
  const body = (await req.json()) as { ids?: number[]; filter?: StagedFilter; tanpaStatusPos?: boolean };
  const pos = body.tanpaStatusPos !== true;
  const orders = await prisma.stagedOrder.findMany({
    where: stagedWhere({ ...(body.filter ?? {}), ids: body.ids?.map(Number) }),
    include: stagedInclude,
    orderBy: [{ tanggal: 'asc' }, { id: 'asc' }],
    take: 10000,
  });

  // Data All: rincian per item (SKU Produk n | Qty Produk n) setelah kolom terakhir. SKU sama dalam satu pesanan
  // digabung (qty dijumlah); hadiah ikut dengan nama hadiah di kolom SKU dan ditaruh paling akhir.
  const rincian = new Map<number, { sku: string; qty: number }[]>();
  if (!pos) {
    for (const o of orders) {
      const gabung = new Map<string, { sku: string; qty: number; hadiah: boolean }>();
      for (const i of o.items) {
        const kunci = `${i.isGift ? 'H' : 'P'}:${(i.isGift ? i.productName : i.sku ?? i.productName).trim().toUpperCase()}`;
        const ada = gabung.get(kunci) ?? { sku: i.isGift ? namaHadiah(i.productName) : i.sku ?? i.productName, qty: 0, hadiah: i.isGift };
        ada.qty += i.qty;
        gabung.set(kunci, ada);
      }
      rincian.set(o.id, [...gabung.values()].sort((a, b) => Number(a.hadiah) - Number(b.hadiah)));
    }
  }
  const maksItem = Math.max(0, ...[...rincian.values()].map((r) => r.length));

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Data Pesanan');
  const cols: [string, number][] = [
    ['Order ID', 18], ['Sumber', 24], ['Tanggal', 19], ['Pelanggan', 22], ['No HP', 16], ['SKU / Produk', 40], ['Qty', 6],
    ['Ekspedisi', 12], ['No. Resi', 22], ...(pos ? [['Status Pesanan (POS)', 16] as [string, number]] : []), ['Status WMS', 14], ['Status Matching', 15], ['Status Cetak', 13],
    ['Jumlah Cetak', 12], ['First Printed By', 15], ['First Printed At', 19], ['Batch ID', 14], ['Alasan Cancel', 30],
    ...Array.from({ length: maksItem }, (_, n): [string, number][] => [[`SKU Produk ${n + 1}`, 18], [`Qty Produk ${n + 1}`, 8]]).flat(),
  ];
  const header = ws.addRow(cols.map((c) => c[0]));
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.eachCell((c) => (c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4C1D95' } }));
  cols.forEach((c, i) => (ws.getColumn(i + 1).width = c[1]));

  for (const o of orders) {
    ws.addRow([
      o.orderCode,
      labelSumber(o),
      tglJam(o.tanggal),
      o.customerName,
      o.phone ?? '',
      o.items.map((i) => (i.isGift ? `[HADIAH] ${i.productName}` : `${i.sku ?? '-'} ${i.productName}`)).join('\n'),
      o.items.reduce((s, i) => s + i.qty, 0),
      [o.courierName, o.courierService].filter(Boolean).join(' '),
      o.awbNumber ?? o.posTracking ?? '', // resi matched WMS, atau resi yang tercatat di POS
      ...(pos ? [o.posStatus] : []),
      statusWms(o),
      MATCH_LABEL[o.matchStatus],
      PRINT_LABEL[o.printStatus],
      o.printCount,
      o.firstPrintedBy ?? '',
      o.firstPrintedAt ? tglJam(o.firstPrintedAt) : '',
      kodeBatch(o),
      o.dibatalkanAt ? `${o.alasanBatal ?? ''} (${o.dibatalkanBy ?? '-'}, ${tglJam(o.dibatalkanAt)})` : '',
      ...(rincian.get(o.id) ?? []).flatMap((r) => [r.sku, r.qty]),
    ]).alignment = { vertical: 'top', wrapText: true };
  }

  const buf = await wb.xlsx.writeBuffer();
  const stamp = stampWib();
  return attachment(buf as ArrayBuffer, `data-pesanan-${stamp}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
});
