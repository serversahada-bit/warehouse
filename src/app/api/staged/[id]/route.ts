import prisma from '@/lib/db';
import { fail, handle, ok, requireUser } from '@/lib/auth';
import { serialize, stagedInclude } from '@/lib/staged';
import { AKSES } from '@/lib/access';
import { cancelPesanan, pulihkanPesanan } from '@/lib/batal';

type Ctx = { params: Promise<{ id: string }> };

// Detail pesanan: item, histori file resi, histori matching, histori cetak, histori scan packing
export const GET = handle(async (_req: Request, ctx: Ctx) => {
  await requireUser(AKSES.PESANAN);
  const id = Number((await ctx.params).id);
  const o = await prisma.stagedOrder.findUnique({
    where: { id },
    include: {
      ...stagedInclude,
      resiFiles: { orderBy: { createdAt: 'desc' }, include: { createdBy: { select: { username: true } } } },
      uploadItems: { orderBy: { createdAt: 'desc' }, take: 30, include: { upload: { select: { namaFile: true, uploadedBy: { select: { username: true } } } } } },
      printEvents: { orderBy: { createdAt: 'asc' } },
      scanEvents: { orderBy: { id: 'asc' } },
    },
  });
  if (!o) return fail('Pesanan tidak ditemukan.', 404);
  return ok(serialize(o));
});

// Aksi pesanan:
//  skip       : Lewati dari proses resi (TIDAK membatalkan pesanan di POS)
//  unskip     : proses kembali
//  create_awb : Buat Resi lewat integrasi resmi Ninja (belum tersedia)
//  cancel     : Cancel dari Data All (alasan wajib); stok pesanan Soscom gudang ini dikembalikan. Status POS tidak berubah.
//  uncancel   : Batalkan cancel
export const POST = handle(async (req: Request, ctx: Ctx) => {
  const id = Number((await ctx.params).id);
  const { action, alasan } = (await req.json()) as { action?: string; alasan?: string };
  if (!Number.isInteger(id) || id <= 0) return fail('Pesanan tidak valid.');

  if (action === 'cancel' || action === 'uncancel') {
    const me = await requireUser('pesanan.cancel');
    if (action === 'uncancel') return ok(null, await pulihkanPesanan(id, me));
    const teks = typeof alasan === 'string' ? alasan.replace(/\s+/g, ' ').trim() : '';
    if (!teks) return fail('Tulis alasan cancel-nya.');
    if (teks.length > 150) return fail('Alasan maksimal 150 karakter.');
    return ok(null, await cancelPesanan(id, teks, me));
  }

  const me = await requireUser('resi.match');
  const o = await prisma.stagedOrder.findUnique({ where: { id } });
  if (!o) return fail('Pesanan tidak ditemukan.', 404);

  if (action === 'skip') {
    if (o.matchStatus === 'MATCHED') return fail('Pesanan sudah punya resi valid, tidak perlu dilewati.');
    await prisma.stagedOrder.updateMany({
      where: { id, matchStatus: 'WAITING_AWB' },
      data: { matchStatus: 'SKIPPED', matchNote: `Dilewati oleh ${me.username}${alasan ? `: ${alasan}` : ''}` },
    });
    return ok(null, `Pesanan ${o.orderCode} dilewati dari proses resi (status di POS tidak berubah).`);
  }
  if (action === 'unskip') {
    await prisma.stagedOrder.updateMany({ where: { id, matchStatus: 'SKIPPED' }, data: { matchStatus: 'WAITING_AWB', matchNote: `Diproses kembali oleh ${me.username}` } });
    return ok(null, `Pesanan ${o.orderCode} kembali ke Waiting AWB.`);
  }
  if (action === 'create_awb') {
    return fail('Buat Resi butuh integrasi resmi Ninja Xpress (akun & API key) yang belum tersedia. Buat resi di dashboard Ninja lalu upload PDF-nya.', 501);
  }
  return fail('Aksi tidak dikenal.');
});
