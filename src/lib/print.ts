// Status & histori cetak resi.
// Not Printed (belum ada catatan) -> Printed (1x) -> Reprinted (>1x). Resi belum valid tidak bisa dicetak.
// Yang dicatat adalah PERINTAH CETAK yang dijalankan user (browser tidak bisa memastikan kertas benar-benar keluar).
// Download & Export TIDAK mengubah status cetak. Membuka halaman/preview TIDAK mencatat cetak.

import type { PDFDocument } from 'pdf-lib';
import prisma from './db';
import { HttpError } from './auth';
import { createLabelDoc, labelRows, produkMap } from './label';
import { listProducts } from './pos';
import { loadFile, saveFile } from './storage';

export type PrintCheck = {
  valid: { id: number; orderCode: string; awbNumber: string; printCount: number; lastBy: string | null; lastAt: Date | null }[];
  invalid: { id: number; orderCode: string; alasan: string }[];
};

export async function checkPrintable(ids: number[]): Promise<PrintCheck> {
  const orders = await prisma.stagedOrder.findMany({
    where: { id: { in: ids } },
    select: {
      id: true, orderCode: true, awbNumber: true, matchStatus: true, activeResiId: true, printCount: true,
      printEvents: { orderBy: { createdAt: 'desc' }, take: 1, select: { username: true, createdAt: true } },
    },
  });
  const res: PrintCheck = { valid: [], invalid: [] };
  for (const o of orders) {
    if (o.matchStatus !== 'MATCHED' || !o.awbNumber || !o.activeResiId) {
      res.invalid.push({ id: o.id, orderCode: o.orderCode, alasan: o.matchStatus === 'SKIPPED' ? 'Dilewati' : 'Belum ada resi valid' });
    } else {
      res.valid.push({ id: o.id, orderCode: o.orderCode, awbNumber: o.awbNumber, printCount: o.printCount, lastBy: o.printEvents[0]?.username ?? null, lastAt: o.printEvents[0]?.createdAt ?? null });
    }
  }
  return res;
}

/**
 * Satu PDF berisi label resi (resi + daftar produk, lihat label.ts) untuk semua pesanan, urut nomor resi.
 * File yang hilang/rusak dilewati (tidak ada di `included`).
 */
export async function mergeResiPdf(orderIds: number[]): Promise<{ pdf: PDFDocument; included: number[] }> {
  const [orders, products] = await Promise.all([
    prisma.stagedOrder.findMany({
      where: { id: { in: orderIds }, matchStatus: 'MATCHED', awbNumber: { not: null }, activeResiId: { not: null } },
      orderBy: { awbNumber: 'asc' },
      select: { id: true, awbNumber: true, activeResiId: true, items: { orderBy: { id: 'asc' } } },
    }),
    listProducts({ status: 'all' }),
  ]);
  const files = new Map((await prisma.resiFile.findMany({ where: { id: { in: orders.map((o) => o.activeResiId!) } } })).map((f) => [f.id, f.filePath]));
  const produk = produkMap(products);
  const label = await createLabelDoc();
  const included: number[] = [];
  for (const o of orders) {
    const filePath = files.get(o.activeResiId!);
    if (!filePath) continue;
    try {
      await label.add(await loadFile(filePath), o.awbNumber!, labelRows(o.items, produk));
      included.push(o.id);
    } catch (e) {
      console.error(`[label] resi ${o.awbNumber} dilewati:`, e instanceof Error ? e.message : e);
    }
  }
  return { pdf: label.pdf, included };
}

/**
 * Catat perintah cetak + gabungkan PDF resi valid jadi satu file.
 * Idempoten: idemKey yang sama (retry / klik ganda / refresh) mengembalikan job yang sama tanpa event baru.
 */
export async function commitPrint(ids: number[], idemKey: string, confirmReprint: boolean, user: { id: number; username: string }, batchId?: number) {
  if (!/^[\w-]{8,64}$/.test(idemKey)) throw new HttpError(400, 'Kunci cetak tidak valid.');
  const existing = await prisma.printJob.findUnique({ where: { idemKey } });
  if (existing) return { jobId: existing.id, count: existing.orderCount, reused: true };

  const check = await checkPrintable(ids);
  if (!check.valid.length) throw new HttpError(400, 'Tidak ada resi valid yang bisa dicetak.');
  const pernah = check.valid.filter((v) => v.printCount > 0);
  if (pernah.length && !confirmReprint) {
    throw new HttpError(409, `${pernah.length} resi sudah pernah dicetak. Konfirmasi cetak ulang diperlukan.`);
  }

  // file hilang/rusak -> tidak disertakan dan tidak dicatat sebagai tercetak
  const { pdf: merged, included } = await mergeResiPdf(check.valid.map((v) => v.id));
  if (!included.length) throw new HttpError(500, 'File resi tidak dapat dibaca dari penyimpanan.');

  const job = await prisma.$transaction(async (tx) => {
    const j = await tx.printJob.create({ data: { idemKey, userId: user.id, orderCount: included.length } });
    const now = new Date();
    for (const id of included) {
      const o = await tx.stagedOrder.findUniqueOrThrow({ where: { id }, select: { id: true, orderCode: true, awbNumber: true, activeResiId: true, printCount: true, batches: { where: { batch: { sumber: 'RESI' } }, orderBy: { batchId: 'desc' }, take: 1, select: { batchId: true } } } });
      const first = o.printCount === 0;
      await tx.printEvent.create({
        data: {
          printJobId: j.id, stagedOrderId: o.id, orderCode: o.orderCode, awbNumber: o.awbNumber!, resiFileId: o.activeResiId!,
          batchId: o.batches[0]?.batchId ?? null, userId: user.id, username: user.username, type: first ? 'FIRST_PRINT' : 'REPRINT', createdAt: now,
        },
      });
      await tx.stagedOrder.update({
        where: { id: o.id },
        data: {
          printCount: { increment: 1 },
          printStatus: first ? 'PRINTED' : 'REPRINTED',
          lastPrintedAt: now,
          ...(first ? { firstPrintedAt: now, firstPrintedBy: user.username } : {}),
        },
      });
    }
    // Dicetak dari tombol Print baris batch di Batch History -> Last Print batch itu
    if (batchId) await tx.orderBatch.updateMany({ where: { id: batchId, sumber: 'RESI' }, data: { lastPrintAt: now, lastPrintBy: user.username } });
    return j;
  }).catch(async (e) => {
    if ((e as { code?: string }).code === 'P2002') {
      const j = await prisma.printJob.findUnique({ where: { idemKey } });
      if (j) return j; // klik ganda bersamaan
    }
    throw e;
  });

  const rel = await saveFile(`print/job-${job.id}.pdf`, await merged.save());
  await prisma.printJob.update({ where: { id: job.id }, data: { filePath: rel } });
  return { jobId: job.id, count: included.length, reused: false, skipped: check.invalid };
}
