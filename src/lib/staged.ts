import type { Prisma } from '@prisma/client';
import { dateOnly } from './format';
import { MARKETPLACE, isJenis } from './types';

// Satu-satunya pembangun filter pesanan. Data Rekap, Batch History, dan Data All
// membaca tabel yang sama (StagedOrder), jadi status selalu konsisten di semua halaman.

const MATCH = ['WAITING_AWB', 'MATCHED', 'SKIPPED'] as const;
const PRINT = ['NOT_PRINTED', 'PRINTED', 'REPRINTED'] as const;

export type StagedFilter = {
  q?: string | null;
  batchId?: number | null;
  dari?: string | null;
  sampai?: string | null;
  posStatus?: string | null; // satu status POS
  jenis?: string | null; // 'SOSCOM' / 'MARKETPLACE'
  matchStatus?: string | null;
  printStatus?: string | null;
  proses?: string | null; // 'BELUM' / 'SUDAH' = resinya matched atau label internalnya sudah dibuat
  denganDiambil?: boolean; // SUDAH biasanya tanpa paket yang sudah diambil kurir (Serah Terima Kurir), supaya daftarnya tidak menumpuk
  wms?: string | null; // Data All: BELUM_SCAN / SUDAH_SCAN / DIAMBIL / DIBATALKAN
  gudang?: number[] | null; // warehouses.id POS
  ids?: number[] | null;
};

export function filterFromParams(sp: URLSearchParams): StagedFilter {
  return {
    q: sp.get('q'),
    batchId: Number(sp.get('batchId')) || null,
    dari: sp.get('dari'),
    sampai: sp.get('sampai'),
    posStatus: sp.get('posStatus'),
    jenis: sp.get('jenis'),
    matchStatus: sp.get('matchStatus'),
    printStatus: sp.get('printStatus'),
    proses: sp.get('proses'),
    denganDiambil: ['1', 'true'].includes(sp.get('denganDiambil') ?? ''),
    wms: sp.get('wms'),
    gudang: sp.get('gudang')?.split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0),
  };
}

export function stagedWhere(f: StagedFilter): Prisma.StagedOrderWhereInput {
  const w: Prisma.StagedOrderWhereInput = {};
  if (f.ids?.length) w.id = { in: f.ids };
  if (f.q?.trim()) {
    const q = f.q.trim();
    w.OR = [{ orderCode: { contains: q } }, { awbNumber: { contains: q } }, { customerName: { contains: q } }];
  }
  if (f.batchId) w.batches = { some: { batchId: f.batchId } };
  if (f.dari || f.sampai) {
    // Tanggal operasional WIB (UTC+7)
    const wib = (s: string) => new Date(dateOnly(s).getTime() - 7 * 3600000);
    w.tanggal = {
      ...(f.dari ? { gte: wib(f.dari) } : {}),
      ...(f.sampai ? { lt: new Date(wib(f.sampai).getTime() + 86400000) } : {}),
    };
  }
  if (f.gudang?.length) w.warehouseId = { in: f.gudang };
  if (f.posStatus) w.posStatus = f.posStatus;
  if (isJenis(f.jenis)) w.source = f.jenis === 'MARKETPLACE' ? MARKETPLACE : { not: MARKETPLACE };
  if (f.matchStatus && (MATCH as readonly string[]).includes(f.matchStatus)) w.matchStatus = f.matchStatus as (typeof MATCH)[number];
  if (f.printStatus && (PRINT as readonly string[]).includes(f.printStatus)) w.printStatus = f.printStatus as (typeof PRINT)[number];
  if (f.proses === 'SUDAH') {
    w.AND = { OR: [{ matchStatus: 'MATCHED' }, { labelCount: { gt: 0 } }] };
    if (!f.denganDiambil && !f.q?.trim()) w.diambilAt = null; // tetap ketemu kalau dicari
  }
  if (f.proses === 'BELUM') w.AND = { matchStatus: { not: 'MATCHED' }, labelCount: 0 };
  if (f.wms === 'BELUM_SCAN') Object.assign(w, { scannedAt: null, dibatalkanAt: null });
  if (f.wms === 'SUDAH_SCAN') Object.assign(w, { scannedAt: { not: null }, diambilAt: null });
  if (f.wms === 'DIAMBIL') w.diambilAt = { not: null };
  if (f.wms === 'DIBATALKAN') w.dibatalkanAt = { not: null };
  return w;
}

/** Batch Upload Resi / Label Generator tempat pesanan ini masuk, terbaru dulu. */
export const batchInclude = {
  batches: { orderBy: { batchId: 'desc' }, select: { batch: { select: { id: true, kode: true, sumber: true } } } },
} satisfies Prisma.StagedOrderInclude;

export const stagedInclude = {
  items: true,
  ...batchInclude,
} satisfies Prisma.StagedOrderInclude;

/** BigInt -> number supaya bisa dikirim sebagai JSON */
export function serialize<T extends { totalPayment?: bigint }>(o: T) {
  return { ...o, totalPayment: Number(o.totalPayment ?? 0) };
}
