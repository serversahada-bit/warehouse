import ExcelJS from 'exceljs';
import prisma from '@/lib/db';
import { handle, requireUser } from '@/lib/auth';
import { attachment } from '@/lib/storage';
import { stagedWhere, type StagedFilter } from '@/lib/staged';
import { stampWib, tglJam } from '@/lib/format';
import { ROLES } from '@/lib/access';
import { SOURCES, isSource } from '@/lib/pos';

const MATCH_LABEL: Record<string, string> = { WAITING_AWB: 'Waiting AWB', MATCHED: 'Matched', SKIPPED: 'Skipped' };
const PRINT_LABEL: Record<string, string> = { NOT_PRINTED: 'Not Printed', PRINTED: 'Printed', REPRINTED: 'Reprinted' };

// Export Excel (.xlsx) berdasarkan pilihan (ids) atau filter. Tidak mengubah status cetak.
export const POST = handle(async (req: Request) => {
  await requireUser(ROLES.WH);
  const body = (await req.json()) as { ids?: number[]; filter?: StagedFilter };
  const orders = await prisma.stagedOrder.findMany({
    where: stagedWhere({ ...(body.filter ?? {}), ids: body.ids?.map(Number) }),
    include: { items: true, batch: { select: { kode: true } } },
    orderBy: [{ tanggal: 'asc' }, { id: 'asc' }],
    take: 10000,
  });

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Data Pesanan');
  const cols = [
    ['Order ID', 18], ['Sumber', 12], ['Tanggal', 19], ['Pelanggan', 22], ['No HP', 16], ['SKU / Produk', 40], ['Qty', 6],
    ['Ekspedisi', 12], ['No. Resi', 22], ['Status Pesanan (POS)', 16], ['Status Matching', 15], ['Status Cetak', 13],
    ['Jumlah Cetak', 12], ['First Printed By', 15], ['First Printed At', 19], ['Batch ID', 14], ['Sinkron POS', 12],
  ] as const;
  const header = ws.addRow(cols.map((c) => c[0]));
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.eachCell((c) => (c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4C1D95' } }));
  cols.forEach((c, i) => (ws.getColumn(i + 1).width = c[1]));

  for (const o of orders) {
    ws.addRow([
      o.orderCode,
      isSource(o.source) ? SOURCES[o.source].label : o.source,
      tglJam(o.tanggal),
      o.customerName,
      o.phone ?? '',
      o.items.map((i) => (i.isGift ? `[HADIAH] ${i.productName}` : `${i.sku ?? '-'} ${i.productName}`)).join('\n'),
      o.items.reduce((s, i) => s + i.qty, 0),
      [o.courierName, o.courierService].filter(Boolean).join(' '),
      o.awbNumber ?? o.posTracking ?? '', // resi matched WMS, atau resi yang tercatat di POS
      o.posStatus,
      MATCH_LABEL[o.matchStatus],
      PRINT_LABEL[o.printStatus],
      o.printCount,
      o.firstPrintedBy ?? '',
      o.firstPrintedAt ? tglJam(o.firstPrintedAt) : '',
      o.batch.kode,
      o.syncStatus === 'SYNCED' ? 'OK' : o.syncStatus === 'FAILED' ? 'GAGAL' : '-',
    ]).alignment = { vertical: 'top', wrapText: true };
  }

  const buf = await wb.xlsx.writeBuffer();
  const stamp = stampWib();
  return attachment(buf as ArrayBuffer, `data-pesanan-${stamp}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
});
