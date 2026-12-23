import prisma from '@/lib/db';
import { fail, handle, ok, requireUser } from '@/lib/auth';
import { KETERANGAN_BATCH_MAKS } from '@/lib/types';

type Ctx = { params: Promise<{ id: string }> };

const batchId = async (ctx: Ctx) => {
  const id = Number((await ctx.params).id);
  return Number.isInteger(id) && id > 0 ? id : null;
};

// Keterangan batch: semua user yang bisa membuka Batch History boleh mengubah. Hanya yang terakhir disimpan; kosong = dihapus.
export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireUser('batchhistory');
  const id = await batchId(ctx);
  if (!id) return fail('Batch tidak valid.');
  const body = (await req.json().catch(() => ({}))) as { keterangan?: unknown };
  const teks = typeof body.keterangan === 'string' ? body.keterangan.trim() : '';
  if (teks.length > KETERANGAN_BATCH_MAKS) return fail(`Keterangan maksimal ${KETERANGAN_BATCH_MAKS} karakter.`);
  const { count } = await prisma.orderBatch.updateMany({
    where: { id },
    data: teks ? { keterangan: teks, keteranganAt: new Date(), keteranganBy: me.username } : { keterangan: null, keteranganAt: null, keteranganBy: null },
  });
  if (!count) return fail('Batch tidak ditemukan.', 404);
  return ok(null, teks ? 'Keterangan disimpan.' : 'Keterangan dihapus.');
});

// Catat Last Print batch Label Generator saat tombol Print-nya diklik (PDF berhasil diambil). Cetak resi dicatat lewat /api/print.
export const POST = handle(async (_req: Request, ctx: Ctx) => {
  const me = await requireUser('batch.operasi');
  const id = await batchId(ctx);
  if (!id) return fail('Batch tidak valid.');
  const { count } = await prisma.orderBatch.updateMany({ where: { id, sumber: 'LABEL' }, data: { lastPrintAt: new Date(), lastPrintBy: me.username } });
  if (!count) return fail('Batch Label Generator tidak ditemukan.', 404);
  return ok(null);
});
