import { handle, ok, requireUser } from '@/lib/auth';
import { ROLES } from '@/lib/access';
import { cekOpname } from '@/lib/opname';

// Bandingkan hitungan fisik dengan Total menurut sistem. Tidak menyimpan apa pun.
export const POST = handle(async (req: Request) => {
  await requireUser(ROLES.SCAN);
  return ok(await cekOpname(((await req.json()) as { items?: unknown }).items));
});
