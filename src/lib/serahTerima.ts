// Serah Terima Kurir: paket yang sudah di-scan ditandai "Diambil Kurir" saat kurirnya datang.
// Hanya catatan WMS (StagedOrder.diambilAt): status POS dan stok tidak berubah, karena stok fisik sudah turun saat scan.

import prisma from './db';
import { HttpError } from './auth';
import { WIB_MS, dateOnly } from './format';
import { gudangDiSini, posStatusOf } from './pos';
import { paketJson, paketSelect, pilihGudang } from './scan';
import { janganKirim } from './types';

const kunci = (o: { source: string; posOrderId: number }) => `${o.source}:${o.posOrderId}`;

/** Paketnya pasti sudah sampai / kembali, jadi tidak lagi menunggu kurir walaupun lupa ditandai. */
const LEWAT = ['completed', 'rts'];

/** Semua paket yang menunggu kurir (tanggal berapa pun) + yang diambil pada tanggal itu (WIB). */
export async function daftarSerahTerima(tanggal: string, gudangIds: number[]) {
  const mulai = dateOnly(tanggal).getTime() - WIB_MS;
  const warehouses = await gudangDiSini();
  const gudang = { warehouseId: { in: pilihGudang(gudangIds, warehouses) } };
  const [tunggu, ambil] = await Promise.all([
    prisma.stagedOrder.findMany({ where: { scannedAt: { not: null }, diambilAt: null, ...gudang }, orderBy: { scannedAt: 'asc' }, select: paketSelect }),
    prisma.stagedOrder.findMany({ where: { diambilAt: { gte: new Date(mulai), lt: new Date(mulai + 86400000) }, ...gudang }, orderBy: [{ diambilAt: 'desc' }, { id: 'desc' }], select: paketSelect }),
  ]);
  const nama = new Map(warehouses.map((w) => [w.id, w.name]));
  // Status dibaca langsung dari POS: pesanan bisa batal setelah paketnya di-scan
  const status = await posStatusOf(tunggu);
  return {
    warehouses,
    menunggu: tunggu.map((o) => paketJson({ ...o, ...status.get(kunci(o)) }, nama)).filter((o) => !LEWAT.includes(o.posStatus)),
    diambil: ambil.map((o) => paketJson(o, nama)),
  };
}

/** Angka di menu Serah Terima Kurir: paket di daftar Menunggu Kurir (sudah di-scan, belum diambil), semua gudang yang dikemas di sini. */
export async function jumlahMenungguKurir(): Promise<number> {
  const warehouses = await gudangDiSini();
  const tunggu = await prisma.stagedOrder.findMany({
    where: { scannedAt: { not: null }, diambilAt: null, warehouseId: { in: warehouses.map((w) => w.id) } },
    select: { source: true, posOrderId: true, posStatus: true },
  });
  if (!tunggu.length) return 0;
  const status = await posStatusOf(tunggu);
  return tunggu.filter((o) => !LEWAT.includes(status.get(kunci(o))?.posStatus ?? o.posStatus)).length;
}

export async function tandaiDiambil(ids: unknown, username: string) {
  const daftar = Array.isArray(ids) ? [...new Set(ids.map(Number))] : [];
  if (!daftar.length || daftar.length > 2000 || daftar.some((n) => !Number.isInteger(n) || n <= 0)) throw new HttpError(400, 'Pilih paketnya dulu.');
  const orders = await prisma.stagedOrder.findMany({
    where: { id: { in: daftar }, scannedAt: { not: null }, diambilAt: null },
    select: { id: true, source: true, posOrderId: true, orderCode: true, posStatus: true, mpStatus: true, dibatalkanAt: true },
  });
  const status = await posStatusOf(orders);
  const jangan = orders.filter((o) => janganKirim({ ...o, ...status.get(kunci(o)) }));
  const boleh = orders.filter((o) => !jangan.includes(o)).map((o) => o.id);

  const waktu = new Date();
  const jumlah = !boleh.length ? 0 : await prisma.$transaction(async (tx) => {
    const { count } = await tx.stagedOrder.updateMany({ where: { id: { in: boleh }, scannedAt: { not: null }, diambilAt: null, dibatalkanAt: null }, data: { diambilAt: waktu, diambilBy: username } });
    const kena = await tx.stagedOrder.findMany({ where: { id: { in: boleh }, diambilAt: waktu, diambilBy: username }, select: { id: true } });
    await tx.scanEvent.createMany({ data: kena.map((o) => ({ stagedOrderId: o.id, aksi: 'AMBIL', username })) });
    return count;
  }, { timeout: 20000 });
  return { jumlah, dilewati: daftar.length - jumlah, jangan: jangan.map((o) => o.orderCode) };
}

/** Leader membatalkan tanda "Diambil Kurir" yang salah; paketnya kembali ke Menunggu Kurir. */
export async function batalDiambil(id: number, username: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.stagedOrder.updateMany({ where: { id, diambilAt: { not: null } }, data: { diambilAt: null, diambilBy: null } });
    if (count) await tx.scanEvent.create({ data: { stagedOrderId: id, aksi: 'BTL_AMBIL', username, catatan: 'Dibatalkan Leader' } });
    return count > 0;
  });
}
