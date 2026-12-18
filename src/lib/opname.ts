// Stock Opname: hitungan fisik di rak dibandingkan dengan Total (fisik) dari stok.ts, bukan dengan stok POS saja.
//  - Semua cocok, atau di-input Leader -> langsung APPROVED. Ada selisih dari Packer -> PENDING sampai Leader setuju.
//  - Yang diterapkan ke stok POS adalah SELISIHNYA (fisik - sistem saat dihitung), bukan angka fisiknya, jadi pesanan
//    yang masuk setelah penghitungan tidak ikut tertimpa.
//  - Hanya boleh ada satu opname PENDING, supaya selisih yang sama tidak dikoreksi dua kali.

import type { Prisma } from '@prisma/client';
import prisma from './db';
import { HttpError } from './auth';
import { CAN } from './access';
import { todayInput } from './format';
import { nextNomorHarian } from './kode';
import { applyPosStock, isItemType, warehouseId, type ItemType } from './pos';
import { daftarPaket } from './scan';
import type { SessionUser } from './session';
import { hadiahDenganStok, kunciBarang, kunciStokFisik, pastikanTitikAwal, produkDenganStok } from './stok';
import { transaksi } from './transaksi';
import { janganKirim, type BarangOpname, type BandingOpname } from './types';

type Tx = Prisma.TransactionClient;
type Sistem = Omit<BandingOpname, 'fisikGood' | 'fisikBad'>;

const DOBEL = 'Opname ini baru saja diproses oleh orang lain.';
export const opnameInclude = {
  items: { orderBy: { id: 'asc' } },
  createdBy: { select: { id: true, name: true } },
  confirmedBy: { select: { name: true } },
} satisfies Prisma.StockOpnameInclude;

/**
 * Semua barang yang dihitung saat opname beserta angka sistemnya. Hadiah yang terhubung ke Produk Utama adalah barang
 * yang sama di rak, jadi dihitung bersama produknya dan selisihnya masuk ke stok produk.
 */
async function angkaSistem(tx: Tx): Promise<Sistem[]> {
  const produk = await produkDenganStok({ status: 'all' }, tx);
  const hadiah = await hadiahDenganStok({ status: 'all' }, tx);
  const idProduk = new Set(produk.map((p) => p.id));
  const menyatu = hadiah.filter((h) => h.linked_product_id && idProduk.has(h.linked_product_id));
  const out: Sistem[] = [];
  for (const p of produk) {
    const versi = menyatu.filter((h) => h.linked_product_id === p.id);
    const versiHadiah = versi.reduce((n, h) => n + h.total, 0);
    const b: Sistem = {
      itemType: 'product', productId: p.id, nama: p.product_name, sku: p.sku, denganHadiah: versi.length > 0,
      tersedia: p.stock, diproses: p.diproses, batal: p.batal, versiHadiah, sistemGood: p.total + versiHadiah, sistemBad: p.bad_stock + versi.reduce((n, h) => n + h.bad_stock, 0),
    };
    if (p.status === 'active' || b.sistemGood || b.sistemBad) out.push(b);
  }
  for (const h of hadiah) {
    if (menyatu.includes(h) || (h.status !== 'active' && !h.total && !h.bad_stock)) continue;
    out.push({
      itemType: 'gift', productId: h.id, nama: h.gift_name, sku: h.sku, denganHadiah: false,
      tersedia: h.stock, diproses: h.diproses, batal: h.batal, versiHadiah: 0, sistemGood: h.total, sistemBad: h.bad_stock,
    });
  }
  return out;
}

/** Semua angka dibaca dari satu keadaan yang sama. */
const bacaSistem = () => prisma.$transaction((tx) => angkaSistem(tx), { maxWait: 10000, timeout: 15000 });

/** Daftar barang untuk lembar hitung, TANPA angka sistem supaya barangnya benar-benar dihitung. */
export async function barangOpname(): Promise<BarangOpname[]> {
  return (await bacaSistem()).map(({ itemType, productId, nama, sku, denganHadiah }) => ({ itemType, productId, nama, sku, denganHadiah }));
}

/** Paket gudang ini yang resi / labelnya dibuat hari ini tapi belum di-scan. */
export async function belumScanHariIni(): Promise<number> {
  const { rows } = await daftarPaket(todayInput(), [warehouseId()]);
  return rows.filter((o) => !o.scannedAt && !janganKirim(o)).length;
}

type Isian = { itemType: ItemType; productId: number; good: number; bad: number; keterangan: string | null; sistemGood: unknown; sistemBad: unknown };

function bacaIsian(items: unknown): Isian[] {
  if (!Array.isArray(items) || !items.length || items.length > 1000) throw new HttpError(400, 'Belum ada barang yang dihitung.');
  const out = new Map<string, Isian>();
  for (const i of items as (Record<string, unknown> | null)[]) {
    const itemType = i?.itemType;
    const productId = Number(i?.productId);
    const [good, bad] = [i?.good, i?.bad ?? 0].map((v) => (typeof v === 'number' ? v : NaN));
    if (!isItemType(itemType) || !Number.isInteger(productId) || productId <= 0) throw new HttpError(400, 'Barang tidak valid, muat ulang halaman.');
    if (![good, bad].every((n) => Number.isInteger(n) && n >= 0 && n <= 10_000_000)) throw new HttpError(400, 'Jumlah fisik harus angka bulat, minimal 0.');
    const k = kunciBarang({ itemType, id: productId });
    if (out.has(k)) throw new HttpError(400, 'Ada barang yang terisi dua kali, muat ulang halaman.');
    out.set(k, { itemType, productId, good, bad, keterangan: String(i?.keterangan ?? '').trim().slice(0, 300) || null, sistemGood: i?.sistemGood, sistemBad: i?.sistemBad });
  }
  return [...out.values()];
}

function bandingkan(isian: Isian[], sistem: Sistem[]): BandingOpname[] {
  const peta = new Map(sistem.map((b) => [kunciBarang({ itemType: b.itemType, id: b.productId }), b]));
  return isian.map((i) => {
    const b = peta.get(kunciBarang({ itemType: i.itemType, id: i.productId }));
    if (!b) throw new HttpError(409, 'Daftar barang berubah, muat ulang halaman.');
    return { ...b, fisikGood: i.good, fisikBad: i.bad };
  });
}

type Angka = { sistemGood: number; sistemBad: number; fisikGood: number; fisikBad: number };
const beda = (b: Angka) => b.fisikGood !== b.sistemGood || b.fisikBad !== b.sistemBad;

async function tolakKalauAdaPending(db: Tx) {
  const p = await db.stockOpname.findFirst({ where: { status: 'PENDING' }, select: { kode: true } });
  if (p) throw new HttpError(409, `Opname ${p.kode} masih menunggu keputusan Leader. Selesaikan dulu sebelum membuat yang baru.`);
}

/** Bandingkan hitungan dengan sistem. Tidak menyimpan apa pun. */
export async function cekOpname(items: unknown): Promise<BandingOpname[]> {
  const isian = bacaIsian(items);
  await tolakKalauAdaPending(prisma);
  return bandingkan(isian, await bacaSistem());
}

async function terapkan(tx: Tx, o: { kode: string; items: (Angka & { itemType: string; productId: number; keterangan: string | null })[] }, me: SessionUser) {
  for (const i of [...o.items].sort((a, b) => a.itemType.localeCompare(b.itemType) || a.productId - b.productId)) {
    for (const [stockType, sistem, fisik] of [['good', i.sistemGood, i.fisikGood], ['bad', i.sistemBad, i.fisikBad]] as const) {
      if (fisik === sistem) continue;
      await applyPosStock(tx, {
        itemType: i.itemType === 'gift' ? 'gift' : 'product', itemId: i.productId, stockType, delta: fisik - sistem, refKode: o.kode, jenis: 'OPNAME', userId: me.id, username: me.username,
        keterangan: `Stock opname: sistem ${sistem}, fisik ${fisik}${i.keterangan ? ` - ${i.keterangan}` : ''}`,
      });
    }
  }
}

export async function simpanOpname(items: unknown, me: SessionUser) {
  const isian = bacaIsian(items);
  await pastikanTitikAwal();
  const belumScan = await belumScanHariIni();
  return transaksi(async (tx) => {
    await kunciStokFisik(tx);
    await tolakKalauAdaPending(tx);
    const baris = bandingkan(isian, await angkaSistem(tx)).map((b, n) => {
      const i = isian[n];
      // Yang disimpan harus sama dengan perbandingan yang dilihat pengisi
      if (i.sistemGood !== b.sistemGood || i.sistemBad !== b.sistemBad) {
        throw new HttpError(409, `Angka sistem ${b.nama} berubah selagi Anda mengisi (ada scan, inbound, outbound, atau retur). Bandingkan lagi.`);
      }
      if (beda(b) && !i.keterangan) throw new HttpError(400, `${b.nama} selisih, keterangannya wajib diisi.`);
      return {
        itemType: b.itemType, productId: b.productId, productSku: (b.sku ?? '-').slice(0, 100), productName: b.nama.slice(0, 150), tersedia: b.tersedia, diproses: b.diproses, batal: b.batal,
        versiHadiah: b.versiHadiah, sistemGood: b.sistemGood, sistemBad: b.sistemBad, fisikGood: b.fisikGood, fisikBad: b.fisikBad, keterangan: beda(b) ? i.keterangan : null,
      };
    });
    const selisih = baris.some(beda);
    const langsung = !selisih || CAN.approveOpname(me.role);
    const kode = await nextNomorHarian('OPN', (awal) => tx.stockOpname.findMany({ where: { kode: { startsWith: awal } }, select: { kode: true } }));
    const o = await tx.stockOpname.create({
      data: {
        kode, belumScan, createdById: me.id, items: { create: baris },
        ...(langsung ? { status: 'APPROVED' as const, confirmedAt: new Date(), confirmedById: selisih ? me.id : null } : {}),
      },
      include: opnameInclude,
    });
    if (langsung && selisih) await terapkan(tx, o, me);
    return { opname: o, selisih };
  }, DOBEL);
}

/** Leader menyetujui (selisih diterapkan ke stok POS) atau menolak (stok tetap, dihitung ulang). */
export async function putuskanOpname(id: number, action: unknown, alasan: string | null, me: SessionUser) {
  if (action !== 'APPROVE' && action !== 'REJECT') throw new HttpError(400, 'Pilih Approve atau Tolak.');
  if (action === 'REJECT' && !alasan) throw new HttpError(400, 'Alasan penolakan wajib diisi.');
  await pastikanTitikAwal();
  return transaksi(async (tx) => {
    await kunciStokFisik(tx);
    const o = await tx.stockOpname.findUnique({ where: { id }, include: { items: true } });
    if (!o) throw new HttpError(404, 'Opname tidak ditemukan.');
    const { count } = await tx.stockOpname.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: action === 'APPROVE' ? 'APPROVED' : 'REJECTED', confirmedById: me.id, confirmedAt: new Date(), catatanWh: alasan },
    });
    if (!count) throw new HttpError(409, `Opname ${o.kode} sudah diproses.`);
    if (action === 'APPROVE') await terapkan(tx, o, me);
    return o.kode;
  }, DOBEL);
}

/** Pengisi (atau Leader) menarik opname yang belum diputuskan, mis. salah ketik. */
export async function hapusOpname(id: number, me: SessionUser) {
  const o = await prisma.stockOpname.findUnique({ where: { id } });
  if (!o) throw new HttpError(404, 'Opname tidak ditemukan.');
  if (!CAN.approveOpname(me.role) && o.createdById !== me.id) throw new HttpError(403, 'Anda hanya bisa menghapus opname yang Anda isi sendiri.');
  const { count } = await prisma.stockOpname.deleteMany({ where: { id, status: 'PENDING' } });
  if (!count) throw new HttpError(409, `Opname ${o.kode} sudah diproses, tidak bisa dihapus.`);
  return o.kode;
}
