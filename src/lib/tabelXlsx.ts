import ExcelJS from 'exceljs';
import { stampWib } from './format';
import { attachment } from './storage';

type Isi = string | number | null;

/** File Excel satu sheet: judul kolom ungu, baris judul dibekukan, dan filter. `kolom` = [judul, lebar]. */
export async function tabelXlsx(nama: string, sheet: string, kolom: readonly (readonly [string, number])[], baris: Isi[][]): Promise<Response> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheet);
  const header = ws.addRow(kolom.map((k) => k[0]));
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.eachCell((c) => (c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4C1D95' } }));
  kolom.forEach((k, i) => (ws.getColumn(i + 1).width = k[1]));
  for (const b of baris) ws.addRow(b);
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: kolom.length } };
  return attachment((await wb.xlsx.writeBuffer()) as ArrayBuffer, `${nama}-${stampWib()}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
