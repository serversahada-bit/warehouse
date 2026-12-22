import { handle, ok, requireUser } from '@/lib/auth';
import { cekRetur } from '@/lib/retur';

// Isi paket dari barcode yang di-scan (?kode=). Tidak menyimpan apa pun.
export const GET = handle(async (req: Request) => {
  await requireUser('rts.input');
  return ok(await cekRetur(new URL(req.url).searchParams.get('kode') ?? ''));
});
