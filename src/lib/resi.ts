// Upload & matching resi (J&T Express, Ninja Xpress, ID Express, JNE, dan label lain yang mencetak "No. Resi:"),
// serta label marketplace (Shopee, TikTok, Lazada) dari ekspedisi apa pun.
//
// Aturan (sesuai spesifikasi):
//  - Tiap halaman PDF = satu label resi, diproses independen.
//  - KUNCI = nomor resi di bawah barcode, dicocokkan PERSIS dengan resi yang diisi Admin di POS (semua gudang).
//    Resi belum tercatat di POS, milik pesanan di luar Data Rekap, dobel di POS, atau pesanannya belum Ready To Ship
//    -> tidak ditautkan. Tidak ada cadangan lewat Order ID; Order ID di Notes/Keterangan hanya dicatat sebagai info.
//  - Label marketplace: Order ID / nomor resi di halaman dicari di Data Marketplace POS, lalu nomor resinya dibaca dari POS dan
//    WAJIB tercetak juga di halaman itu. Jadi tidak tergantung format nomor resi tiap ekspedisi.
//  - Tidak pernah mencocokkan berdasarkan nama pelanggan, urutan file, atau tebakan.
//  - Ambigu (cocok >1 pesanan), tidak ditemukan, resi sudah terhubung ke pesanan lain, atau halaman tak terbaca
//    -> TIDAK ditautkan, dicatat dengan alasan.
//  - Pesanan yang sudah punya resi TIDAK diproses ulang (ditolak, menyebut batch-nya). Koreksi hanya lewat Upload Ulang Resi
//    (targetOrderId). Pesanan yang resinya dilepas karena kembali ke processing di POS boleh di-upload lagi setelah Ready To Ship lagi.
//  - Semua file dalam satu klik upload (batchKey sama) = satu batch di Batch History, hanya berisi pesanan yang matched.
//  - Resi valid -> file per halaman disimpan dan ditautkan ke pesanan (yang lama jadi histori). Tidak ada yang ditulis ke POS.

import { PDFDocument } from 'pdf-lib';
import { extractText, getDocumentProxy } from 'unpdf';
import prisma from './db';
import { bukaBatch, hapusBatchKosong } from './batch';
import { resetScan } from './scan';
import { saveFile } from './storage';
import { marketplaceByKode, posOrdersByAwb, READY_STATUS } from './pos';
import { batalDiMarketplace, MARKETPLACE } from './types';

export const MAX_RESI_FILE = 20 * 1024 * 1024;
const NINJA_AWB_RE = /\bNV[A-Z0-9]{8,30}\b/g; // nomor resi Ninja, contoh NVIDSHADA000229015
const JNT_HINT_RE = /jet\.co\.id|GLOBAL JET|J&T/i; // label J&T Express
const JNT_AWB_RE = /\b(?:JP|JX|JO|JD)?\d{10,15}\b/g; // nomor resi J&T, contoh 1364227905 / JP1234567890
const IDX_AWB_RE = /(?<![A-Z0-9])ID[A-Z]\d{13}(?!\d)/g; // nomor resi ID Express, contoh IDV1234567890123
const NO_RESI_RE = /(?:NO\.?\s*RESI|NOMOR\s+CONNOTE)\s*:?\s*([A-Z0-9]{8,30})\b/g; // label lain: "No. Resi: 1366731858", JNE: "Nomor Connote : CSS1234567890123"

export type Courier = 'NINJA' | 'JNT' | 'LAIN';
const COURIER_LABEL: Record<Courier, string> = { NINJA: 'Ninja', JNT: 'J&T', LAIN: 'ekspedisi lain' };

/** Kenali ekspedisi + nomor resi dari teks satu halaman label. */
export function readLabel(text: string): { courier: Courier; awbs: string[] } {
  const up = text.toUpperCase();
  const ninja = [...new Set(up.match(NINJA_AWB_RE) ?? [])];
  if (ninja.length) return { courier: 'NINJA', awbs: ninja };
  if (JNT_HINT_RE.test(text)) {
    // J&T mencetak "Lembar Pengirim <resi>" dan nomor resi berulang kali (barcode + teks).
    const lp = /LEMBAR PENGIRIM\s+((?:JP|JX|JO|JD)?\d{10,15})\b/.exec(up);
    if (lp) return { courier: 'JNT', awbs: [lp[1]] };
    const counts = new Map<string, number>();
    for (const m of up.match(JNT_AWB_RE) ?? []) counts.set(m, (counts.get(m) ?? 0) + 1);
    const max = Math.max(0, ...counts.values());
    return { courier: 'JNT', awbs: max >= 3 ? [...counts].filter(([, n]) => n === max).map(([k]) => k) : [] };
  }
  const idx = [...new Set(up.match(IDX_AWB_RE) ?? [])];
  if (idx.length) return { courier: 'LAIN', awbs: idx };
  return { courier: 'LAIN', awbs: [...new Set([...up.matchAll(NO_RESI_RE)].map((m) => m[1]))] };
}

/** Ekspedisi pesanan menurut nama kurir di POS (JNT, J&T, NINJA, ...). */
export function courierOf(name: string | null): Courier | null {
  if (!name) return null;
  const n = name.toUpperCase().replace(/[^A-Z]/g, '');
  if (n.includes('NINJA')) return 'NINJA';
  if (n.includes('JNT') || n.startsWith('JT')) return 'JNT';
  return 'LAIN';
}

const ORDER_ID_MP_RE = /\b(?:\d{6}(?=[A-Z0-9]*[A-Z])[A-Z0-9]{8}|\d{18}|\d{16})\b/; // Shopee 14 karakter, TikTok 18 angka, Lazada 16 angka
const rapat = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Semua kode di halaman yang mungkin Order ID marketplace atau nomor resi. */
function kodeDiHalaman(text: string): string[] {
  const up = text.toUpperCase();
  const kode = [...(up.match(/[A-Z0-9]{9,30}/g) ?? []), ...(up.match(/[A-Z0-9][A-Z0-9-]{8,28}[A-Z0-9]/g) ?? [])];
  return [...new Set(kode)].filter((k) => /\d{4}/.test(k)).slice(0, 300);
}

class BaruDiproses extends Error {}

type ItemResult = {
  pageNo: number;
  status: 'MATCHED' | 'UNMATCHED' | 'UPLOAD_FAILED';
  awbNumber: string | null;
  orderIdFound: string | null;
  reason: string;
  stagedOrderId: number | null;
  orderCode?: string;
};

/** Ambil teks bagian Keterangan (Ninja) / "Notes :" (J&T), sampai ±160 karakter setelahnya. */
export function keteranganSegment(text: string): string | null {
  const m = /keterangan|\bnotes?\s*:/i.exec(text);
  if (!m) return null;
  return text.slice(m.index + m[0].length, m.index + m[0].length + 160);
}

/** Kandidat Order ID dari Keterangan: token huruf/angka 6-30 karakter, selain nomor resi. */
export function orderIdTokens(segment: string, awb: string | null): string[] {
  const tokens = (segment.toUpperCase().match(/[A-Z0-9][A-Z0-9-]{4,28}[A-Z0-9]/g) ?? []).filter((x) => /\d/.test(x) && x !== awb);
  return [...new Set(tokens)];
}

/** Status POS sebelum Ready To Ship: resinya belum boleh dipasang. Shipped / completed tetap boleh (upload ulang resi). */
const belumRts = (status: string) => ![READY_STATUS, 'shipped', 'completed', 'cancelled', 'rts'].includes(status);

export async function processResiUpload(file: File, user: { id: number; username: string }, targetOrderId?: number, batchKey: string | null = null) {
  const name = file.name || 'resi.pdf';
  const buf = Buffer.from(await file.arrayBuffer());
  const upload = await prisma.resiUpload.create({
    data: { namaFile: name.slice(0, 255), fileSize: buf.length, uploadedById: user.id, status: 'OK', targetOrderId: targetOrderId ?? null },
  });

  const failUpload = async (msg: string) => {
    await prisma.resiUpload.update({ where: { id: upload.id }, data: { status: 'FAILED', errorMessage: msg } });
    return { uploadId: upload.id, status: 'FAILED' as const, error: msg, items: [] as ItemResult[], matched: 0, unmatched: 0, failed: 0, batch: null };
  };

  if (!name.toLowerCase().endsWith('.pdf') || buf.subarray(0, 5).toString() !== '%PDF-') return failUpload('File bukan PDF resi.');
  if (buf.length > MAX_RESI_FILE) return failUpload('Ukuran file melebihi 20 MB.');

  try {
    const rel = await saveFile(`resi/uploads/${upload.id}.pdf`, buf);
    await prisma.resiUpload.update({ where: { id: upload.id }, data: { filePath: rel } });
  } catch {
    return failUpload('File gagal disimpan di server. Silakan upload ulang.');
  }

  let pages: string[];
  let src: PDFDocument;
  try {
    const proxy = await getDocumentProxy(new Uint8Array(buf));
    pages = (await extractText(proxy, { mergePages: false })).text as string[];
    src = await PDFDocument.load(buf, { ignoreEncryption: true });
  } catch (e) {
    return failUpload(`File PDF tidak terbaca (${e instanceof Error ? e.message : 'rusak'}). Silakan upload ulang.`);
  }

  const items: ItemResult[] = [];
  const awbInFile = new Set<string>();
  let batch: { id: number; kode: string } | null = null; // dibuat saat ada pesanan pertama yang matched

  for (let i = 0; i < pages.length; i++) {
    const pageNo = i + 1;
    const text = (pages[i] ?? '').replace(/\s+/g, ' ').trim();
    const res: ItemResult = { pageNo, status: 'UNMATCHED', awbNumber: null, orderIdFound: null, reason: '', stagedOrderId: null };
    items.push(res);

    if (!text) {
      res.status = 'UPLOAD_FAILED';
      res.reason = 'Halaman tidak berisi teks yang bisa dibaca (kemungkinan hasil scan/gambar; OCR belum tersedia). Upload ulang file asli dari ekspedisi.';
      continue;
    }
    const marketplace = await marketplaceByKode(kodeDiHalaman(text));
    if (marketplace.length > 1) {
      res.reason = `Halaman ini cocok dengan ${marketplace.length} pesanan marketplace (${marketplace.map((o) => o.order_code).join(', ')}), tidak bisa dipastikan.`;
      continue;
    }
    const mp = marketplace[0];
    if (mp) {
      res.orderIdFound = mp.order_code;
      if (!mp.tracking_number) {
        res.reason = `Resi pesanan ${mp.order_code} masih kosong di Data Marketplace POS. Upload ulang data marketplace-nya di POS dulu.`;
        continue;
      }
      if (!rapat(text).includes(rapat(mp.tracking_number))) {
        res.reason = `Label ini untuk pesanan ${mp.order_code}, tapi nomor resinya bukan ${mp.tracking_number} seperti yang tercatat di POS. Cek labelnya, atau upload ulang data marketplace di POS kalau resinya diganti.`;
        continue;
      }
    }
    // Label marketplace yang pesanannya belum di-upload ke POS
    const belumDiPos = mp ? null : ORDER_ID_MP_RE.exec(text.toUpperCase())?.[0];
    const saranMp = belumDiPos ? ` Kalau ini label marketplace: Order ID ${belumDiPos} belum ada di Data Marketplace POS, upload dulu datanya di POS lalu klik Generate Order.` : '';
    const { courier, awbs }: { courier: Courier; awbs: string[] } = mp ? { courier: 'LAIN', awbs: [mp.tracking_number!] } : readLabel(text);
    if (awbs.length !== 1) {
      res.reason = awbs.length
        ? `Terbaca ${awbs.length} nomor resi berbeda di satu halaman (${awbs.join(', ')}), tidak bisa dipastikan.`
        : 'Nomor resi tidak terbaca di halaman ini (format didukung: J&T, Ninja NV..., ID Express ID..., JNE, atau tulisan "No. Resi:").' + saranMp;
      continue;
    }
    const awb = awbs[0];
    res.awbNumber = awb;
    if (awbInFile.has(awb)) {
      res.reason = 'Resi duplikat: nomor resi yang sama sudah ada di halaman lain file ini.';
      continue;
    }
    awbInFile.add(awb);

    // Order ID di Notes/Keterangan hanya informasi pendukung; kunci utama = nomor resi di bawah barcode.
    const seg = keteranganSegment(text);
    const tokens = seg === null ? [] : orderIdTokens(seg, awb);
    res.orderIdFound ??= tokens.join(', ').slice(0, 200) || null;

    const select = { id: true, orderCode: true, source: true, posOrderId: true, matchStatus: true, awbNumber: true, activeResiId: true, courierName: true, posStatus: true, diambilAt: true } as const;
    type Cand = { id: number; orderCode: string; source: string; posOrderId: number; matchStatus: string; awbNumber: string | null; activeResiId: number | null; courierName: string | null; posStatus: string; diambilAt: Date | null };

    // Nomor resi (di bawah barcode) dicari di resi yang tercatat di POS -> pemilik resi menurut POS.
    const owners = await posOrdersByAwb(awb);
    if (owners.length > 1) {
      res.reason = `Resi ${awb} tercatat di POS untuk ${owners.length} pesanan (${owners.map((o) => o.order_code).join(', ')}). Perbaiki data resi di POS dulu.`;
      continue;
    }
    if (!owners.length) {
      res.reason =
        `Resi ${awb} belum tercatat di POS${tokens.length ? ` (Order ID di label: ${tokens.slice(0, 3).join(', ')})` : ''}. ` +
        'Isi nomor resinya di pesanan POS dan ubah statusnya ke Ready To Ship, klik Generate Order, lalu upload lagi.' + saranMp;
      continue;
    }
    const ow = owners[0];
    const candidates: Cand[] = await prisma.stagedOrder.findMany({ where: { source: ow.source, posOrderId: ow.id }, select });
    if (!candidates.length) {
      res.reason =
        `Resi ${awb} di POS milik pesanan ${ow.order_code} (${ow.warehouse_name ?? `gudang #${ow.warehouse_id}`}, status ${ow.order_status}), ` +
        `yang tidak ada di Data Rekap gudang ini.${belumRts(ow.order_status) ? ' Ubah statusnya ke Ready To Ship di POS, klik Generate Order, lalu upload lagi.' : ow.source === MARKETPLACE ? ' Centang gudangnya di tab Marketplace, klik Generate Order, lalu upload lagi.' : ''}`;
      continue;
    }
    const order = candidates[0];
    res.stagedOrderId = order.id;
    res.orderCode = order.orderCode;

    if (targetOrderId && order.id !== targetOrderId) {
      res.reason = `Order ID di resi (${order.orderCode}) tidak sama dengan pesanan yang dipilih untuk upload ulang.`;
      continue;
    }
    if (order.matchStatus === 'SKIPPED') {
      res.reason = 'Pesanan sedang dilewati (Skipped). Klik "Proses Lagi" dulu kalau ingin memasang resi.';
      continue;
    }
    const posStatus = mp?.order_status ?? ow.order_status; // status terbaru, baru saja dibaca dari POS
    if (['cancelled', 'rts'].includes(posStatus)) {
      res.reason = `Pesanan berstatus ${posStatus} di POS, resi tidak dipasang.`;
      continue;
    }
    if (belumRts(posStatus)) {
      res.reason = `Pesanan ${order.orderCode} di POS masih berstatus ${posStatus}. Ubah ke Ready To Ship di POS dulu, lalu upload lagi.`;
      continue;
    }
    if (batalDiMarketplace(mp?.mp?.status)) {
      res.reason = `Pesanan ${order.orderCode} sudah "${mp?.mp?.status}" di ${mp?.mp?.marketplace}, resi tidak dipasang. Ubah statusnya di POS.`;
      continue;
    }
    if (order.diambilAt) {
      res.reason = `Paket ${order.orderCode} sudah diambil kurir, resinya tidak bisa diganti. Kalau salah tanda, minta Leader membatalkannya di Serah Terima Kurir.`;
      continue;
    }
    const orderCourier = courierOf(order.courierName);
    if (courier !== 'LAIN' && orderCourier && orderCourier !== courier) {
      res.reason = `Ekspedisi pesanan di POS adalah ${order.courierName}, tapi resi ini ${COURIER_LABEL[courier]}. Periksa kembali.`;
      continue;
    }
    if (order.awbNumber && !targetOrderId) {
      const b = await prisma.batchOrder.findFirst({ where: { stagedOrderId: order.id, batch: { sumber: 'RESI' } }, orderBy: { batchId: 'desc' }, select: { batch: { select: { kode: true } } } });
      res.reason =
        `Pesanan ${order.orderCode} sudah diproses${b ? ` di batch ${b.batch.kode}` : ''}${order.awbNumber === awb ? '' : ` dengan resi ${order.awbNumber}`}, tidak diproses ulang. ` +
        'Kalau hanya perlu mencetak lagi pakai Print Resi; kalau resinya salah pakai Upload Ulang Resi di menu pesanan.';
      continue;
    }
    const other = await prisma.stagedOrder.findFirst({ where: { awbNumber: awb, id: { not: order.id } }, select: { orderCode: true } });
    if (other) {
      res.reason = `Resi duplikat: ${awb} sudah terhubung ke pesanan ${other.orderCode}.`;
      continue;
    }

    // Simpan halaman ini sebagai file resi tersendiri
    let rel: string;
    try {
      const out = await PDFDocument.create();
      const [page] = await out.copyPages(src, [i]);
      out.addPage(page);
      rel = await saveFile(`resi/files/u${upload.id}_p${pageNo}_${awb}.pdf`, await out.save());
    } catch {
      res.status = 'UPLOAD_FAILED';
      res.reason = 'Halaman resi gagal disimpan. Silakan upload ulang.';
      continue;
    }

    try {
      const b = (batch ??= await bukaBatch('RESI', user.id, batchKey));
      await prisma.$transaction(async (tx) => {
        await tx.resiFile.updateMany({ where: { stagedOrderId: order.id, isActive: true }, data: { isActive: false, replacedAt: new Date() } });
        const rf = await tx.resiFile.create({ data: { stagedOrderId: order.id, awbNumber: awb, filePath: rel, createdById: user.id } });
        const { count } = await tx.stagedOrder.updateMany({
          where: { id: order.id, awbNumber: order.awbNumber }, // ditolak kalau baru saja diproses pengguna lain
          data: {
            awbNumber: awb, activeResiId: rf.id, matchStatus: 'MATCHED', syncStatus: 'NONE', syncError: null,
            matchNote: `Matched (${mp?.mp ? mp.mp.marketplace : COURIER_LABEL[courier]}, resi cocok dengan POS) dari ${name} hal. ${pageNo} oleh ${user.username}${order.awbNumber ? ` (mengganti resi ${order.awbNumber})` : ''}`,
          },
        });
        if (!count) throw new BaruDiproses();
        if (order.awbNumber && order.awbNumber !== awb) await resetScan(tx, order.id, `Resi diganti dari ${order.awbNumber} ke ${awb}`);
        await tx.batchOrder.createMany({ data: [{ batchId: b.id, stagedOrderId: order.id }], skipDuplicates: true });
        res.status = 'MATCHED';
        res.reason = order.awbNumber === awb ? 'File resi diganti (nomor resi sama), file lama tetap tersimpan di histori.' : order.awbNumber ? `Resi diperbarui (sebelumnya ${order.awbNumber}, tetap tersimpan di histori).` : 'Resi cocok dan terhubung ke pesanan.';
        (res as ItemResult & { resiFileId?: number }).resiFileId = rf.id;
      });
    } catch (e) {
      res.status = 'UNMATCHED';
      res.reason = e instanceof BaruDiproses ? `Pesanan ${order.orderCode} baru saja diproses pengguna lain.` : (e as { code?: string }).code === 'P2002' ? `Resi duplikat: ${awb} sudah terhubung ke pesanan lain.` : 'Gagal menautkan resi, coba upload ulang.';
    }
  }

  if (batch) await hapusBatchKosong(batch.id);

  // Simpan hasil per halaman
  await prisma.resiUploadItem.createMany({
    data: items.map((r) => ({
      uploadId: upload.id, pageNo: r.pageNo, awbNumber: r.awbNumber, orderIdFound: r.orderIdFound, status: r.status,
      reason: r.reason, stagedOrderId: r.stagedOrderId, resiFileId: (r as ItemResult & { resiFileId?: number }).resiFileId ?? null,
    })),
  });
  const matched = items.filter((r) => r.status === 'MATCHED').length;
  const failed = items.filter((r) => r.status === 'UPLOAD_FAILED').length;
  const unmatched = items.length - matched - failed;
  await prisma.resiUpload.update({ where: { id: upload.id }, data: { totalPages: items.length, matched, unmatched, failed } });

  return { uploadId: upload.id, status: 'OK' as const, items, matched, unmatched, failed, batch: matched ? batch : null };
}
