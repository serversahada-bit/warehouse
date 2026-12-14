// Generate Order: ambil pesanan POS berstatus "processing" atau "ready_to_ship" (gudang ini) ke Data Rekap (staging).
// ready_to_ship ikut ditarik karena di POS pesanan bisa langsung diubah ke Ready To Ship tanpa lewat processing.
// - Kunci unik = sumber + id pesanan POS -> generate ulang tidak menduplikasi.
// - Pesanan baru masuk ke batch baru; pesanan lama disegarkan (status POS, pelanggan, item).
// - Status WMS selalu mengikuti status POS (termasuk completed/cancelled/rts). Sumber perubahan:
//   notifikasi langsung dari POS (/api/integration/pos-status), Generate Order, dan sinkron otomatis.
// - Kalau POS mengembalikan pesanan ke "processing" padahal resi sudah terpasang, resi DILEPAS:
//   pesanan kembali Waiting AWB (bisa upload resi ulang), file resi lama tetap di histori, dan resi
//   yang dulu ditulis WMS ke POS ikut dihapus dari Data Pesanan POS. Histori cetak tidak disentuh.

import prisma from './db';
import { yymmdd } from './kode';
import { tglJam } from './format';
import { fetchPosOrders, isSource, posOrderIdsByCode, releaseAwbInPos, SOURCES, type PosOrder, type Source } from './pos';

const FINAL_STATUS = ['completed', 'cancelled', 'rts'];
/** Status pesanan POS yang ditarik masuk ke WMS. */
export const PULL_STATUS = ['processing', 'ready_to_ship'];
/** Pesanan berstatus final tetap diikuti selama ini (hari sejak tanggal pesanan) pada sinkron berkala. */
const FOLLOW_FINAL_DAYS = 45;

let running: Promise<GenerateResult> | null = null;

// Satu proses sinkron pada satu waktu (Generate, auto, dan notifikasi POS tidak saling tabrak).
let chain: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const p = chain.then(fn, fn);
  chain = p.catch(() => {});
  return p;
}

export type GenerateResult = {
  batch: { id: number; kode: string } | null;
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
  };
}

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

async function nextBatchKode(): Promise<string> {
  const base = `B${yymmdd()}-`;
  const last = await prisma.orderBatch.findFirst({ where: { kode: { startsWith: base } }, orderBy: { kode: 'desc' }, select: { kode: true } });
  const n = last ? Number(last.kode.slice(base.length)) || 0 : 0;
  return `${base}${String(n + 1).padStart(3, '0')}`;
}

const stagedSelect = { id: true, source: true, posOrderId: true, posStatus: true, awbNumber: true, activeResiId: true } as const;
type StagedLite = { id: number; source: string; posOrderId: number; posStatus: string; awbNumber: string | null; activeResiId: number | null };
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
  await prisma.$transaction([
    prisma.resiFile.updateMany({ where: { stagedOrderId: st.id, isActive: true }, data: { isActive: false, replacedAt: new Date() } }),
    prisma.stagedOrder.update({
      where: { id: st.id },
      data: {
        awbNumber: null, activeResiId: null, matchStatus: 'WAITING_AWB', syncStatus: 'NONE', syncError: null, syncedAt: null,
        matchNote:
          `Resi ${awb} dilepas otomatis ${tglJam(new Date())} WIB: status di POS dikembalikan dari ${st.posStatus} ke processing. ` +
          `File resi lama tetap di histori.${posGagal ? ` Gagal menghapus resi di POS: ${posGagal}` : ''}`,
      },
    }),
  ]);
  if (posDihapus && o.tracking_number === awb) o.tracking_number = null;
  st.awbNumber = null;
  st.activeResiId = null;
  return true;
}

/** Samakan pesanan staging dengan kondisi POS terbaru. `known` = data POS yang sudah diambil (hindari ambil ulang). */
async function refreshStaged(list: StagedLite[], known = new Map<string, PosOrder>()) {
  const pos = new Map(known);
  for (const s of Object.keys(SOURCES) as Source[]) {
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
    if (!o) continue;
    if (await releaseIfBackToProcessing(st, o)) resiDilepas++;
    if (o.order_status === 'processing') {
      await prisma.$transaction([
        prisma.stagedOrder.update({ where: { id: st.id }, data: headerData(o) }),
        prisma.stagedOrderItem.deleteMany({ where: { stagedOrderId: st.id } }),
        prisma.stagedOrderItem.createMany({ data: itemData(o).map((i) => ({ ...i, stagedOrderId: st.id })) }),
      ]);
    } else {
      await prisma.stagedOrder.update({ where: { id: st.id }, data: { posStatus: o.order_status, posTracking: o.tracking_number, lastRefreshAt: new Date() } });
    }
    if (st.posStatus !== o.order_status) statusBerubah++;
    disegarkan++;
  }
  return { disegarkan, statusBerubah, resiDilepas };
}

async function run(userId: number | null, sumber: 'MANUAL' | 'AUTO'): Promise<GenerateResult> {
  const sources = Object.keys(SOURCES) as Source[];
  const fetched = (await Promise.all(sources.flatMap((s) => PULL_STATUS.map((status) => fetchPosOrders(s, { status }))))).flat();

  const existing = fetched.length
    ? await prisma.stagedOrder.findMany({ where: { OR: fetched.map((o) => ({ source: o.source, posOrderId: o.id })) }, select: { id: true, source: true, posOrderId: true } })
    : [];
  const existingKeys = new Set(existing.map((e) => key(e.source, e.posOrderId)));
  const baruList = fetched.filter((o) => !existingKeys.has(key(o.source, o.id)));

  let batch: GenerateResult['batch'] = null;
  let baru = 0;
  if (baruList.length) {
    for (let attempt = 0; attempt < 3 && !batch; attempt++) {
      try {
        batch = await prisma.orderBatch.create({ data: { kode: await nextBatchKode(), sumber, createdById: userId }, select: { id: true, kode: true } });
      } catch (e) {
        if ((e as { code?: string }).code !== 'P2002') throw e;
      }
    }
    if (!batch) throw new Error('Gagal membuat batch, coba lagi.');
    for (const o of baruList) {
      try {
        await prisma.stagedOrder.create({
          data: { source: o.source, posOrderId: o.id, batchId: batch.id, ...headerData(o), items: { create: itemData(o) } },
        });
        baru++;
      } catch (e) {
        if ((e as { code?: string }).code !== 'P2002') throw e; // sudah dimasukkan proses lain -> lewati
      }
    }
    if (!baru) {
      await prisma.orderBatch.delete({ where: { id: batch.id } }).catch(() => {});
      batch = null;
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

  return { batch, ditemukan: fetched.length, baru, ...r };
}

/** Satu proses generate pada satu waktu (klik ganda / auto bersamaan memakai hasil yang sama). */
export function generateOrders(userId: number | null, sumber: 'MANUAL' | 'AUTO'): Promise<GenerateResult> {
  if (!running) {
    running = exclusive(() => run(userId, sumber)).finally(() => {
      running = null;
    });
  }
  return running;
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
    for (const s of Object.keys(SOURCES) as Source[]) {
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
    const gen = belumAda ? await run(null, 'AUTO') : null;
    return { diterima: changes.length, ...r, baru: gen?.baru ?? 0, batch: gen?.batch ?? null };
  });
}
