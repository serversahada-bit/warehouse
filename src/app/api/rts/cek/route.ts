import { handle, ok, requireUser } from '@/lib/auth';
import { ROLES } from '@/lib/access';
import { cekRetur } from '@/lib/retur';

// Isi paket dari barcode yang di-scan (?kode=). Tidak menyimpan apa pun.
export const GET = handle(async (req: Request) => {
  await requireUser(ROLES.SCAN);
  return ok(await cekRetur(new URL(req.url).searchParams.get('kode') ?? ''));
});
