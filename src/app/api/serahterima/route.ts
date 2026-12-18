import { fail, handle, ok, requireUser } from '@/lib/auth';
import { ROLES } from '@/lib/access';
import { dateOnly, todayInput } from '@/lib/format';
import { daftarSerahTerima, tandaiDiambil } from '@/lib/serahTerima';
import { lupaScan } from '@/lib/stok';

// ?tanggal=YYYY-MM-DD (tanggal diambil, WIB) &gudang=1,3 (default semua)
export const GET = handle(async (req: Request) => {
  await requireUser(ROLES.SCAN);
  const sp = new URL(req.url).searchParams;
  const tanggal = sp.get('tanggal') || todayInput();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || Number.isNaN(dateOnly(tanggal).getTime())) return fail('Tanggal tidak valid.');
  const gudang = (sp.get('gudang') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const [data, lupa] = await Promise.all([daftarSerahTerima(tanggal, gudang), lupaScan()]);
  return ok({ ...data, lupa });
});

// { ids: [...] } -> Diambil Kurir. Status POS tidak berubah.
export const POST = handle(async (req: Request) => {
  const me = await requireUser(ROLES.SCAN);
  const r = await tandaiDiambil(((await req.json()) as { ids?: unknown }).ids, me.username);
  const catatan = r.jangan.length ? ` ${r.jangan.length} paket TIDAK ditandai karena batal / RTS di POS: ${r.jangan.slice(0, 5).join(', ')}${r.jangan.length > 5 ? ', …' : ''}.`
    : r.dilewati ? ` ${r.dilewati} paket dilewati karena sudah ditandai orang lain atau scan-nya dibatalkan.` : '';
  if (!r.jumlah) return fail(`Tidak ada paket yang ditandai.${catatan}`, 409);
  return ok(r, `${r.jumlah} paket ditandai Diambil Kurir.${catatan}`);
});
