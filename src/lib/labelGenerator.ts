// Label Generator: label internal untuk pesanan Ready To Ship yang TIDAK punya PDF resi, yaitu yang resinya di POS diisi Order ID.
// Isi & susunannya mengikuti Label Generator di ff-backend-main (templates/label_preview.html), dengan perbedaan:
//  - datanya dari pesanan POS, bukan Google Sheet / Excel;
//  - ukuran 105 x 148 mm, sama dengan label resi (label.ts);
//  - ada tulisan "LABEL INTERNAL - BUKAN RESI KURIR": barcode & QR hanya berisi Order ID, tidak bisa dilacak di ekspedisi.
// Status pesanan, resi, printStatus, dan Rekap Harian tidak ikut berubah; yang dicatat hanya label* di StagedOrder dan batch LABEL.

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import bwipjs from 'bwip-js/node';
import type { Prisma } from '@prisma/client';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage } from 'pdf-lib';
import prisma from './db';
import { HttpError } from './auth';
import { bukaBatch, hapusBatchKosong } from './batch';
import { tglJam } from './format';
import { BORDER_GAP, MARGIN, MM, PAGE_H, PAGE_W, bersihkan, isBox, labelRows, lebar, normSku, produkMap, wrap, type LabelRow } from './label';
import { READY_STATUS, SOURCES, fetchPosOrders, listProducts, listWarehouses, warehouseAddresses, type PosOrder, type SumberSoscom } from './pos';
import { loadFile, saveFile } from './storage';
import { jenisResiPos, type LabelOrder } from './types';

const HP_PENGIRIM = '6289652269010'; // sama dengan ff-backend-main
const PERINGATAN = 'LABEL INTERNAL - BUKAN RESI KURIR';
const BANNER = 'WAJIB VIDEO PROSES UNBOXING!!!';

// ---------------------------------------------------------------- Pesanan yang resinya = Order ID

type Kandidat = { order: Omit<LabelOrder, 'labelLastAt'> & { labelLastAt: Date | null }; pos: PosOrder };

/**
 * Pesanan Ready To Ship yang resinya di POS = Order ID, dari pilihan gudang atau daftar ID. Yang resinya kosong atau keliru ikut
 * dengan alasan di `kurang`, jadi terlihat tapi tidak bisa dibuatkan label. Yang punya resi kurir lewat Upload Resi. Status, resi, alamat, dan barang dibaca langsung dari POS:
 * data alamat di WMS tidak disegarkan lagi setelah pesanan Ready To Ship, padahal alamat yang kosong dilengkapi di POS.
 */
export async function ordersLabel(filter: { gudang: number[] } | { ids: number[] }): Promise<Kandidat[]> {
  const semua = await bacaDariPos({ posStatus: READY_STATUS, awbNumber: null, ...('ids' in filter ? { id: { in: filter.ids } } : { warehouseId: { in: filter.gudang } }) });
  return semua.filter(({ pos: o }) => o.order_status === READY_STATUS && jenisResiPos(o.tracking_number, o.order_code) !== 'KURIR');
}

async function bacaDariPos(where: Prisma.StagedOrderWhereInput): Promise<Kandidat[]> {
  const staged = await prisma.stagedOrder.findMany({
    where,
    orderBy: [{ tanggal: 'desc' }, { id: 'desc' }],
    select: { id: true, source: true, posOrderId: true, labelCount: true, labelLastAt: true, labelLastBy: true },
  });
  const pos = new Map<string, PosOrder>();
  for (const s of Object.keys(SOURCES) as SumberSoscom[]) { // pesanan marketplace selalu punya PDF resi
    const ids = staged.filter((o) => o.source === s).map((o) => o.posOrderId);
    for (let i = 0; i < ids.length; i += 500) {
      for (const o of await fetchPosOrders(s, { ids: ids.slice(i, i + 500) })) pos.set(`${s}:${o.id}`, o);
    }
  }
  const gudang = new Map((await listWarehouses()).map((w) => [w.id, w.name]));
  return staged.flatMap((st) => {
    const o = pos.get(`${st.source}:${st.posOrderId}`);
    if (!o) return [];
    const jenis = jenisResiPos(o.tracking_number, o.order_code);
    const order = {
      id: st.id, orderCode: o.order_code, source: st.source, warehouseName: gudang.get(o.warehouse_id ?? 0) ?? '-',
      customerName: o.customer_name, phone: o.phone, address: o.address, courierName: o.courier_name,
      items: o.items.map((i) => ({ sku: i.sku, productName: i.product_name, qty: i.qty, isGift: i.is_gift })),
      resiPos: o.tracking_number?.trim() || null,
      resiSalah: jenis === 'KOSONG' || jenis === 'KELIRU',
      kurang:
        jenis === 'KOSONG' ? 'Resi kosong. Isi dulu di POS: nomor resi kurir, atau Order ID kalau tidak punya PDF resi'
        : jenis === 'KELIRU' ? 'Resinya Order ID pesanan lain atau salah ketik. Betulkan dulu di POS'
        : o.address?.trim() ? null : 'Alamat kosong, lengkapi dulu di POS',
      labelCount: st.labelCount, labelLastAt: st.labelLastAt, labelLastBy: st.labelLastBy,
    };
    return [{ order, pos: o }];
  });
}

/**
 * Buat satu PDF label untuk pesanan pilihan + catat sebagai satu batch (siapa & kapan). Pesanan yang sementara itu resinya diganti, berubah status,
 * atau alamatnya kosong tidak ikut (`dilewati`). Pesanan yang sudah pernah dibuatkan label butuh `ulang`.
 */
export async function generateLabels(ids: number[], ulang: boolean, user: { id: number; username: string }) {
  const siap = (await ordersLabel({ ids })).filter((x) => !x.order.kurang);
  const orders = siap.map((x) => x.order);
  if (!orders.length) throw new HttpError(400, 'Tidak ada pesanan yang bisa dibuatkan label: resinya di POS bukan Order ID, bukan Ready To Ship lagi, atau alamatnya kosong.');
  const pernah = orders.filter((o) => o.labelCount > 0);
  if (pernah.length && !ulang) throw new HttpError(409, `${pernah.length} pesanan sudah pernah dibuatkan label. Muat ulang daftarnya, lalu konfirmasi.`);

  const now = new Date();
  const pdf = await buatPdf(await isiLabel(siap), now);
  const batch = await bukaBatch('LABEL', user.id);
  try {
    await prisma.$transaction(async (tx) => {
      for (const o of orders) {
        const { count } = await tx.stagedOrder.updateMany({
          where: { id: o.id, labelCount: o.labelCount },
          data: { labelCount: { increment: 1 }, labelLastAt: now, labelLastBy: user.username },
        });
        if (!count) throw new HttpError(409, `Label ${o.orderCode} baru saja dibuat pengguna lain. Muat ulang daftarnya.`);
      }
      await tx.batchOrder.createMany({ data: orders.map((o) => ({ batchId: batch.id, stagedOrderId: o.id })) });
    });
  } catch (e) {
    await hapusBatchKosong(batch.id);
    throw e;
  }
  // Disimpan untuk unduh ulang dari Batch History. Gagal simpan tidak membatalkan label: labelBatch bisa menyusunnya lagi.
  await saveFile(fileBatch(batch.id), pdf).catch((e) => console.error(`[label] PDF batch ${batch.kode} gagal disimpan:`, e));
  const jadi = new Set(orders.map((o) => o.id));
  return { pdf, batch: batch.kode, jumlah: orders.length, dilewati: ids.filter((id) => !jadi.has(id)).length };
}

const fileBatch = (batchId: number) => `label/batch-${batchId}.pdf`;

/**
 * Unduh ulang PDF label satu batch, persis seperti saat dibuat. Batch yang PDF-nya tidak tersimpan (dibuat sebelum ada
 * penyimpanan, atau filenya hilang) disusun ulang dari data POS saat ini, begitu juga kalau yang diminta hanya `gudang` tertentu
 * padahal batch-nya berisi gudang lain juga. Tidak membuat batch baru.
 */
export async function labelBatch(batchId: number, gudang: number[] = []): Promise<{ kode: string; pdf: Uint8Array }> {
  const batch = await prisma.orderBatch.findFirst({ where: { id: batchId, sumber: 'LABEL' }, select: { kode: true, createdAt: true } });
  if (!batch) throw new HttpError(404, 'Batch label tidak ditemukan.');
  const diBatch: Prisma.StagedOrderWhereInput = { batches: { some: { batchId } } };
  const sebagian = gudang.length > 0 && (await prisma.stagedOrder.count({ where: { ...diBatch, OR: [{ warehouseId: null }, { warehouseId: { notIn: gudang } }] } })) > 0;
  const tersimpan = sebagian ? null : await loadFile(fileBatch(batchId)).catch(() => null);
  if (tersimpan) return { kode: batch.kode, pdf: tersimpan };
  const orders = await bacaDariPos({ ...diBatch, ...(sebagian ? { warehouseId: { in: gudang } } : {}) });
  if (!orders.length) throw new HttpError(404, 'Pesanan di batch ini tidak ditemukan lagi di POS.');
  return { kode: batch.kode, pdf: await buatPdf(await isiLabel(orders), batch.createdAt) };
}

async function isiLabel(list: Kandidat[]): Promise<IsiLabel[]> {
  const [products, alamatGudang] = await Promise.all([listProducts({ status: 'all' }), warehouseAddresses()]);
  const produk = produkMap(products);
  return list.map(({ pos: o, order: { items, warehouseName } }) => {
    const utama = items.find((i) => !i.isGift && !isBox(normSku(i.sku))) ?? items[0];
    return {
      kode: o.order_code,
      kurir: o.courier_name ?? '',
      dari: { nama: `${utama?.productName ?? ''} ${warehouseName}`.trim(), hp: HP_PENGIRIM, alamat: alamatGudang.get(o.warehouse_id ?? 0) ?? '' },
      ke: { nama: o.customer_name, hp: o.phone ?? '-', alamat: o.address ?? '' },
      ongkir: o.shipping_cost,
      catatan: o.notes ?? '',
      rows: labelRows(items, produk),
    };
  });
}

// ---------------------------------------------------------------- Gambar label

type Pihak = { nama: string; hp: string; alamat: string };
type IsiLabel = { kode: string; kurir: string; dari: Pihak; ke: Pihak; ongkir: number; catatan: string; rows: LabelRow[] };

/** Sama dengan _map_courier_logo di ff-backend-main; kurir tanpa logo ditulis namanya. */
function logoKurir(nama: string): string | null {
  const n = nama.toUpperCase();
  if (n.includes('POS')) return 'posid.png';
  if (n.includes('JNE')) return 'jne.png';
  if (n.includes('J&T') || n.includes('JNT')) return 'jnt.png';
  if (n.includes('WAHANA')) return 'wahana.png';
  if (n.includes('NINJA')) return 'ninja.png';
  if (n.includes('LION')) return 'lion.png';
  return null;
}

const W = PAGE_W - 2 * MARGIN;
const KIRI = MARGIN;
const KANAN = MARGIN + W;
const PAD = 1.2 * MM;
const HEADER_H = 11 * MM;
const QR = 18 * MM;
const BARCODE_H = 12 * MM;
const PERINGATAN_H = 5.5 * MM;
const TH_H = 4.5 * MM;
const ONGKIR_H = 7 * MM;
const BANNER_H = 7 * MM;
const JARAK = 1.3 * MM;
const KOL = W / 2;
const QTY_W = 18 * MM;
const MAKS_CATATAN = 4; // baris

type Font = { reguler: PDFFont; tebal: PDFFont; mono: PDFFont };

/**
 * Ukuran huruf terbesar yang membuat alamat dan daftar produk sama-sama muat. Alamat tidak pernah dipotong;
 * kalau huruf terkecil pun tidak cukup, daftar produk yang diringkas dengan keterangan jelas.
 */
function susun(f: Font, l: IsiLabel) {
  // Ruang untuk alamat + catatan + produk, setelah bagian yang tingginya tetap
  const atas = HEADER_H + JARAK + QR + 4 * MM + PERINGATAN_H + JARAK;
  const ruang = PAGE_H - 2 * MARGIN - atas - TH_H - (ONGKIR_H + BANNER_H + 4 * JARAK);
  const kolom = (p: Pihak, s: number) => ({
    nama: wrap(f.tebal, bersihkan(f.tebal, p.nama.toUpperCase()), s + 0.8, KOL - 2 * PAD),
    hp: bersihkan(f.mono, p.hp),
    alamat: p.alamat.trim() ? wrap(f.reguler, bersihkan(f.reguler, p.alamat), s, KOL - 2 * PAD) : [],
  });
  const tinggiKolom = (k: ReturnType<typeof kolom>, s: number) => 2 * PAD + (k.nama.length + 1 + k.alamat.length) * (s + 0.8) * 1.2 + 2;
  const coba = (s: number) => {
    const lh = s * 1.22;
    const dari = kolom(l.dari, s);
    const ke = kolom(l.ke, s);
    let catatan = wrap(f.reguler, bersihkan(f.reguler, l.catatan), s, W - 2 * PAD);
    if (catatan.length > MAKS_CATATAN) catatan = [...catatan.slice(0, MAKS_CATATAN - 1), `${catatan[MAKS_CATATAN - 1].slice(0, -4)} ...`];
    const produk = l.rows.flatMap((r) => wrap(f.reguler, bersihkan(f.reguler, r.nama), s, W - 2 * PAD - QTY_W).map((text, i) => ({ text, qty: i ? null : `${r.qty} pcs` })));
    const tabel = Math.max(tinggiKolom(dari, s), tinggiKolom(ke, s));
    const hCatatan = 2 * PAD + (catatan.length + 1) * lh;
    const hProduk = (n: number) => 2 * PAD + (n + 1) * lh;
    return { s, lh, dari, ke, catatan, produk, hCatatan, hProduk, sisa: ruang - tabel - hCatatan };
  };
  for (let s = 8; s >= 5; s -= 0.25) {
    const c = coba(s);
    if (c.hProduk(c.produk.length) <= c.sisa) return c;
  }
  const c = coba(5);
  const maks = Math.max(1, Math.floor((c.sisa - 2 * PAD) / c.lh) - 1);
  const sisa = c.produk.slice(maks - 1).filter((p) => p.qty).length;
  return { ...c, produk: [...c.produk.slice(0, maks - 1), { text: `... dan ${sisa} barang lain, LIHAT DATA PESANAN DI WMS`, qty: null }] };
}

async function buatPdf(labels: IsiLabel[], waktu: Date): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const f: Font = {
    reguler: await pdf.embedFont(StandardFonts.Helvetica),
    tebal: await pdf.embedFont(StandardFonts.HelveticaBold),
    mono: await pdf.embedFont(StandardFonts.CourierBold),
  };
  const cache = new Map<string, PDFImage>();
  const logo = async (nama: string) => {
    if (!cache.has(nama)) cache.set(nama, await pdf.embedPng(await readFile(path.join(process.cwd(), 'public', 'label', nama))));
    return cache.get(nama)!;
  };
  const dicetak = `Dicetak: ${tglJam(waktu)}`;
  const hitam = rgb(0, 0, 0);
  const putih = rgb(1, 1, 1);

  for (const l of labels) {
    const page = pdf.addPage([PAGE_W, PAGE_H]);
    const c = susun(f, l);
    const teks = (t: string, x: number, y: number, font: PDFFont, size: number, color = hitam) => page.drawText(t, { x, y, size, font, color });
    const kanan = (t: string, x: number, y: number, font: PDFFont, size: number) => teks(t, x - lebar(font, t, size), y, font, size);
    const tengah = (t: string, y: number, font: PDFFont, size: number, color = hitam) => teks(t, KIRI + (W - lebar(font, t, size)) / 2, y, font, size, color);
    const kotak = (x: number, y: number, width: number, height: number, tebal = 0.75) => page.drawRectangle({ x, y, width, height, borderColor: hitam, borderWidth: tebal });
    const garis = (x1: number, y1: number, x2: number, y2: number, tebal = 0.75) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: tebal, color: hitam });
    kotak(BORDER_GAP, BORDER_GAP, PAGE_W - 2 * BORDER_GAP, PAGE_H - 2 * BORDER_GAP, 1);

    // Header: logo Herbiyon, kotak "Herbiyon:", logo / nama kurir
    let y = PAGE_H - MARGIN - HEADER_H;
    const herbiyon = await logo('logo.png');
    const lh = 8.5 * MM;
    const lw = (herbiyon.width / herbiyon.height) * lh;
    page.drawImage(herbiyon, { x: KIRI, y: y + 1.5 * MM, width: lw, height: lh });
    kotak(KIRI + lw + 1.5 * MM, y + 3.2 * MM, 30 * MM, 5 * MM);
    teks('Herbiyon:', KIRI + lw + 2.8 * MM, y + 4.9 * MM, f.reguler, 6.75);
    const areaW = 20 * MM;
    const file = logoKurir(l.kurir);
    if (file) {
      const img = await logo(file);
      const k = Math.min(areaW / img.width, lh / img.height);
      page.drawImage(img, { x: KANAN - img.width * k, y: y + 1.5 * MM + (lh - img.height * k) / 2, width: img.width * k, height: img.height * k });
    } else if (l.kurir.trim()) {
      const baris = wrap(f.tebal, bersihkan(f.tebal, l.kurir.toUpperCase()), 7.5, areaW).slice(0, 3);
      baris.forEach((t, i) => kanan(t, KANAN, y + 5 * MM + (baris.length / 2 - i - 0.5) * 8.5, f.tebal, 7.5));
    }
    garis(KIRI, y, KANAN, y, 1.5);

    // Barcode + QR: digambar sebagai kotak vektor, supaya tajam di printer thermal
    y -= JARAK;
    const kode = bersihkan(f.mono, l.kode);
    const ukuranKode = Math.min(11, (11 * (W - QR - 3 * MM)) / lebar(f.mono, kode, 11));
    teks(kode, KIRI, y - 8.5, f.mono, ukuranKode);
    const [bar] = bwipjs.raw({ bcid: 'code128', text: l.kode }) as { sbs: number[] }[];
    const modul = Math.min((W - QR - 7 * MM) / bar.sbs.reduce((a, b) => a + b, 0), 1.3);
    let x = KIRI + 2 * MM;
    bar.sbs.forEach((w, i) => {
      if (i % 2 === 0) page.drawRectangle({ x, y: y - 12 - BARCODE_H, width: w * modul, height: BARCODE_H, color: hitam });
      x += w * modul;
    });
    const [qr] = bwipjs.raw({ bcid: 'qrcode', text: l.kode }) as { pixs: number[]; pixx: number; pixy: number }[];
    const titik = QR / (qr.pixx + 2);
    for (let r = 0; r < qr.pixy; r++) {
      for (let k = 0; k < qr.pixx; k++) {
        if (!qr.pixs[r * qr.pixx + k]) continue;
        let n = 1; // titik hitam bersebelahan digabung jadi satu kotak, supaya tidak ada celah tipis
        while (k + n < qr.pixx && qr.pixs[r * qr.pixx + k + n]) n++;
        page.drawRectangle({ x: KANAN - QR + (k + 1) * titik, y: y - (r + 2) * titik, width: n * titik, height: titik * 1.02, color: hitam });
        k += n - 1;
      }
    }
    y -= QR + 3 * MM;
    teks(`Order Ref: ${kode}`, KIRI, y + 0.6 * MM, f.reguler, 6.75);
    kanan(dicetak, KANAN, y + 0.6 * MM, f.reguler, 5);
    y -= MM + PERINGATAN_H;
    kotak(KIRI, y, W, PERINGATAN_H, 1);
    tengah(PERINGATAN, y + 1.75 * MM, f.tebal, 9);
    y -= JARAK;

    // Bagian bawah disusun dari bawah ke atas; tabel alamat mengisi sisanya
    const hProduk = c.hProduk(c.produk.length);
    kotak(KIRI, MARGIN, W, hProduk);
    let b = MARGIN + hProduk - PAD - c.s;
    tengah('PRODUK & JUMLAH', b, f.tebal, c.s);
    for (const p of c.produk) {
      b -= c.lh;
      teks(p.text, KIRI + PAD, b, f.reguler, c.s);
      if (p.qty) kanan(p.qty, KANAN - PAD, b, f.reguler, c.s);
    }
    let dasar = MARGIN + hProduk + JARAK;
    page.drawRectangle({ x: KIRI, y: dasar, width: W, height: BANNER_H, color: hitam });
    tengah(BANNER, dasar + 2.2 * MM, f.tebal, 11, putih);
    dasar += BANNER_H + JARAK;
    kotak(KIRI, dasar, W, c.hCatatan);
    teks('Notes / Isi Paket:', KIRI + PAD, dasar + c.hCatatan - PAD - c.s, f.tebal, c.s);
    c.catatan.forEach((t, i) => teks(t, KIRI + PAD, dasar + c.hCatatan - PAD - c.s - (i + 1) * c.lh, f.reguler, c.s));
    dasar += c.hCatatan + JARAK;
    kotak(KIRI, dasar, W, ONGKIR_H, 1.5);
    teks('ESTIMASI ONGKIR:', KIRI + 1.5 * MM, dasar + 2.3 * MM, f.tebal, 10);
    kanan(`Rp ${l.ongkir.toLocaleString('id-ID')}`, KANAN - 1.5 * MM, dasar + 2.3 * MM, f.tebal, 10);
    dasar += ONGKIR_H + JARAK;

    page.drawRectangle({ x: KIRI, y: y - TH_H, width: W, height: TH_H, color: rgb(0.94, 0.94, 0.94) });
    kotak(KIRI, dasar, W, y - dasar);
    garis(KIRI, y - TH_H, KANAN, y - TH_H);
    garis(KIRI + KOL, dasar, KIRI + KOL, y);
    teks('FROM (SENDER)', KIRI + PAD, y - 3.2 * MM, f.tebal, 6.75);
    teks('TO (ADDRESSEE)', KIRI + KOL + PAD, y - 3.2 * MM, f.tebal, 6.75);
    for (const [k, kx] of [[c.dari, KIRI + PAD], [c.ke, KIRI + KOL + PAD]] as const) {
      const step = (c.s + 0.8) * 1.2;
      let ky = y - TH_H - PAD - c.s;
      for (const t of k.nama) {
        teks(t, kx, ky, f.tebal, c.s + 0.8);
        ky -= step;
      }
      teks(k.hp, kx, ky, f.mono, c.s + 0.5);
      ky -= step + 2;
      for (const t of k.alamat) {
        teks(t, kx, ky, f.reguler, c.s);
        ky -= step;
      }
    }
  }
  return pdf.save();
}
