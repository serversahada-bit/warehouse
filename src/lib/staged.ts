import type { Prisma } from '@prisma/client';
import { dateOnly } from './format';

// Satu-satunya pembangun filter pesanan. Data Rekap, Batch History, dan Data All
// membaca tabel yang sama (StagedOrder), jadi status selalu konsisten di semua halaman.

const MATCH = ['WAITING_AWB', 'MATCHED', 'SKIPPED'] as const;
const PRINT = ['NOT_PRINTED', 'PRINTED', 'REPRINTED'] as const;

export type StagedFilter = {
  q?: string | null;
  batchId?: number | null;
  dari?: string | null;
  sampai?: string | null;
  posStatus?: string | null;
  matchStatus?: string | null;
  printStatus?: string | null;
  syncStatus?: string | null;
  ids?: number[] | null;
};

export function filterFromParams(sp: URLSearchParams): StagedFilter {
  return {
    q: sp.get('q'),
    batchId: Number(sp.get('batchId')) || null,
    dari: sp.get('dari'),
    sampai: sp.get('sampai'),
    posStatus: sp.get('posStatus'),
    matchStatus: sp.get('matchStatus'),
    printStatus: sp.get('printStatus'),
    syncStatus: sp.get('syncStatus'),
  };
}

export function stagedWhere(f: StagedFilter): Prisma.StagedOrderWhereInput {
  const w: Prisma.StagedOrderWhereInput = {};
  if (f.ids?.length) w.id = { in: f.ids };
  if (f.q?.trim()) {
    const q = f.q.trim();
    w.OR = [{ orderCode: { contains: q } }, { awbNumber: { contains: q } }, { customerName: { contains: q } }];
  }
  if (f.batchId) w.batchId = f.batchId;
  if (f.dari || f.sampai) {
    // Tanggal operasional WIB (UTC+7)
    const wib = (s: string) => new Date(dateOnly(s).getTime() - 7 * 3600000);
    w.tanggal = {
      ...(f.dari ? { gte: wib(f.dari) } : {}),
      ...(f.sampai ? { lt: new Date(wib(f.sampai).getTime() + 86400000) } : {}),
    };
  }
  if (f.posStatus) w.posStatus = f.posStatus;
  if (f.matchStatus && (MATCH as readonly string[]).includes(f.matchStatus)) w.matchStatus = f.matchStatus as (typeof MATCH)[number];
  if (f.printStatus && (PRINT as readonly string[]).includes(f.printStatus)) w.printStatus = f.printStatus as (typeof PRINT)[number];
  if (f.syncStatus === 'FAILED' || f.syncStatus === 'SYNCED' || f.syncStatus === 'NONE') w.syncStatus = f.syncStatus;
  return w;
}

export const stagedInclude = {
  items: true,
  batch: { select: { id: true, kode: true } },
} satisfies Prisma.StagedOrderInclude;

/** BigInt -> number supaya bisa dikirim sebagai JSON */
export function serialize<T extends { totalPayment?: bigint }>(o: T) {
  return { ...o, totalPayment: Number(o.totalPayment ?? 0) };
}
