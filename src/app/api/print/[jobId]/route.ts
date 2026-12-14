import prisma from '@/lib/db';
import { fail, handle, requireUser } from '@/lib/auth';
import { loadFile } from '@/lib/storage';
import { ROLES } from '@/lib/access';

type Ctx = { params: Promise<{ jobId: string }> };

// PDF gabungan untuk dicetak (dibuka di iframe lalu window.print). Membuka file ini TIDAK mencatat cetak;
// pencatatan terjadi saat perintah cetak (POST /api/print mode=commit).
export const GET = handle(async (_req: Request, ctx: Ctx) => {
  const me = await requireUser(ROLES.WH);
  const job = await prisma.printJob.findUnique({ where: { id: Number((await ctx.params).jobId) } });
  if (!job || !job.filePath) return fail('File cetak tidak ditemukan.', 404);
  if (job.userId !== me.id) return fail('File cetak milik user lain.', 403);
  const buf = await loadFile(job.filePath);
  return new Response(new Uint8Array(buf), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="cetak-resi-${job.id}.pdf"`, 'Cache-Control': 'no-store' },
  });
});
