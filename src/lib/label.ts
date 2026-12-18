// Label resi siap cetak (A6): resi asli di atas, di bawahnya daftar produk + jumlah, waktu cetak, no. resi,
// dan pita peringatan. Ukuran & aturannya disamakan dengan Resi Matcher A6 di ff-backend-main
// (modules/resi_engine.py: export_pdf_a6_style_produk), dengan dua perbedaan:
//  - resi ditempel sebagai vektor (bukan gambar), jadi barcode tetap tajam;
//  - daftar panjang tidak pernah dipotong diam-diam: font mengecil dulu, lalu panel produk meninggi.

import { PDFDocument, StandardFonts, degrees, rgb, type PDFEmbeddedPage, type PDFFont, type PDFPage } from 'pdf-lib';
import { getDocumentProxy, getResolvedPDFJS } from 'unpdf';
import { tglJam } from './format';

export const MM = 72 / 25.4;
export const PAGE_W = 105 * MM;
export const PAGE_H = 148 * MM;
export const MARGIN = 3 * MM;
export const BORDER_GAP = 1.5 * MM;
const PANEL_H = 32 * MM; // tinggi panel produk normal
const RESI_MIN_H = 60 * MM; // resi tidak boleh lebih pendek dari ini walau daftar produk panjang
const BANNER_H = 6 * MM;
const PANEL_W = PAGE_W - 2 * MARGIN;
const QTY_COL_W = 22 * MM;
const NAME_GAP = 3 * MM;
const QTY_RIGHT_PAD = 3 * MM;
const LINE_H = { max: 3.6 * MM, min: 2.2 * MM };
const FONT_SIZE = { max: 7, min: 5.5 };
const CROP_PAD = 6;
const BANNER_TEXT = 'MOHON JANGAN DITERIMA JIKA PAKET RUSAK';

export type LabelItem = { sku: string | null; productName: string; qty: number; isGift: boolean };
export type LabelRow = { nama: string; qty: number };

export const normSku = (s: string | null) => (s ?? '').replace(/\s+/g, '').toUpperCase();
export const isBox = (sku: string) => /CBHB|CBGM|BOX|KARDUS/.test(sku);

/**
 * Baris "Produk / Jumlah". SKU yang sama dijumlahkan, termasuk hadiah yang barangnya sama dengan produk (3 beli + 1 bonus = 4 pcs).
 * Urutan: box, barang, hadiah. `produk` = master produk POS (SKU -> nama), penentu mana barang dan mana hadiah.
 */
export function labelRows(items: LabelItem[], produk: Map<string, string>): LabelRow[] {
  const rows = new Map<string, LabelRow & { urut: number }>();
  for (const it of items) {
    const sku = normSku(it.sku);
    const master = produk.get(sku);
    const barang = !!master || !it.isGift;
    const nama = (master ?? it.productName).trim();
    const key = sku || nama.toUpperCase();
    const row = rows.get(key);
    if (row) row.qty += it.qty;
    else rows.set(key, { nama: `${barang ? nama.toUpperCase() : nama}${it.sku?.trim() ? ` [${it.sku.trim()}]` : ''}`, qty: it.qty, urut: isBox(sku) ? 0 : barang ? 1 : 2 });
  }
  return [...rows.values()].sort((a, b) => a.urut - b.urut).map(({ nama, qty }) => ({ nama, qty }));
}

/** SKU -> nama dari master produk POS, untuk labelRows. */
export const produkMap = (products: { sku: string | null; product_name: string }[]) =>
  new Map(products.filter((p) => p.sku).map((p) => [normSku(p.sku), p.product_name]));

type Box = { left: number; bottom: number; right: number; top: number };
type Matrix = [number, number, number, number, number, number];
const mul = (m: Matrix, n: ArrayLike<number>): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

/** Area halaman yang benar-benar berisi (teks, garis, gambar), supaya ruang kosong di sekitar resi terpotong. */
async function contentBox(pdf: Awaited<ReturnType<typeof getDocumentProxy>>, index: number, page: Box): Promise<Box> {
  const { OPS } = await getResolvedPDFJS();
  const p = await pdf.getPage(index + 1);
  const b: Box = { left: Infinity, bottom: Infinity, right: -Infinity, top: -Infinity };
  const add = (m: Matrix, x: number, y: number) => {
    const px = m[0] * x + m[2] * y + m[4];
    const py = m[1] * x + m[3] * y + m[5];
    b.left = Math.min(b.left, px); b.right = Math.max(b.right, px);
    b.bottom = Math.min(b.bottom, py); b.top = Math.max(b.top, py);
  };
  const addRect = (m: Matrix, r: ArrayLike<number>) => {
    for (const x of [r[0], r[2]]) for (const y of [r[1], r[3]]) add(m, x, y);
  };

  for (const it of (await p.getTextContent()).items) {
    if (!('str' in it) || !it.str.trim()) continue;
    const [a, bb, c, d, e, f] = it.transform as Matrix;
    const w = Math.hypot(a, bb) || 1;
    const h = Math.hypot(c, d) || 1;
    addRect([a / w, bb / w, c / h, d / h, e, f], [0, -0.25 * h, it.width, h]);
  }

  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  let putih = false; // isian putih (latar halaman) tidak dihitung sebagai konten
  const stack: [Matrix, boolean][] = [];
  const images = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintSolidColorImageMask]);
  const fills = new Set([OPS.fill, OPS.eoFill]);
  // Operator gambar yang posisinya tidak dihitung di sini -> jangan potong apa pun
  const lain = new Set([OPS.shadingFill, OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObjectRepeat, OPS.paintImageMaskXObjectGroup, OPS.paintInlineImageXObjectGroup]);
  const { fnArray, argsArray } = await p.getOperatorList();
  for (let i = 0; i < fnArray.length; i++) {
    const op = fnArray[i];
    const args = argsArray[i];
    if (lain.has(op)) return page;
    if (op === OPS.save || op === OPS.paintFormXObjectBegin) stack.push([ctm, putih]);
    if (op === OPS.restore || op === OPS.paintFormXObjectEnd) [ctm, putih] = stack.pop() ?? [ctm, putih];
    else if (op === OPS.transform) ctm = mul(ctm, args);
    else if (op === OPS.paintFormXObjectBegin && args?.[0]) ctm = mul(ctm, args[0]);
    else if (op === OPS.setFillRGBColor) putih = String(args[0]).toLowerCase() === '#ffffff';
    else if (images.has(op)) addRect(ctm, [0, 0, 1, 1]);
    else if (op === OPS.constructPath && args[0] !== OPS.endPath && args[2] && !(putih && fills.has(args[0]))) addRect(ctm, args[2]);
  }

  const r: Box = {
    left: Math.max(page.left, b.left - CROP_PAD), bottom: Math.max(page.bottom, b.bottom - CROP_PAD),
    right: Math.min(page.right, b.right + CROP_PAD), top: Math.min(page.top, b.top + CROP_PAD),
  };
  return r.right - r.left > 20 && r.top - r.bottom > 20 ? r : page;
}

/** Font standar PDF hanya mengenal huruf Latin: karakter lain (emoji dll.) diganti supaya label tetap jadi. */
export function bersihkan(font: PDFFont, s: string): string {
  return [...s.replace(/\s+/g, ' ').trim()].map((ch) => {
    try {
      font.encodeText(ch);
      return ch;
    } catch {
      return '?';
    }
  }).join('');
}

/** Lebar teks seperti yang digambar: pdf-lib menghitung kerning di widthOfTextAtSize, tapi tidak memakainya saat menggambar. */
export const lebar = (font: PDFFont, s: string, size: number) => [...s].reduce((w, ch) => w + font.widthOfTextAtSize(ch, size), 0);

export function wrap(font: PDFFont, text: string, size: number, maxW: number): string[] {
  const muat = (s: string) => lebar(font, s, size) <= maxW;
  const lines: string[] = [];
  let cur = '';
  for (const word of text.split(' ')) {
    const test = cur ? `${cur} ${word}` : word;
    if (muat(test)) {
      cur = test;
      continue;
    }
    if (cur) lines.push(cur);
    cur = '';
    for (const ch of word) {
      if (muat(cur + ch)) cur += ch;
      else {
        lines.push(cur);
        cur = ch;
      }
    }
  }
  if (cur || !lines.length) lines.push(cur);
  return lines;
}

/** Pilih font & tinggi baris terbesar yang memuat semua baris; kalau yang terkecil pun tidak muat, panel ditinggikan. */
function susun(font: PDFFont, rows: LabelRow[]) {
  const ruang = (panelH: number) => panelH - 8 * MM - (BANNER_H + 4 * MM); // dari baris pertama sampai batas atas "Dicetak"
  const buat = (k: number) => {
    const size = FONT_SIZE.min + k * (FONT_SIZE.max - FONT_SIZE.min);
    const lineH = LINE_H.min + k * (LINE_H.max - LINE_H.min);
    const lines = rows.flatMap((r) => wrap(font, bersihkan(font, r.nama), size, PANEL_W - QTY_COL_W - NAME_GAP).map((text, i) => ({ text, qty: i ? null : `${r.qty} pcs` })));
    return { size, lineH, lines, tinggi: (lines.length - 1) * lineH };
  };
  for (let k = 10; k >= 0; k--) {
    const s = buat(k / 10);
    if (s.tinggi <= ruang(PANEL_H)) return { ...s, panelH: PANEL_H };
  }
  const s = buat(0);
  const maxPanel = PAGE_H - 2 * MARGIN - RESI_MIN_H;
  const panelH = Math.min(maxPanel, PANEL_H + s.tinggi - ruang(PANEL_H));
  const maxLines = Math.floor(ruang(panelH) / s.lineH + 1e-6) + 1;
  if (s.lines.length > maxLines) {
    // Sangat jarang (puluhan baris): tandai jelas bahwa daftar belum lengkap
    const sisa = s.lines.slice(maxLines - 1).filter((l) => l.qty).length;
    s.lines = [...s.lines.slice(0, maxLines - 1), { text: `... dan ${sisa} barang lain, LIHAT DATA PESANAN DI WMS`, qty: null }];
  }
  return { ...s, panelH };
}

/** Tempel resi (contain, rapat atas, tengah) dengan memperhitungkan rotasi halaman aslinya. */
function gambarResi(page: PDFPage, resi: PDFEmbeddedPage, rotasi: number, area: { x: number; y: number; w: number; h: number }) {
  const miring = rotasi === 90 || rotasi === 270;
  const [w, h] = miring ? [resi.height, resi.width] : [resi.width, resi.height];
  const s = Math.min(area.w / w, area.h / h);
  const x = area.x + (area.w - w * s) / 2;
  const y = area.y + area.h - h * s;
  const geser: Record<number, [number, number]> = { 0: [0, 0], 90: [0, h * s], 180: [w * s, h * s], 270: [w * s, 0] };
  const [dx, dy] = geser[rotasi] ?? [0, 0];
  page.drawPage(resi, { x: x + dx, y: y + dy, xScale: s, yScale: s, rotate: degrees(-rotasi) });
}

export async function createLabelDoc() {
  const pdf = await PDFDocument.create();
  const reguler = await pdf.embedFont(StandardFonts.Helvetica);
  const tebal = await pdf.embedFont(StandardFonts.HelveticaBold);
  const dicetak = `Dicetak: ${tglJam(new Date())}`;

  /** Tambah label untuk semua halaman satu file resi. Melempar error (tanpa menambah halaman) kalau file rusak. */
  const add = async (resiPdf: Uint8Array, awb: string, rows: LabelRow[]) => {
    const src = await PDFDocument.load(resiPdf, { ignoreEncryption: true });
    const proxy = await getDocumentProxy(new Uint8Array(resiPdf));
    const siap: { resi: PDFEmbeddedPage; rotasi: number }[] = [];
    try {
      for (const [i, p] of src.getPages().entries()) {
        const c = p.getCropBox();
        const box = await contentBox(proxy, i, { left: c.x, bottom: c.y, right: c.x + c.width, top: c.y + c.height });
        const resi = await pdf.embedPage(p, box);
        await resi.embed(); // paksa baca isi halaman sekarang, supaya file rusak ketahuan di sini
        siap.push({ resi, rotasi: ((p.getRotation().angle % 360) + 360) % 360 });
      }
    } finally {
      await proxy.loadingTask.destroy();
    }

    const { size, lineH, lines, panelH } = susun(reguler, rows);
    const hitam = rgb(0, 0, 0);
    const kanan = MARGIN + PANEL_W;
    for (const { resi, rotasi } of siap) {
      const page = pdf.addPage([PAGE_W, PAGE_H]);
      const teksKanan = (t: string, x: number, y: number, font: PDFFont, s: number, color = hitam) =>
        page.drawText(t, { x: x - lebar(font, t, s), y, size: s, font, color });

      gambarResi(page, resi, rotasi, { x: MARGIN, y: MARGIN + panelH, w: PANEL_W, h: PAGE_H - 2 * MARGIN - panelH });
      page.drawRectangle({ x: BORDER_GAP, y: BORDER_GAP, width: PAGE_W - 2 * BORDER_GAP, height: PAGE_H - 2 * BORDER_GAP, borderColor: hitam, borderWidth: 1 });

      const atas = MARGIN + panelH - 2 * MM;
      page.drawText('Produk', { x: MARGIN, y: atas, size: 8, font: tebal, color: hitam });
      teksKanan('Jumlah', kanan, atas, tebal, 8);
      page.drawLine({ start: { x: MARGIN, y: atas - 2.2 * MM }, end: { x: kanan, y: atas - 2.2 * MM }, thickness: 0.6, color: rgb(0.75, 0.75, 0.75) });
      lines.forEach((l, i) => {
        const y = atas - 6 * MM - i * lineH;
        page.drawText(l.text, { x: MARGIN, y, size, font: reguler, color: hitam });
        if (l.qty) teksKanan(l.qty, kanan - QTY_RIGHT_PAD, y, reguler, size);
      });

      const abu = rgb(0.5, 0.5, 0.5);
      page.drawText(dicetak, { x: MARGIN, y: MARGIN + BANNER_H + 1.2 * MM, size: 5, font: reguler, color: abu });
      teksKanan(`No. Resi: ${awb}`, kanan, MARGIN + BANNER_H + 1.2 * MM, reguler, 5, abu);
      page.drawRectangle({ x: MARGIN, y: MARGIN, width: PANEL_W, height: BANNER_H, color: hitam });
      page.drawText(BANNER_TEXT, { x: MARGIN + (PANEL_W - lebar(tebal, BANNER_TEXT, 9)) / 2, y: MARGIN + 1.8 * MM, size: 9, font: tebal, color: rgb(1, 1, 1) });
    }
  };

  return { pdf, add };
}
