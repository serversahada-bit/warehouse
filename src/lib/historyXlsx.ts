import ExcelJS from 'exceljs';
import { stockHistory, stockOutByOrders, type StockItem } from './pos';
import { tglJam } from './format';

/**
 * File Excel "History Stock" produk/hadiah di gudang ini, terbaru di atas:
 * inventory_adjustments POS (inbound, outbound, retur, alokasi, ...) + stok keluar karena pesanan.
 */
export async function historyXlsxResponse(item: StockItem): Promise<Response> {
  const [adj, pesanan] = await Promise.all([stockHistory(item.itemType, item.id), stockOutByOrders(item.itemType, item.id)]);
  const keluarPesanan = pesanan.reduce((n, p) => n + p.qty, 0);

  const baris = [
    ...adj.map((r) => ({
      waktu: r.created_at, jenis: 'Penyesuaian', stok: r.stock_type, ubah: Number(r.quantity_change), sebelum: Number(r.quantity_before), sesudah: Number(r.quantity_after),
      order: '', resi: '', status: '', ket: r.reason ?? '', oleh: r.created_by_name ?? '',
    })),
    ...pesanan.map((p) => ({
      waktu: p.created_at, jenis: 'Pesanan', stok: 'good', ubah: -p.qty, sebelum: null, sesudah: null,
      order: p.order_code, resi: p.tracking_number ?? '', status: p.order_status, ket: p.sumber, oleh: '',
    })),
  ].reverse().sort((a, b) => b.waktu.getTime() - a.waktu.getTime()); // dibalik dulu: di detik yang sama, yang terakhir dicatat tetap paling atas

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('History Stock');
  const jenis = item.itemType === 'gift' ? 'Hadiah' : 'Produk';
  ws.addRow([`History Stock ${jenis} ${item.name} [${item.sku ?? '-'}]`]).font = { bold: true, size: 13 };
  ws.addRow([`Diunduh: ${tglJam(new Date())}  |  Good stock: ${item.stock}  |  Bad stock: ${item.bad_stock}  |  Keluar lewat pesanan: ${keluarPesanan} pcs (${pesanan.length} pesanan)`]);
  ws.addRow(['Pesanan batal ikut terhitung karena POS tidak mengembalikan stoknya. Stok yang diubah langsung di menu Stok POS dan pesanan yang dihapus tidak punya riwayat, jadi jumlah di sini bisa berbeda dengan stok sekarang.']).font = { italic: true, color: { argb: 'FF6B7280' } };
  const header = ws.addRow(['Waktu', 'Jenis', 'Stok', 'Masuk', 'Keluar', 'Sebelum', 'Sesudah', 'Order ID', 'No. Resi', 'Status pesanan', 'Keterangan', 'Oleh (user POS)']);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4C1D95' } };
  });
  for (const b of baris) {
    ws.addRow([tglJam(b.waktu), b.jenis, b.stok, b.ubah > 0 ? b.ubah : null, b.ubah < 0 ? -b.ubah : null, b.sebelum, b.sesudah, b.order, b.resi, b.status, b.ket, b.oleh]);
  }
  [20, 13, 8, 9, 9, 10, 10, 17, 22, 15, 60, 18].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  ws.views = [{ state: 'frozen', ySplit: header.number }];
  ws.autoFilter = { from: { row: header.number, column: 1 }, to: { row: header.number, column: 12 } };

  const buf = await wb.xlsx.writeBuffer();
  const nama = (item.itemType === 'gift' ? `hadiah-${item.id}` : item.sku ?? String(item.id)).replace(/[^\w-]/g, '_');
  return new Response(buf as ArrayBuffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="history-stock-${nama}.xlsx"`,
    },
  });
}
