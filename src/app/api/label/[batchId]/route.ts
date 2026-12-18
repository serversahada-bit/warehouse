import { fail, handle, requireUser } from '@/lib/auth';
import { labelBatch } from '@/lib/labelGenerator';
import { filterFromParams } from '@/lib/staged';
import { attachment } from '@/lib/storage';
import { ROLES } from '@/lib/access';

type Ctx = { params: Promise<{ batchId: string }> };

// Unduh ulang PDF label satu batch Label Generator dari Batch History (?gudang=1,3 = hanya gudang itu)
export const GET = handle(async (req: Request, ctx: Ctx) => {
  await requireUser(ROLES.WH);
  const id = Number((await ctx.params).batchId);
  if (!Number.isInteger(id) || id < 1) return fail('Batch tidak valid.');
  const { kode, pdf } = await labelBatch(id, filterFromParams(new URL(req.url).searchParams).gudang ?? []);
  return attachment(pdf, `label-${kode}.pdf`, 'application/pdf');
});
