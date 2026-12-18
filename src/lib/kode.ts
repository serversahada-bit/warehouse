import type { Prisma } from '@prisma/client';
import { wibParts } from './format';

/** YYMMDD dari tanggal (WIB, tidak tergantung zona waktu server). */
export function yymmdd(d = new Date()): string {
  const p = wibParts(d);
  return `${String(p.y).slice(-2)}${String(p.m).padStart(2, '0')}${String(p.d).padStart(2, '0')}`;
}

type Tx = Prisma.TransactionClient;

/**
 * Kode request: YYMMDD + prefix + kode produk + urut 2 digit.
 * Contoh: 261125IBGMP01, 261125OBGM02.
 */
export async function nextStockKode(tx: Tx, prefix: 'IB' | 'OB', kodeProduk: string): Promise<string> {
  const base = `${yymmdd()}${prefix}${kodeProduk}`;
  const existing = await tx.stockRequest.findMany({ where: { kode: { startsWith: base } }, select: { kode: true } });
  // startsWith "…IBGM" juga cocok dengan "…IBGMP", jadi saring yang sisanya murni angka.
  const nums = existing
    .map((r) => r.kode.slice(base.length))
    .filter((s) => /^\d+$/.test(s))
    .map(Number);
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `${base}${String(next).padStart(2, '0')}`;
}

/** Kode retur, satu per paket: 261216IBRTS-001. */
export async function nextReturKode(tx: Tx): Promise<string> {
  return nextNomorHarian('IBRTS', (awal) => tx.returRts.findMany({ where: { kode: { startsWith: awal } }, select: { kode: true } }));
}

/** Nomor urut per hari dengan awalan dokumen: 261216OPN-001. `cari` mengembalikan kode yang sudah dipakai dengan awalan itu. */
export async function nextNomorHarian(prefix: string, cari: (awal: string) => Promise<{ kode: string | null }[]>): Promise<string> {
  const awal = `${yymmdd()}${prefix}-`;
  const next = Math.max(0, ...(await cari(awal)).map((r) => Number(r.kode?.slice(awal.length)) || 0)) + 1;
  return `${awal}${String(next).padStart(3, '0')}`;
}

/**
 * Kode barang untuk ID dokumen. Produk: product_code (GM, GMP...). Hadiah: "HDH" + id + "-" supaya
 * tidak bentrok dengan produk dan urutan 2 digit di belakangnya tetap terbaca (261203IBHDH30-01).
 */
export function kodeItem(i: { itemType: 'product' | 'gift'; id: number; code: string | null; sku: string | null }): string {
  return i.itemType === 'gift' ? `HDH${i.id}-` : kodeProduk({ product_code: i.code, sku: i.sku });
}

/** Kode produk untuk ID dokumen: product_code POS (GM, GMP...) atau huruf depan SKU. */
export function kodeProduk(p: { product_code: string | null; sku: string | null }): string {
  const raw = (p.product_code || p.sku?.match(/^[A-Za-z]+/)?.[0] || 'PRD').toUpperCase();
  return raw.replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'PRD';
}
