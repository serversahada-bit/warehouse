import { fail, handle, ok, requireUser } from '@/lib/auth';
import { checkPrintable, commitPrint } from '@/lib/print';

// mode=check  : cek resi mana yang valid & siapa/kapan terakhir dicetak (untuk konfirmasi cetak ulang)
// mode=commit : catat perintah cetak (First Print / Reprint) + buat PDF gabungan
export const POST = handle(async (req: Request) => {
  const me = await requireUser('batch.operasi');
  const body = (await req.json()) as { mode?: string; ids?: number[]; key?: string; confirmReprint?: boolean; batchId?: number };
  const ids = (body.ids ?? []).map(Number).filter(Boolean);
  if (!ids.length) return fail('Pilih minimal satu pesanan.');
  if (ids.length > 1000) return fail('Maksimal 1000 resi per sekali cetak.');

  if (body.mode === 'check') return ok(await checkPrintable(ids));
  if (body.mode === 'commit') {
    const batchId = Number(body.batchId);
    const r = await commitPrint(ids, body.key ?? '', !!body.confirmReprint, me, Number.isInteger(batchId) && batchId > 0 ? batchId : undefined);
    return ok(r, r.reused ? 'Perintah cetak ini sudah tercatat sebelumnya.' : `${r.count} resi dicatat sebagai perintah cetak.`);
  }
  return fail('Mode tidak dikenal.');
});
