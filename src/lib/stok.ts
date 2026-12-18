// Stok fisik gudang ini (POS_WAREHOUSE_ID): dihitung, tidak disimpan, supaya tidak ada dua angka yang bisa berselisih.
//   Tersedia = good stock di POS (POS memotongnya saat pesanan dibuat)
//   Diproses = barang pesanan yang belum di-scan di Scan Packing, jadi masih ada di rak
//   Batal    = barang pesanan batal yang belum di-scan. POS tidak mengembalikan stoknya; menunggu Leader (Pesanan Batal)
//   Total    = Tersedia + Diproses + Batal = yang seharusnya ada di rak. Turun saat paket di-scan, bukan saat pesanan masuk.
// Paket yang di POS sudah shipped / completed / rts dianggap sudah keluar walaupun lupa di-scan.
//
// Pesanan marketplace: POS hanya memotong stoknya kalau dipilih saat upload (stock_state = deducted), jadi hanya itu yang masuk Diproses.
// Yang batal sebelum dikirim dikembalikan sendiri oleh POS, jadi tidak pernah masuk Batal maupun menu Pesanan Batal.
//
// Tabel StokPesanan menandai pesanan yang hitungannya khusus:
//   LAMA       : sudah keluar gudang sebelum fitur ini dipakai (tidak pernah di-scan) -> tidak dihitung, apa pun statusnya nanti
//   LAMA_BATAL : sudah batal sebelum fitur ini dipakai -> tidak masuk Batal; sisanya dibereskan opname pertama
//   KEMBALI    : pesanan batal yang barangnya sudah dikembalikan ke Tersedia
//   TIDAK_ADA  : pesanan batal yang barangnya tidak ada di gudang
// KEMBALI / TIDAK_ADA yang pesanannya aktif lagi tidak masuk Diproses sampai stoknya diambil lagi (POS tidak memotongnya ulang).

import { Prisma, type PrismaClient } from '@prisma/client';
import prisma from './db';
import { diprosesMarketplace, giftIdOf, listGifts, listProducts, lupaScanMarketplace, SOURCES, t, warehouseId, type ItemType, type PosGift, type PosProduct, type SumberSoscom } from './pos';
import { MARKETPLACE } from './types';

type Db = PrismaClient | Prisma.TransactionClient;

/** Masih di gudang selama belum di-scan. `problem` di POS = pembayaran ditolak, sebelum dikirim. */
export const STATUS_DI_GUDANG = ['pending', 'paid', 'processing', 'ready_to_ship', 'problem'];
const STATUS_KELUAR = ['shipped', 'completed', 'rts'];
const kutip = (a: string[]) => a.map((s) => `'${s}'`).join(',');

const KUNCI_AWAL = 'AWAL';

/** Sekali seumur database: tandai pesanan yang sudah keluar / batal sebelum penghitungan stok fisik dimulai. */
export async function pastikanTitikAwal() {
  if (await prisma.stokPesanan.findUnique({ where: { kunci: KUNCI_AWAL }, select: { id: true } })) return;
  try {
    await prisma.$transaction(async (tx) => {
      await tx.stokPesanan.create({ data: { kunci: KUNCI_AWAL, status: 'AWAL', source: '-', posOrderId: 0, orderCode: '-' } });
      for (const source of Object.keys(SOURCES) as SumberSoscom[]) {
        await tx.$executeRawUnsafe(
          `INSERT IGNORE INTO StokPesanan (kunci, status, source, posOrderId, orderCode)
           SELECT CONCAT('${source}:', o.id), IF(o.order_status = 'cancelled', 'LAMA_BATAL', 'LAMA'), '${source}', o.id, o.order_code
           FROM ${t(SOURCES[source].orders)} o WHERE o.warehouse_id = ? AND o.order_status IN (${kutip([...STATUS_KELUAR, 'cancelled'])})`,
          warehouseId(),
        );
      }
    }, { timeout: 60000 });
  } catch (e) {
    if ((e as { code?: string }).code !== 'P2002') throw e; // baru saja dibuat proses lain
  }
}

/** Antrean pengubah stok fisik yang tidak boleh berjalan bersamaan (opname). Panggil sebelum membaca apa pun di transaksinya. */
export async function kunciStokFisik(tx: Prisma.TransactionClient) {
  await tx.$queryRaw`SELECT id FROM StokPesanan WHERE kunci = ${KUNCI_AWAL} FOR UPDATE`;
}

export const kunciBarang = (i: { itemType: string; id: number }) => `${i.itemType}:${i.id}`;

/** pcs Diproses & Batal per barang ("product:1" / "gift:30"). */
async function diPesanan(db: Db): Promise<Map<string, { diproses: number; batal: number }>> {
  const out = new Map<string, { diproses: number; batal: number }>();
  for (const source of Object.keys(SOURCES) as SumberSoscom[]) {
    const s = SOURCES[source];
    for (const items of s.items) {
      const rows = await db.$queryRawUnsafe<{ itemType: ItemType; id: number | null; diproses: unknown; batal: unknown }[]>(
        `SELECT x.itemType, x.id, SUM(IF(x.batal, 0, x.qty)) AS diproses, SUM(IF(x.batal, x.qty, 0)) AS batal FROM (
           SELECT IF(oi.is_gift = 1, 'gift', 'product') AS itemType, IF(oi.is_gift = 1, ${giftIdOf('oi')}, oi.product_id) AS id,
                  oi.qty, o.order_status = 'cancelled' AS batal
           FROM ${t(items)} oi JOIN ${t(s.orders)} o ON o.id = oi.order_id
           LEFT JOIN StagedOrder w ON w.source = '${source}' AND w.posOrderId = o.id
           LEFT JOIN StokPesanan k ON k.kunci = CONCAT('${source}:', o.id)
           WHERE o.warehouse_id = ? AND oi.qty > 0 AND w.scannedAt IS NULL
             AND ((o.order_status IN (${kutip(STATUS_DI_GUDANG)}) AND (k.id IS NULL OR k.status = 'LAMA_BATAL'))
               OR (o.order_status = 'cancelled' AND k.id IS NULL))
         ) x WHERE x.id IS NOT NULL GROUP BY x.itemType, x.id`,
        warehouseId(),
      );
      for (const r of rows) {
        const k = kunciBarang({ itemType: r.itemType, id: Number(r.id) });
        const ada = out.get(k) ?? { diproses: 0, batal: 0 };
        out.set(k, { diproses: ada.diproses + Number(r.diproses), batal: ada.batal + Number(r.batal) });
      }
    }
  }
  for (const r of await diprosesMarketplace(db)) {
    const k = kunciBarang({ itemType: 'product', id: r.productId });
    const ada = out.get(k) ?? { diproses: 0, batal: 0 };
    out.set(k, { ...ada, diproses: ada.diproses + r.qty });
  }
  return out;
}

export type StokRinci = { diproses: number; batal: number; total: number };
const rinci = (i: { stock: number }, p?: { diproses: number; batal: number }): StokRinci => {
  const { diproses, batal } = p ?? { diproses: 0, batal: 0 };
  return { diproses, batal, total: i.stock + diproses + batal };
};

type Filter = { q?: string; status?: 'active' | 'inactive' | 'all' };
/** Stok POS + rinciannya dibaca dari satu keadaan yang sama, walaupun ada pesanan yang masuk di saat bersamaan. */
const serentak = <T>(db: Db | undefined, fn: (db: Db) => Promise<T>) => (db ? fn(db) : prisma.$transaction((tx) => fn(tx), { maxWait: 10000, timeout: 15000 }));

export async function produkDenganStok(f: Filter = {}, db?: Db): Promise<(PosProduct & StokRinci)[]> {
  await pastikanTitikAwal();
  return serentak(db, async (d) => {
    const p = await listProducts(f, d);
    const m = await diPesanan(d);
    return p.map((x) => ({ ...x, ...rinci(x, m.get(`product:${x.id}`)) }));
  });
}

export async function hadiahDenganStok(f: Filter = {}, db?: Db): Promise<(PosGift & StokRinci)[]> {
  await pastikanTitikAwal();
  return serentak(db, async (d) => {
    const g = await listGifts(f, d);
    const m = await diPesanan(d);
    return g.map((x) => ({ ...x, ...rinci(x, m.get(`gift:${x.id}`)) }));
  });
}

/** Pesanan yang di POS sudah shipped / completed tapi tidak pernah di-scan, sejak fitur ini dipakai. */
export async function lupaScan(hari = 14) {
  await pastikanTitikAwal();
  const out: { source: string; orderCode: string; posStatus: string; noResi: string | null; courierName: string | null; waktu: string }[] = [];
  type Baris = { order_code: string; order_status: string; resi: string | null; kurir: string | null; ts: number | bigint | string };
  const tambah = (source: string, rows: Baris[]) => {
    for (const r of rows) out.push({ source, orderCode: r.order_code, posStatus: r.order_status, noResi: r.resi, courierName: r.kurir, waktu: new Date(Number(r.ts) * 1000).toISOString() });
  };
  tambah(MARKETPLACE, await lupaScanMarketplace(hari));
  for (const source of Object.keys(SOURCES) as SumberSoscom[]) {
    const s = SOURCES[source];
    const rows = await prisma.$queryRawUnsafe<Baris[]>(
      `SELECT o.order_code, o.order_status, UNIX_TIMESTAMP(o.updated_at) AS ts,
              (SELECT MAX(NULLIF(sh.tracking_number, '')) FROM ${t(s.ship)} sh WHERE sh.order_id = o.id) AS resi,
              (SELECT MAX(sh.courier_name) FROM ${t(s.ship)} sh WHERE sh.order_id = o.id) AS kurir
       FROM ${t(s.orders)} o
       LEFT JOIN StagedOrder w ON w.source = '${source}' AND w.posOrderId = o.id
       LEFT JOIN StokPesanan k ON k.kunci = CONCAT('${source}:', o.id)
       WHERE o.warehouse_id = ? AND o.order_status IN ('shipped', 'completed') AND w.scannedAt IS NULL AND k.id IS NULL
         AND o.updated_at >= NOW() - INTERVAL ? DAY
       ORDER BY o.updated_at DESC LIMIT 300`,
      warehouseId(), hari,
    );
    tambah(source, rows);
  }
  return out.sort((a, b) => b.waktu.localeCompare(a.waktu));
}
