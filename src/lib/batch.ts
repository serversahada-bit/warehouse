// Batch History: satu klik Upload Resi atau satu klik Generate Label = satu batch berisi pesanan yang berhasil diproses.
// Generate Order tidak membuat batch. Satu pesanan bisa ada di beberapa batch (mis. dibuatkan label dulu, resinya menyusul).

import prisma from './db';
import { HttpError } from './auth';
import { yymmdd } from './kode';

export const SUMBER_BATCH = ['RESI', 'LABEL'] as const; // batch lama dari Generate Order (MANUAL/AUTO) tidak ditampilkan
export type SumberBatch = (typeof SUMBER_BATCH)[number];
const PREFIX: Record<SumberBatch, string> = { RESI: 'R', LABEL: 'L' };

// Nomor urut dipakai bersama oleh R dan L, jadi kode unik saja tidak mencegah R…-002 dan L…-002 dibuat bersamaan:
// pembuatan batch diantrekan. Di globalThis karena modul ini bisa dimuat lebih dari sekali (satu per route).
const antrean = globalThis as unknown as { gwBatchAntre?: Promise<unknown> };

/**
 * Batch untuk satu klik. `idemKey` sama (beberapa file dalam satu klik Upload Resi) -> batch yang sama.
 * Dibuat di luar transaksi pemakainya; panggil hapusBatchKosong kalau ternyata tidak ada pesanan yang masuk.
 * Nomor urutnya satu deret per hari untuk kedua jenis: R261215-001, L261215-002, R261215-003.
 */
export function bukaBatch(sumber: SumberBatch, userId: number, idemKey: string | null = null): Promise<{ id: number; kode: string }> {
  const hasil = (antrean.gwBatchAntre ?? Promise.resolve()).then(() => buatBatch(sumber, userId, idemKey));
  antrean.gwBatchAntre = hasil.catch(() => {});
  return hasil;
}

async function buatBatch(sumber: SumberBatch, userId: number, idemKey: string | null): Promise<{ id: number; kode: string }> {
  const hari = `${yymmdd()}-`;
  const base = `${PREFIX[sumber]}${hari}`;
  for (let attempt = 0; attempt < 5; attempt++) {
    const ada = idemKey ? await prisma.orderBatch.findUnique({ where: { idemKey } }) : null;
    if (ada) {
      if (ada.createdById !== userId || ada.sumber !== sumber) throw new HttpError(400, 'Kunci batch tidak valid.');
      return { id: ada.id, kode: ada.kode };
    }
    const hariIni = await prisma.orderBatch.findMany({ where: { OR: SUMBER_BATCH.map((s) => ({ kode: { startsWith: PREFIX[s] + hari } })) }, select: { kode: true } });
    const urut = Math.max(0, ...hariIni.map((b) => Number(b.kode.slice(base.length)) || 0)) + 1;
    try {
      return await prisma.orderBatch.create({ data: { kode: `${base}${String(urut).padStart(3, '0')}`, sumber, createdById: userId, idemKey }, select: { id: true, kode: true } });
    } catch (e) {
      if ((e as { code?: string }).code !== 'P2002') throw e; // nomor / kunci baru saja dipakai proses lain -> coba lagi
    }
  }
  throw new HttpError(409, 'Gagal membuat batch, coba lagi.');
}

export async function hapusBatchKosong(id: number) {
  await prisma.orderBatch.deleteMany({ where: { id, orders: { none: {} } } });
}
