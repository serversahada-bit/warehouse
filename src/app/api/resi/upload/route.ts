import prisma from '@/lib/db';
import { fail, handle, ok, requireUser } from '@/lib/auth';
import { processResiUpload } from '@/lib/resi';
import { ROLES } from '@/lib/access';

// Upload resi J&T / Ninja (PDF, boleh berisi banyak label). `targetOrderId` = Upload Ulang Resi untuk satu pesanan.
export const POST = handle(async (req: Request) => {
  const me = await requireUser(ROLES.RESI_WH);
  const fd = await req.formData();
  const file = fd.get('file');
  if (!(file instanceof File) || !file.size) return fail('Pilih file PDF resi terlebih dahulu.');
  const target = Number(fd.get('targetOrderId')) || undefined;
  if (target && !(await prisma.stagedOrder.findUnique({ where: { id: target }, select: { id: true } }))) return fail('Pesanan tujuan tidak ditemukan.', 404);

  // Kunci dari browser: semua file dalam satu klik Upload membawa kunci yang sama -> satu batch
  const key = fd.get('batchKey');
  if (key !== null && (typeof key !== 'string' || !/^[\w-]{8,64}$/.test(key))) return fail('Kunci batch tidak valid.');

  const r = await processResiUpload(file, me, target, key);
  if (r.status === 'FAILED') return ok(r, `Upload gagal: ${r.error}`);
  const syncFail = r.sync?.filter((s) => !s.ok).length ?? 0;
  return ok(r, `Selesai: ${r.matched} matched, ${r.unmatched} unmatched, ${r.failed} gagal baca${syncFail ? `, ${syncFail} gagal sinkron POS (bisa di-retry)` : ''}.`);
});

// Riwayat upload terakhir + hasil per halaman
export const GET = handle(async () => {
  await requireUser(ROLES.RESI_WH);
  const rows = await prisma.resiUpload.findMany({
    orderBy: { createdAt: 'desc' },
    take: 20,
    include: {
      uploadedBy: { select: { username: true } },
      items: { orderBy: { pageNo: 'asc' }, include: { order: { select: { orderCode: true } } } },
    },
  });
  return ok(rows);
});
