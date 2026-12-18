import type { Prisma } from '@prisma/client';
import prisma from './db';
import { HttpError } from './auth';

/**
 * Transaksi yang diulang otomatis kalau nomor urut dokumen bentrok atau deadlock, karena beberapa orang bisa menyimpan bersamaan.
 * Di dalam `fn` selalu pakai `tx`, jangan `prisma`: koneksi kedua bisa membuat semua permintaan saling menunggu.
 * Kolom unik `kunci` yang bentrok berarti datanya sudah diproses orang lain -> 409 dengan `pesanKunci`.
 */
export async function transaksi<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>, pesanKunci: string): Promise<T> {
  for (let ke = 1; ; ke++) {
    try {
      return await prisma.$transaction(fn, { maxWait: 10000, timeout: 20000 });
    } catch (e) {
      const { code, meta } = e as { code?: string; meta?: { target?: unknown; code?: string } };
      const target = String(meta?.target);
      if (code === 'P2002' && target.includes('kunci')) throw new HttpError(409, pesanKunci);
      const bentrok = (code === 'P2002' && target.includes('kode')) || code === 'P2034' || (code === 'P2010' && meta?.code === '1213');
      if (!bentrok || ke >= 8) throw e;
      await new Promise((ok) => setTimeout(ok, 20 + Math.random() * 80));
    }
  }
}
