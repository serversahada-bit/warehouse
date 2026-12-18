// Generate Order: ambil pesanan POS berstatus "processing" atau "ready_to_ship" (gudang yang dipilih) ke Data Rekap (staging).
// ready_to_ship ikut ditarik karena di POS pesanan bisa langsung diubah ke Ready To Ship tanpa lewat processing.
// - Kunci unik = sumber + id pesanan POS -> generate ulang tidak menduplikasi.
// - Pesanan lama disegarkan (status POS, pelanggan, item). Batch tidak dibuat di sini, lihat batch.ts.
// - Status WMS selalu mengikuti status POS (termasuk completed/cancelled/rts). Sumber perubahan:
//   notifikasi langsung dari POS (/api/integration/pos-status), Generate Order, dan sinkron otomatis.
// - Kalau POS mengembalikan pesanan ke "processing" padahal resi sudah terpasang, resi DILEPAS:
//   pesanan kembali Waiting AWB (bisa upload resi ulang), file resi lama tetap di histori, dan resi
//   yang dulu ditulis WMS ke POS ikut dihapus dari Data Pesanan POS. Histori cetak tidak disentuh.
// - Pesanan marketplace dikenali dari Order ID-nya, bukan ID POS: dihapus lalu di-import ulang di POS tetap pesanan yang sama.

import prisma from './db';
import { tglJam } from './format';
import { resetScan } from './scan';
import { fetchPosOrders, isSource, posOrderIdsByCode, releaseAwbInPos, sumberAktif, warehouseId, type PosOrder, type Source } from './pos';
import { MARKETPLACE, type Jenis } from './types';

const FINAL_STATUS = ['completed', 'cancelled', 'rts'];
/** Status pesanan POS yang ditarik masuk ke WMS. */
export const PULL_STATUS = ['processing', 'ready_to_ship'];
/** Pesanan berstatus final tetap diikuti selama ini (hari sejak tanggal pesanan) pada sinkron berkala. */
const FOLLOW_FINAL_DAYS = 45;

/** Generate yang sedang berjalan, per kombinasi gudang. */
const running = new Map<string, Promise<GenerateResult>>();

// Satu proses sinkron pada satu waktu (Generate, auto, dan notifikasi POS tidak saling tabrak).
let chain: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const p = chain.then(fn, fn);
  chain = p.catch(() => {});
  return p;
}

export type GenerateResult = {
  ditemukan: number;
  baru: number;
  disegarkan: number;
  statusBerubah: number;
  resiDilepas: number;
};

function headerData(o: PosOrder) {
  return {
    orderCode: o.order_code,
    tanggal: o.tanggal,
    customerName: (o.customer_name || '-').slice(0, 150),
    phone: o.phone?.slice(0, 40) ?? null,
    address: o.address,
    courierName: o.courier_name,
    courierService: o.courier_service,
    posStatus: o.order_status,
    posTracking: o.tracking_number,
    paymentMethod: o.payment_method,
    totalPayment: BigInt(Math.round(o.total_payment)),
    warehouseId: o.warehouse_id,
    lastRefreshAt: new Date(),
    ...dataMarketplace(o),
  };
}

const dataMarketplace = ({ mp }: PosOrder) => (mp ? { marketplace: mp.marketplace, storeName: mp.toko, mpStatus: mp.status, stokPos: mp.stok } : {});

function itemData(o: PosOrder) {
  return o.items.map((i) => ({
    posProductId: i.product_id,
    isGift: i.is_gift,
    posGiftId: i.gift_id,
    sku: i.sku?.slice(0, 100) ?? null,
    productCode: i.product_code,
    productName: i.product_name.slice(0, 150),
    qty: i.qty,
  }));
}

const stagedSelect = { id: true, source: true, posOrderId: true, orderCode: true, posStatus: true, awbNumber: true, activeResiId: true } as const;
type StagedLite = { id: number; source: string; posOrderId: number; orderCode: string; posStatus: string; awbNumber: string | null; activeResiId: number | null };
const key = (s: string, id: number) => `${s}:${id}`;

/** POS mengembalikan pesanan ke processing padahal resi sudah terpasang -> lepas resi (WMS + POS). */
async function releaseIfBackToProcessing(st: StagedLite, o: PosOrder): Promise<boolean> {
  if (o.order_status !== 'processing' || st.posStatus === 'processing' || !st.awbNumber) return false;
  const awb = st.awbNumber;
  let posDihapus = 0;
  let posGagal = '';
  if (isSource(st.source)) {
    try {
      posDihapus = await releaseAwbInPos(st.source, st.posOrderId, awb);
    } catch (e) {
      posGagal = e instanceof Error ? e.message : String(e);
    }
  }
  await prisma.$transaction(async (tx) => {
    await tx.resiFile.updateMany({ where: { stagedOrderId: st.id, isActive: true }, data: { isActive: false, replacedAt: new Date() } });
    await tx.stagedOrder.update({
      where: { id: st.id },
      data: {
        awbNumber: null, activeResiId: null, matchStatus: 'WAITING_AWB', syncStatus: 'NONE', syncError: null, syncedAt: null,
        matchNote:
          `Resi ${awb} dilepas otomatis ${tglJam(new Date())} WIB: status di POS dikembalikan dari ${st.posStatus} ke processing. ` +
          `File resi lama tetap di histori.${posGagal ? ` Gagal menghapus resi di POS: ${posGagal}` : ''}`,
      },
    });
    await resetScan(tx, st.id, `Resi ${awb} dilepas: pesanan kembali ke processing`);
  });
  if (posDihapus && o.tracking_number === awb) o.tracking_number = null;
  st.awbNumber = null;
  st.activeResiId = null;
  return true;
}

/** Samakan pesanan staging dengan kondisi POS terbaru. `known` = data POS yang sudah diambil (hindari ambil ulang). */
async function refreshStaged(list: StagedLite[], known = new Map<string, PosOrder>()) {
  const pos = new Map(known);
  const aktif = await sumberAktif();
  for (const s of aktif) {
    const ids = list.filter((o) => o.source === s && !pos.has(key(s, o.posOrderId))).map((o) => o.posOrderId);
    for (let i = 0; i < ids.length; i += 500) {
      for (const o of await fetchPosOrders(s, { ids: ids.slice(i, i + 500) })) pos.set(key(s, o.id), o);
    }
  }
  let disegarkan = 0;
  let statusBerubah = 0;
  let resiDilepas = 0;
  for (const st of list) {
    const o = pos.get(key(st.source, st.posOrderId));
    if (st.source === MARKETPLACE && (!o || o.order_code !== st.orderCode)) {
      if (aktif.includes(MARKETPLACE) && st.posStatus !== 'cancelled') {
        await prisma.stagedOrder.update({ where: { id: st.id }, data: { posStatus: 'cancelled', matchNote: 'Pesanan ini sudah dihapus dari Data Marketplace di POS.', lastRefreshAt: new Date() } });
        statusBerubah++;
      }
      continue;
    }
    if (!o) continue;
    if (await releaseIfBackToProcessing(st, o)) resiDilepas++;
    if (o.order_status === 'processing') {
      await prisma.$transaction([
        prisma.stagedOrder.update({ where: { id: st.id }, data: headerData(o) }),
        prisma.stagedOrderItem.deleteMany({ where: { stagedOrderId: st.id } }),
        prisma.stagedOrderItem.createMany({ data: itemData(o).map((i) => ({ ...i, stagedOrderId: st.id })) }),
      ]);
    } else {
      await prisma.stagedOrder.update({ where: { id: st.id }, data: { posStatus: o.order_status, posTracking: o.tracking_number, warehouseId: o.warehouse_id, lastRefreshAt: new Date(), ...dataMarketplace(o) } });
    }
    if (st.posStatus !== o.order_status) statusBerubah++;
    disegarkan++;
  }
  return { disegarkan, statusBerubah, resiDilepas };
}

/** Samakan ID POS pesanan marketplace yang dihapus lalu di-import ulang (ID-nya baru, Order ID-nya tetap). */
async function samakanIdMarketplace(fetched: PosOrder[]) {
  const baru = new Map(fetched.filter((o) => o.source === MARKETPLACE).map((o) => [o.order_code, o.id]));
  if (!baru.size) return;
  const ada = await prisma.stagedOrder.findMany({
    where: { source: MARKETPLACE, OR: [{ orderCode: { in: [...baru.keys()] } }, { posOrderId: { in: [...baru.values()] } }] },
    select: { id: true, orderCode: true, posOrderId: true },
  });
  const beda = ada.filter((o) => baru.get(o.orderCode) !== o.posOrderId);
  if (!beda.length) return;
  await prisma.$transaction(async (tx) => {
    for (const o of beda) await tx.stagedOrder.update({ where: { id: o.id }, data: { posOrderId: -o.id } }); // dikosongkan dulu supaya ID yang bertukar tidak bentrok
    for (const o of beda) if (baru.has(o.orderCode)) await tx.stagedOrder.update({ where: { id: o.id }, data: { posOrderId: baru.get(o.orderCode) } });
  });
}

async function run(warehouseIds: number[] = [warehouseId()], jenis?: Jenis): Promise<GenerateResult> {
  const sources = (await sumberAktif()).filter((s) => !jenis || (jenis === 'MARKETPLACE') === (s === MARKETPLACE));
  const fetched = (await Promise.all(sources.flatMap((s) => PULL_STATUS.map((status) => fetchPosOrders(s, { status, warehouseIds }))))).flat();
  await samakanIdMarketplace(fetched);

  const existing = fetched.length
    ? await prisma.stagedOrder.findMany({ where: { OR: fetched.map((o) => ({ source: o.source, posOrderId: o.id })) }, select: { id: true, source: true, posOrderId: true } })
    : [];
  const existingKeys = new Set(existing.map((e) => key(e.source, e.posOrderId)));
  const baruList = fetched.filter((o) => !existingKeys.has(key(o.source, o.id)));

  let baru = 0;
  for (const o of baruList) {
    try {
      await prisma.stagedOrder.create({ data: { source: o.source, posOrderId: o.id, ...headerData(o), items: { create: itemData(o) } } });
      baru++;
    } catch (e) {
      if ((e as { code?: string }).code !== 'P2002') throw e; // sudah dimasukkan proses lain -> lewati
    }
  }

  // Segarkan pesanan lama: yang ditarik barusan + yang belum final + yang final tapi masih baru (status bisa diubah balik di POS)
  const sejak = new Date(Date.now() - FOLLOW_FINAL_DAYS * 86400000);
  const lama = await prisma.stagedOrder.findMany({
    where: {
      OR: [
        ...(existing.length ? [{ id: { in: existing.map((e) => e.id) } }] : []),
        { posStatus: { notIn: FINAL_STATUS } },
        { tanggal: { gte: sejak } },
      ],
    },
    select: stagedSelect,
  });
  const baruKeys = new Set(baruList.map((o) => key(o.source, o.id)));
  const r = await refreshStaged(
    lama.filter((o) => !baruKeys.has(key(o.source, o.posOrderId))),
    new Map(fetched.map((o) => [key(o.source, o.id), o])),
  );

  return { ditemukan: fetched.length, baru, ...r };
}

/**
 * Satu proses generate pada satu waktu (klik ganda / auto bersamaan untuk gudang yang sama memakai hasil yang sama).
 * Tanpa `warehouseIds` (generate otomatis) hanya menarik gudang utama WMS (POS_WAREHOUSE_ID). Tanpa `jenis` = Soscom dan Marketplace.
 */
export function generateOrders(warehouseIds: number[] = [warehouseId()], jenis?: Jenis): Promise<GenerateResult> {
  const k = `${jenis ?? ''}:${[...warehouseIds].sort((a, b) => a - b).join(',')}`;
  let p = running.get(k);
  if (!p) {
    p = exclusive(() => run(warehouseIds, jenis)).finally(() => running.delete(k));
    running.set(k, p);
  }
  return p;
}

export type PosChange = { source: string; id?: number; orderCode?: string };

/**
 * Dipanggil saat POS memberi tahu status pesanan berubah: samakan status (dan lepas resi bila perlu)
 * hanya untuk pesanan itu. Pesanan yang belum ada di WMS ditarik lewat Generate (kalau processing/ready_to_ship di gudang ini).
 */
export function syncFromPos(changes: PosChange[]) {
  return exclusive(async () => {
    const valid = changes.filter((c): c is PosChange & { source: Source } => isSource(c.source) && (Number.isInteger(c.id) || !!c.orderCode));
    // Lengkapi ID dari kode pesanan
    for (const s of await sumberAktif()) {
      const codes = [...new Set(valid.filter((c) => c.source === s && !c.id && c.orderCode).map((c) => c.orderCode!))];
      const map = await posOrderIdsByCode(s, codes);
      for (const c of valid) if (c.source === s && !c.id && c.orderCode) c.id = map.get(c.orderCode);
    }
    const targets = valid.filter((c) => c.id);
    const staged = targets.length
      ? await prisma.stagedOrder.findMany({ where: { OR: targets.map((c) => ({ source: c.source, posOrderId: c.id! })) }, select: stagedSelect })
      : [];
    const r = await refreshStaged(staged);
    const stagedKeys = new Set(staged.map((o) => key(o.source, o.posOrderId)));
    const belumAda = targets.some((c) => !stagedKeys.has(key(c.source, c.id!)));
    const gen = belumAda ? await run() : null;
    return { diterima: changes.length, ...r, baru: gen?.baru ?? 0 };
  });
}
