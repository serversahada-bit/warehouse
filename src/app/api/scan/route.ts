import { fail, handle, ok, requireUser } from '@/lib/auth';
import { ROLES } from '@/lib/access';
import { dateOnly, todayInput } from '@/lib/format';
import { daftarPaket, scanPaket } from '@/lib/scan';
import { ALASAN_MAKS } from '@/lib/types';

// Scan Packing: paket dari batch tanggal itu (?tanggal=YYYY-MM-DD WIB, default hari ini; ?gudang=1,3 default semua)
export const GET = handle(async (req: Request) => {
  await requireUser(ROLES.SCAN);
  const sp = new URL(req.url).searchParams;
  const tanggal = sp.get('tanggal') || todayInput();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || Number.isNaN(dateOnly(tanggal).getTime())) return fail('Tanggal tidak valid.');
  const gudang = (sp.get('gudang') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
  return ok(await daftarPaket(tanggal, gudang));
});

// Satu tembakan scanner, atau tombol Perbarui ({ kode, perbarui: true, alasan }) untuk paket yang sudah di-scan. Barcode yang tidak bisa dicatat tetap 200: alasannya ada di `hasil` & `pesan`.
export const POST = handle(async (req: Request) => {
  const me = await requireUser(ROLES.SCAN);
  const { kode, perbarui, alasan } = (await req.json()) as { kode?: unknown; perbarui?: unknown; alasan?: unknown };
  if (typeof kode !== 'string') return fail('Kode tidak valid.');
  if (perbarui !== true) return ok(await scanPaket(kode, me.username));
  const teks = typeof alasan === 'string' ? alasan.replace(/\s+/g, ' ').trim() : '';
  if (!teks) return fail('Tulis alasan memperbarui waktu scan.');
  if (teks.length > ALASAN_MAKS) return fail(`Alasan maksimal ${ALASAN_MAKS} karakter.`);
  return ok(await scanPaket(kode, me.username, teks));
});
