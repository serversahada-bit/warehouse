import { fail, handle, HttpError, ok, requireUser } from '@/lib/auth';
import { ROLES } from '@/lib/access';
import { ambilLagi, daftarBatal, prosesBatal } from '@/lib/batal';

export const GET = handle(async () => {
  await requireUser(ROLES.WH);
  return ok(await daftarBatal());
});

// { aksi: 'KEMBALI' | 'TIDAK_ADA', pesanan: [{ source, posOrderId }], catatan } atau { aksi: 'AMBIL_LAGI', id }.
// Tiap pesanan punya transaksi sendiri: satu yang gagal tidak membatalkan yang lain.
export const POST = handle(async (req: Request) => {
  const me = await requireUser(ROLES.WH);
  const body = (await req.json()) as { aksi?: unknown; pesanan?: unknown; catatan?: unknown; id?: unknown };
  const { aksi } = body;
  if (aksi === 'AMBIL_LAGI') return ok(null, `Stok untuk pesanan ${await ambilLagi(Number(body.id), me)} sudah dipotong lagi.`);
  if (aksi !== 'KEMBALI' && aksi !== 'TIDAK_ADA') return fail('Aksi tidak dikenal.');
  if (!Array.isArray(body.pesanan) || !body.pesanan.length || body.pesanan.length > 300) return fail('Pilih pesanannya dulu (maksimal 300).');

  const catatan = String(body.catatan ?? '').trim().slice(0, 500) || null;
  let berhasil = 0;
  const gagal: string[] = [];
  for (const p of body.pesanan as ({ source?: unknown; posOrderId?: unknown } | null)[]) {
    try {
      await prosesBatal(p?.source, p?.posOrderId, aksi, catatan, me);
      berhasil++;
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      gagal.push(e.message);
    }
  }
  if (!berhasil) return fail(gagal.slice(0, 5).join(' '), 409);
  return ok({ berhasil, gagal }, `${berhasil} pesanan batal ${aksi === 'KEMBALI' ? 'dikembalikan ke stok' : 'ditandai tidak ada barangnya'}.${gagal.length ? ` ${gagal.length} gagal: ${gagal.slice(0, 3).join(' ')}` : ''}`);
});
