// Pesanan Batal: POS memotong stok saat pesanan dibuat dan tidak mengembalikannya saat pesanan dibatalkan.
// Leader mengecek barangnya lalu mengembalikannya ke Tersedia (KEMBALI), atau menandainya TIDAK_ADA (stok tetap).
// Pesanan marketplace tidak lewat sini: POS mengembalikan stoknya sendiri saat pesanannya dibatalkan.
// Satu pesanan hanya bisa diproses sekali (StokPesanan.kunci). Kalau setelah itu pesanannya aktif lagi di POS, POS tidak
// memotong stoknya ulang, jadi stoknya diambil lagi lewat ambilLagi().

import prisma from './db';
import { HttpError } from './auth';
import { nextNomorHarian } from './kode';
import { applyPosStock, fetchPosOrders, isSoscom, kunciPesananPos, posStatusOf, rawRows, SOURCES, t, warehouseId, type SumberSoscom } from './pos';
import { isiPesanan } from './retur';
import { resetScan } from './scan';
import type { SessionUser } from './session';
import { pastikanTitikAwal } from './stok';
import { transaksi } from './transaksi';
import type { BarangPesanan, PesananBatal, RiwayatBatal } from './types';

const DOBEL = 'Pesanan ini baru saja diproses oleh orang lain.';
const SELESAI = ['KEMBALI', 'TIDAK_ADA'];

type Calon = { source: SumberSoscom; id: number; scannedAt: Date | null; waktu: string };

/** Pesanan batal yang barangnya masih di gudang dan belum diproses Leader. Yang sudah dibawa kurir tidak ikut. */
async function calon(): Promise<Calon[]> {
  await pastikanTitikAwal();
  const out: Calon[] = [];
  for (const source of Object.keys(SOURCES) as SumberSoscom[]) {
    const rows = await rawRows<{ id: number; scannedAt: Date | null; ts: number | string }[]>(prisma,
      `SELECT o.id, w.scannedAt, UNIX_TIMESTAMP(o.updated_at) AS ts
       FROM ${t(SOURCES[source].orders)} o
       LEFT JOIN StagedOrder w ON w.source = '${source}' AND w.posOrderId = o.id
       LEFT JOIN StokPesanan k ON k.kunci = CONCAT('${source}:', o.id)
       WHERE o.warehouse_id = ? AND o.order_status = 'cancelled' AND k.id IS NULL AND w.diambilAt IS NULL`,
      warehouseId(),
    );
    for (const r of rows) out.push({ source, id: Number(r.id), scannedAt: r.scannedAt, waktu: new Date(Number(r.ts) * 1000).toISOString() });
  }
  return out;
}

export const jumlahBatal = async () => (await calon()).length;

const bacaItems = (s: string | null) => (s ? (JSON.parse(s) as BarangPesanan[]) : []);

export async function daftarBatal() {
  const list = await calon();
  const rows: PesananBatal[] = [];
  for (const source of Object.keys(SOURCES) as SumberSoscom[]) {
    const milik = new Map(list.filter((c) => c.source === source).map((c) => [c.id, c]));
    const ids = [...milik.keys()];
    for (let i = 0; i < ids.length; i += 500) {
      for (const o of await fetchPosOrders(source, { ids: ids.slice(i, i + 500) })) {
        const c = milik.get(o.id)!;
        rows.push({ ...isiPesanan(o), scannedAt: c.scannedAt?.toISOString() ?? null, dibatalkan: c.waktu });
      }
    }
  }
  rows.sort((a, b) => b.dibatalkan.localeCompare(a.dibatalkan));

  const include = { user: { select: { name: true } } } as const;
  const berlaku = await prisma.stokPesanan.findMany({ where: { status: { in: SELESAI }, kunci: { not: null } }, include, orderBy: { id: 'desc' } });
  const status = await posStatusOf(berlaku);
  const keJson = (r: (typeof berlaku)[number]): RiwayatBatal => ({
    id: r.id, kode: r.kode, status: r.status as RiwayatBatal['status'], orderCode: r.orderCode, customerName: r.customerName, items: bacaItems(r.items),
    catatan: r.catatan, oleh: r.user?.name ?? '-', createdAt: r.createdAt.toISOString(), posStatus: status.get(`${r.source}:${r.posOrderId}`)?.posStatus ?? null,
  });
  // Yang di-cancel dari Data All memang masih aktif di POS: stoknya diurus lewat Batalkan Cancel di Data All
  const cancelWms = new Set((await prisma.stagedOrder.findMany({ where: { dibatalkanAt: { not: null }, batalKode: { not: null } }, select: { batalKode: true } })).map((o) => o.batalKode));
  const aktifLagi = berlaku.filter((r) => !cancelWms.has(r.kode) && (status.get(`${r.source}:${r.posOrderId}`)?.posStatus ?? 'cancelled') !== 'cancelled').map(keJson);
  const riwayat = await prisma.stokPesanan.findMany({ where: { status: { in: [...SELESAI, 'AKTIF_LAGI'] } }, include, orderBy: { id: 'desc' }, take: 100 });
  return { rows, aktifLagi, riwayat: riwayat.map(keJson) };
}

const urut = (items: BarangPesanan[]) => [...items].sort((a, b) => a.itemType.localeCompare(b.itemType) || a.productId - b.productId); // urutan kunci baris stok yang tetap

export async function prosesBatal(source: unknown, posOrderId: unknown, aksi: 'KEMBALI' | 'TIDAK_ADA', catatan: string | null, me: SessionUser): Promise<string> {
  const id = Number(posOrderId);
  if (typeof source !== 'string' || !isSoscom(source) || !Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Pesanan tidak valid.');
  if (aksi === 'TIDAK_ADA' && !catatan) throw new HttpError(400, 'Keterangan wajib diisi kalau barangnya tidak ada.');
  await pastikanTitikAwal();
  return transaksi(async (tx) => {
    const p = await kunciPesananPos(tx, source, id);
    if (p.order_status !== 'cancelled') throw new HttpError(409, `Status pesanan ${p.order_code} di POS sekarang ${p.order_status}, bukan cancelled.`);
    const kunci = `${source}:${id}`;
    const ada = await tx.stokPesanan.findUnique({ where: { kunci } });
    if (ada) throw new HttpError(409, ada.kode ? `Pesanan ${p.order_code} sudah diproses (${ada.kode}).` : `Pesanan ${p.order_code} sudah batal sebelum penghitungan stok fisik dimulai, jadi tidak diproses di sini.`);
    const w = await tx.stagedOrder.findUnique({ where: { source_posOrderId: { source, posOrderId: id } }, select: { id: true, diambilAt: true } });
    if (w?.diambilAt) throw new HttpError(409, `Paket ${p.order_code} sudah dibawa kurir. Tunggu paketnya kembali.`);
    const [o] = await fetchPosOrders(source, { ids: [id] }, tx); // barisnya sedang dikunci, jadi isinya tidak bisa diubah POS
    const { items, customerName } = isiPesanan(o);
    if (aksi === 'KEMBALI' && !items.length) throw new HttpError(400, `Barang di pesanan ${p.order_code} tidak terdaftar di master POS, jadi tidak ada stok yang bisa dikembalikan.`);

    const kode = await nextNomorHarian('BTL', (awal) => tx.stokPesanan.findMany({ where: { kode: { startsWith: awal } }, select: { kode: true } }));
    await tx.stokPesanan.create({
      data: { kunci, kode, status: aksi, source, posOrderId: id, orderCode: p.order_code, customerName: customerName.slice(0, 150), items: JSON.stringify(items), catatan, userId: me.id },
    });
    if (aksi === 'KEMBALI') {
      for (const i of urut(items)) {
        await applyPosStock(tx, {
          itemType: i.itemType, itemId: i.productId, stockType: 'good', delta: i.qty, refKode: kode, jenis: 'BATAL', userId: me.id, username: me.username,
          keterangan: `Pesanan batal ${p.order_code} dikembalikan ke stok`,
        });
      }
    }
    if (w) await resetScan(tx, w.id, `Pesanan batal, ${aksi === 'KEMBALI' ? 'barangnya dikembalikan ke stok' : 'barangnya tidak ada'} (${kode})`, me.username);
    return kode;
  }, DOBEL);
}

/** Pesanan yang tadinya batal aktif lagi di POS: barang yang sudah dikembalikan dipotong lagi dari Tersedia. */
export async function ambilLagi(id: number, me: SessionUser): Promise<string> {
  return transaksi(async (tx) => {
    const r = await tx.stokPesanan.findUnique({ where: { id } });
    if (!r || !SELESAI.includes(r.status) || !r.kunci || !isSoscom(r.source)) throw new HttpError(409, 'Pesanan ini sudah diproses.');
    if (r.kode && (await tx.stagedOrder.count({ where: { batalKode: r.kode, dibatalkanAt: { not: null } } }))) {
      throw new HttpError(409, `Pesanan ${r.orderCode} di-cancel dari Data All. Kalau mau dikirim lagi, pakai Batalkan Cancel di Data All.`);
    }
    const p = await kunciPesananPos(tx, r.source, r.posOrderId);
    if (p.order_status === 'cancelled') throw new HttpError(409, `Pesanan ${p.order_code} masih berstatus cancelled di POS.`);
    const { count } = await tx.stokPesanan.updateMany({ where: { id, kunci: r.kunci }, data: { kunci: null, status: 'AKTIF_LAGI' } });
    if (!count) throw new HttpError(409, DOBEL);
    for (const i of urut(bacaItems(r.items))) {
      await applyPosStock(tx, {
        itemType: i.itemType, itemId: i.productId, stockType: 'good', delta: -i.qty, refKode: `${r.kode}-AKTIF`, jenis: 'BATAL', userId: me.id, username: me.username,
        keterangan: `Pesanan ${r.orderCode} aktif lagi setelah batal, stok dipotong lagi`,
      });
    }
    return r.orderCode;
  }, DOBEL);
}

// ---------------------------------------------------------------- Cancel dari Data All
// Pesanan ditandai "jangan dikirim" di WMS saja: status POS tidak diubah. Scan-nya dibatalkan, Scan Packing menolaknya,
// dan Serah Terima tidak bisa menandainya Diambil Kurir. Stok dikembalikan seperti Pesanan Batal (StokPesanan KEMBALI,
// kode BTL), jadi kalau nanti Admin juga membatalkannya di POS, pesanan ini tidak muncul lagi di Pesanan Batal.
// Stok TIDAK dikembalikan untuk pesanan marketplace (POS mengembalikannya sendiri saat batal di marketplace) dan gudang
// lain (stoknya belum dikelola WMS).

const DOBEL_CANCEL = 'Pesanan ini baru saja diubah orang lain. Muat ulang halamannya.';

export async function cancelPesanan(id: number, alasan: string, me: SessionUser): Promise<string> {
  await pastikanTitikAwal();
  return transaksi(async (tx) => {
    const o = await tx.stagedOrder.findUnique({ where: { id }, select: { source: true, posOrderId: true, orderCode: true, warehouseId: true, dibatalkanAt: true, diambilAt: true } });
    if (!o) throw new HttpError(404, 'Pesanan tidak ditemukan.');
    if (o.dibatalkanAt) throw new HttpError(409, `Pesanan ${o.orderCode} sudah di-cancel.`);
    if (o.diambilAt) throw new HttpError(409, `Paket ${o.orderCode} sudah dibawa kurir, tidak bisa di-cancel. Tunggu paketnya kembali lalu input lewat Inbound RTS.`);

    let kode: string | null = null;
    let ket = 'Stok tidak berubah';
    if (!isSoscom(o.source)) ket = 'Stok tidak berubah: pesanan marketplace dikembalikan stoknya oleh POS saat batal di marketplace';
    else if (o.warehouseId !== warehouseId()) ket = 'Stok tidak berubah: stok gudang ini belum dikelola WMS';
    else {
      const p = await kunciPesananPos(tx, o.source, o.posOrderId);
      const kunci = `${o.source}:${o.posOrderId}`;
      const ada = await tx.stokPesanan.findUnique({ where: { kunci } });
      if (ada) ket = ada.kode ? `Stok tidak berubah: pesanan ini sudah diproses di Pesanan Batal (${ada.kode})` : 'Stok tidak berubah: pesanan ini sudah keluar / batal sebelum penghitungan stok fisik dimulai';
      else {
        const [po] = await fetchPosOrders(o.source, { ids: [o.posOrderId] }, tx); // barisnya sedang dikunci
        const { items, customerName } = isiPesanan(po);
        if (!items.length) ket = 'Stok tidak berubah: barangnya tidak terdaftar di master POS';
        else {
          kode = await nextNomorHarian('BTL', (awal) => tx.stokPesanan.findMany({ where: { kode: { startsWith: awal } }, select: { kode: true } }));
          await tx.stokPesanan.create({
            data: {
              kunci, kode, status: 'KEMBALI', source: o.source, posOrderId: o.posOrderId, orderCode: p.order_code, customerName: customerName.slice(0, 150),
              items: JSON.stringify(items), catatan: `Cancel dari Data All: ${alasan}`.slice(0, 500), userId: me.id,
            },
          });
          for (const i of urut(items)) {
            await applyPosStock(tx, {
              itemType: i.itemType, itemId: i.productId, stockType: 'good', delta: i.qty, refKode: kode, jenis: 'BATAL', userId: me.id, username: me.username,
              keterangan: `Pesanan ${p.order_code} di-cancel dari Data All, dikembalikan ke stok`,
            });
          }
          ket = `Stok dikembalikan (${kode})`;
        }
      }
    }

    const { count } = await tx.stagedOrder.updateMany({
      where: { id, dibatalkanAt: null, diambilAt: null },
      data: { dibatalkanAt: new Date(), dibatalkanBy: me.username, alasanBatal: alasan.slice(0, 200), batalKode: kode },
    });
    if (!count) throw new HttpError(409, DOBEL_CANCEL);
    await resetScan(tx, id, `Pesanan di-cancel dari Data All: ${alasan}`, me.username);
    return `Pesanan ${o.orderCode} di-cancel. ${ket}.`;
  }, DOBEL_CANCEL);
}

/** Batalkan cancel: pesanan bisa di-scan & dikirim lagi. Stok yang tadinya dikembalikan dipotong lagi. */
export async function pulihkanPesanan(id: number, me: SessionUser): Promise<string> {
  return transaksi(async (tx) => {
    const o = await tx.stagedOrder.findUnique({ where: { id }, select: { orderCode: true, dibatalkanAt: true, batalKode: true } });
    if (!o) throw new HttpError(404, 'Pesanan tidak ditemukan.');
    if (!o.dibatalkanAt) throw new HttpError(409, `Pesanan ${o.orderCode} tidak sedang di-cancel.`);

    let ket = 'Stok tidak berubah';
    const r = o.batalKode ? await tx.stokPesanan.findUnique({ where: { kode: o.batalKode } }) : null;
    if (r?.kunci && r.status === 'KEMBALI' && isSoscom(r.source)) {
      await kunciPesananPos(tx, r.source, r.posOrderId);
      const { count } = await tx.stokPesanan.updateMany({ where: { id: r.id, kunci: r.kunci }, data: { kunci: null, status: 'AKTIF_LAGI' } });
      if (!count) throw new HttpError(409, DOBEL_CANCEL);
      for (const i of urut(bacaItems(r.items))) {
        await applyPosStock(tx, {
          itemType: i.itemType, itemId: i.productId, stockType: 'good', delta: -i.qty, refKode: `${r.kode}-AKTIF`, jenis: 'BATAL', userId: me.id, username: me.username,
          keterangan: `Cancel pesanan ${r.orderCode} dibatalkan, stok dipotong lagi`,
        });
      }
      ket = `Stok dipotong lagi (${r.kode})`;
    }

    const { count } = await tx.stagedOrder.updateMany({
      where: { id, dibatalkanAt: { not: null } },
      data: { dibatalkanAt: null, dibatalkanBy: null, alasanBatal: null, batalKode: null },
    });
    if (!count) throw new HttpError(409, DOBEL_CANCEL);
    return `Cancel pesanan ${o.orderCode} dibatalkan, pesanannya bisa di-scan lagi. ${ket}.`;
  }, DOBEL_CANCEL);
}
