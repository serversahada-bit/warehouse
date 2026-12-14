import type { Prisma } from '@prisma/client';
import { wibParts } from './format';

/** YYMMDD dari tanggal (WIB, tidak tergantung zona waktu server). */
export function yymmdd(d = new Date()): string {
  const p = wibParts(d);
  return `${String(p.y).slice(-2)}${String(p.m).padStart(2, '0')}${String(p.d).padStart(2, '0')}`;
}

type Tx = Prisma.TransactionClient;

/**
 * Kode request/retur: YYMMDD + prefix + kode produk + urut 2 digit.
 * Contoh: 261125IBGMP01, 261125OBGM02, 261110IBRTSGM01.
 */
export async function nextStockKode(tx: Tx, prefix: 'IB' | 'OB' | 'IBRTS', kodeProduk: string): Promise<string> {
  const base = `${yymmdd()}${prefix}${kodeProduk}`;
  const isRts = prefix === 'IBRTS';
  const existing = isRts
    ? await tx.returRts.findMany({ where: { kode: { startsWith: base } }, select: { kode: true } })
    : await tx.stockRequest.findMany({ where: { kode: { startsWith: base } }, select: { kode: true } });
  // startsWith "…IBGM" juga cocok dengan "…IBGMP", jadi saring yang sisanya murni angka.
  const nums = existing
    .map((r) => r.kode.slice(base.length))
    .filter((s) => /^\d+$/.test(s))
    .map(Number);
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `${base}${String(next).padStart(2, '0')}`;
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
