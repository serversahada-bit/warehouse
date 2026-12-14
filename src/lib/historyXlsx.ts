import ExcelJS from 'exceljs';
import { stockHistory, type StockItem } from './pos';
import { tglJam } from './format';

/** File Excel "History Stock" produk/hadiah: riwayat inventory_adjustments POS di gudang ini. */
export async function historyXlsxResponse(item: StockItem): Promise<Response> {
  const rows = await stockHistory(item.itemType, item.id);

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('History Stock');
  const jenis = item.itemType === 'gift' ? 'Hadiah' : 'Produk';
  ws.addRow([`History Stock ${jenis} ${item.name} [${item.sku ?? '-'}]`]).font = { bold: true, size: 13 };
  ws.addRow([`Diunduh: ${tglJam(new Date())}  |  Good stock: ${item.stock}  |  Bad stock: ${item.bad_stock}`]);
  ws.addRow([]);
  const header = ws.addRow(['Waktu', 'Jenis Stok', 'Sebelum', 'Perubahan', 'Sesudah', 'Keterangan', 'Oleh (user POS)']);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4C1D95' } };
  });
  for (const r of rows) {
    ws.addRow([tglJam(r.created_at), r.stock_type, Number(r.quantity_before), Number(r.quantity_change), Number(r.quantity_after), r.reason ?? '', r.created_by_name ?? '']);
  }
  [20, 10, 10, 11, 10, 60, 18].forEach((w, i) => (ws.getColumn(i + 1).width = w));

  const buf = await wb.xlsx.writeBuffer();
  const nama = (item.itemType === 'gift' ? `hadiah-${item.id}` : item.sku ?? String(item.id)).replace(/[^\w-]/g, '_');
  return new Response(buf as ArrayBuffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="history-stock-${nama}.xlsx"`,
    },
  });
}
