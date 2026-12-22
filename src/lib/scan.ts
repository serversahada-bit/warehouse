// Scan Packing: packer men-scan barcode paket (nomor resi kurir, atau Order ID di label internal).
// Dicatat per pesanan, bukan per batch. Tidak mengubah status apa pun di POS.
// Hanya untuk paket yang dikemas di sini (gudangDiSini): gudang lain berhenti di Batch History.

import type { Prisma } from '@prisma/client';
import prisma from './db';
import { SUMBER_BATCH } from './batch';
import { WIB_MS, dateOnly, tglJam } from './format';
import { fetchPosOrders, gudangDiSini, isSource, listWarehouses } from './pos';
import { stagedWhere } from './staged';
import { janganKirim, MARKETPLACE, type HasilScan, type PaketScan } from './types';

export const paketSelect = {
  id: true, source: true, posOrderId: true, orderCode: true, awbNumber: true, customerName: true, courierName: true, posStatus: true, mpStatus: true, marketplace: true, warehouseId: true,
  matchStatus: true, labelCount: true, scannedAt: true, scannedBy: true, diambilAt: true, diambilBy: true, dibatalkanAt: true, dibatalkanBy: true, alasanBatal: true,
  items: { select: { id: true, sku: true, productName: true, qty: true, isGift: true } },
  batches: { where: { batch: { sumber: { in: [...SUMBER_BATCH] } } }, orderBy: { batchId: 'desc' }, select: { batch: { select: { kode: true, createdAt: true } } } },
} satisfies Prisma.StagedOrderSelect;
type Baris = Prisma.StagedOrderGetPayload<{ select: typeof paketSelect }>;

export const paketJson = (o: Baris, gudang: Map<number, string>): PaketScan => ({
  id: o.id, orderCode: o.orderCode, awbNumber: o.awbNumber, customerName: o.customerName, courierName: o.courierName, posStatus: o.posStatus, mpStatus: o.mpStatus, source: o.source,
  warehouseId: o.warehouseId, warehouseName: o.warehouseId ? gudang.get(o.warehouseId) ?? `Gudang #${o.warehouseId}` : null, items: o.items,
  batches: o.batches.map(({ batch: b }) => ({ kode: b.kode, createdAt: b.createdAt.toISOString() })),
  scannedAt: o.scannedAt?.toISOString() ?? null, scannedBy: o.scannedBy, diambilAt: o.diambilAt?.toISOString() ?? null, diambilBy: o.diambilBy,
  dibatalkanAt: o.dibatalkanAt?.toISOString() ?? null, dibatalkanBy: o.dibatalkanBy, alasanBatal: o.alasanBatal,
});

/** Pilihan gudang dari halaman, dibatasi ke gudang yang dikemas di sini. Tanpa pilihan = semuanya. */
export const pilihGudang = (dipilih: number[], disini: { id: number }[]) => {
  const ids = disini.map((w) => w.id);
  const cocok = ids.filter((id) => dipilih.includes(id));
  return cocok.length ? cocok : ids;
};

/** Semua paket yang resi / labelnya dibuat pada tanggal itu (WIB), di gudang yang dipilih. */
export async function daftarPaket(tanggal: string, gudangIds: number[]) {
  const mulai = dateOnly(tanggal).getTime() - WIB_MS;
  const warehouses = await gudangDiSini();
  const nama = new Map(warehouses.map((w) => [w.id, w.name]));
  const rows = await prisma.stagedOrder.findMany({
    where: {
      // Pesanan yang resinya dilepas (kembali ke processing) tidak ikut sampai diproses lagi
      ...stagedWhere({ proses: 'SUDAH', denganDiambil: true, gudang: pilihGudang(gudangIds, warehouses) }),
      batches: { some: { batch: { sumber: { in: [...SUMBER_BATCH] }, createdAt: { gte: new Date(mulai), lt: new Date(mulai + 86400000) } } } },
    },
    orderBy: { id: 'asc' },
    select: paketSelect,
  });
  return { warehouses, rows: rows.map((o) => paketJson(o, nama)) };
}

/** Alat scan bisa menambah spasi / karakter kontrol. */
export const bersihKode = (mentah: string) => mentah.replace(/[\s\x00-\x1f]+/g, '').slice(0, 100);

/** `alasanPerbarui` diisi = paket yang sudah di-scan diganti waktu & packer-nya dengan yang sekarang, alasannya dicatat di riwayat. Stok dan jumlah paket tidak terpengaruh. */
export async function scanPaket(mentah: string, username: string, alasanPerbarui?: string): Promise<HasilScan> {
  const kode = bersihKode(mentah);
  const gagal = (pesan: string, hasil: HasilScan['hasil'] = 'GAGAL', order?: PaketScan): HasilScan => ({ hasil, kode, pesan, order });
  if (!kode) return gagal('Barcode kosong, scan ulang.');

  const [cocok, warehouses, disini] = await Promise.all([
    prisma.stagedOrder.findMany({ where: { OR: [{ awbNumber: kode }, { orderCode: kode }, { posTracking: kode }] }, select: paketSelect }),
    listWarehouses(),
    gudangDiSini(),
  ]);
  const nama = new Map(warehouses.map((w) => [w.id, w.name]));
  const sama = (v: string | null) => v?.toUpperCase() === kode.toUpperCase();
  const lewatResi = cocok.filter((o) => sama(o.awbNumber));
  const lewatId = cocok.filter((o) => sama(o.orderCode));
  const kandidat = lewatResi.length ? lewatResi : lewatId.length ? lewatId : cocok; // sisanya: resi di POS yang PDF-nya belum di-upload
  const siap = kandidat.filter((o) => o.matchStatus === 'MATCHED' || o.labelCount > 0);

  if (!kandidat.length) {
    const lama = await prisma.resiFile.findFirst({ where: { awbNumber: kode, isActive: false }, orderBy: { id: 'desc' }, select: { order: { select: paketSelect } } });
    if (lama) return gagal('Resi ini sudah diganti atau dilepas. Jangan dikirim dengan resi ini, minta resi yang baru.', 'JANGAN_KIRIM', paketJson(lama.order, nama));
    return gagal('Tidak ditemukan. Pastikan yang di-scan barcode nomor resi (bukan kode sortir) atau Order ID.');
  }
  if (!kandidat.some((o) => !o.warehouseId || disini.some((w) => w.id === o.warehouseId))) {
    return gagal(`Paket ini milik ${nama.get(kandidat[0].warehouseId!) ?? 'gudang lain'}. Scan Packing hanya untuk ${disini.map((w) => w.name).join(' dan ')}.`, 'GAGAL', paketJson(kandidat[0], nama));
  }
  if (!siap.length) return gagal('Pesanan ini belum diproses: resinya belum di-upload dan labelnya belum dibuat di Generate Order.', 'GAGAL', paketJson(kandidat[0], nama));
  if (siap.length > 1) return gagal(`Kode ini dipakai ${siap.length} pesanan. Scan barcode nomor resinya, atau hubungi Leader.`);

  const o = siap[0];
  if (o.dibatalkanAt) {
    return gagal(`Pesanan ini di-CANCEL di Data All oleh ${o.dibatalkanBy ?? '-'}${o.alasanBatal ? `: ${o.alasanBatal}` : ''}. Jangan dikirim.`, 'JANGAN_KIRIM', paketJson(o, nama));
  }
  // Status dibaca langsung dari POS supaya pembatalan yang baru saja terjadi tidak lolos; kalau gagal, pakai status terakhir di WMS
  const pos = isSource(o.source) ? await fetchPosOrders(o.source, { ids: [o.posOrderId] }).catch(() => null) : null;
  if (pos && !pos.length && o.source === MARKETPLACE) {
    return gagal('Pesanan ini sudah dihapus dari Data Marketplace di POS. Jangan dikirim, tanyakan ke Leader.', 'JANGAN_KIRIM', paketJson(o, nama));
  }
  const kini = { posStatus: pos?.[0]?.order_status ?? o.posStatus, mpStatus: pos?.[0] ? pos[0].mp?.status ?? null : o.mpStatus };
  if (janganKirim(kini)) {
    return gagal(
      kini.posStatus === 'rts' ? 'Pesanan ini berstatus RTS (retur) di POS. Jangan dikirim.'
      : kini.posStatus === 'cancelled' ? 'Pesanan ini DIBATALKAN di POS. Jangan dikirim.'
      : `Pesanan ini sudah "${kini.mpStatus}" di ${o.marketplace ?? 'marketplace'}. Jangan dikirim.`,
      'JANGAN_KIRIM', paketJson({ ...o, ...kini }, nama),
    );
  }

  const scannedAt = new Date();
  const baru = await prisma.$transaction(async (tx) => {
    const { count } = await tx.stagedOrder.updateMany({ where: { id: o.id, scannedAt: null, dibatalkanAt: null }, data: { scannedAt, scannedBy: username } });
    if (count) await tx.scanEvent.create({ data: { stagedOrderId: o.id, aksi: 'SCAN', kode, username } });
    return count > 0;
  });
  if (!baru) {
    const ada = await prisma.stagedOrder.findUniqueOrThrow({ where: { id: o.id }, select: paketSelect });
    const sebelumnya = `${ada.scannedBy ?? '-'}, ${tglJam(ada.scannedAt)}`;
    if (alasanPerbarui && ada.scannedAt && !ada.diambilAt) {
      const ganti = await prisma.$transaction(async (tx) => {
        // Hanya kalau datanya masih sama dengan yang dibaca barusan (packer lain bisa memperbarui bersamaan)
        const { count } = await tx.stagedOrder.updateMany({ where: { id: o.id, scannedAt: ada.scannedAt, diambilAt: null }, data: { scannedAt, scannedBy: username } });
        if (count) await tx.scanEvent.create({ data: { stagedOrderId: o.id, aksi: 'PERBARUI', kode, username, catatan: `Sebelumnya ${sebelumnya}. Alasan: ${alasanPerbarui}`.slice(0, 200) } });
        return count > 0;
      });
      if (ganti) return gagal(`Sekarang ${username}, ${tglJam(scannedAt)}. Sebelumnya ${sebelumnya}. Alasan: ${alasanPerbarui}`, 'DIPERBARUI', paketJson({ ...ada, scannedAt, scannedBy: username }, nama));
      return gagal('Scan paket ini baru saja diubah orang lain. Scan ulang untuk melihat yang terbaru.');
    }
    return gagal(`Sudah di-scan oleh ${sebelumnya}. Tidak dihitung dua kali.${ada.diambilAt ? ' Paketnya sudah diambil kurir.' : ''}`, 'DOBEL', paketJson(ada, nama));
  }
  return {
    hasil: 'OK', kode, pesan: 'Berhasil di-scan', order: paketJson({ ...o, scannedAt, scannedBy: username }, nama),
    // Label internal yang di-scan, padahal resi kurirnya sudah menyusul
    ...(o.awbNumber && !lewatResi.length && o.source !== MARKETPLACE ? { catatan: `Resi kurirnya sudah ada (${o.awbNumber}). Pastikan resi itu yang tertempel, bukan hanya label internal.` } : {}),
  };
}

/** Kembalikan ke "belum di-scan"; riwayatnya tetap tersimpan. False kalau memang belum di-scan, atau paketnya sudah dibawa kurir. */
export async function resetScan(tx: Prisma.TransactionClient, stagedOrderId: number, catatan: string, username = 'sistem'): Promise<boolean> {
  const { count } = await tx.stagedOrder.updateMany({ where: { id: stagedOrderId, scannedAt: { not: null }, diambilAt: null }, data: { scannedAt: null, scannedBy: null } });
  if (count) await tx.scanEvent.create({ data: { stagedOrderId, aksi: 'BATAL', username, catatan: catatan.slice(0, 200) } });
  return count > 0;
}
