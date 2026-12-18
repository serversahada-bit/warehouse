import { fail, handle, ok, requireUser } from '@/lib/auth';
import { stampWib } from '@/lib/format';
import { generateLabels, ordersLabel } from '@/lib/labelGenerator';
import { attachment } from '@/lib/storage';
import { ROLES } from '@/lib/access';

const MAX_LABEL = 500;
const bersih = (ids: unknown[]) => [...new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))];

// Label Generator: pesanan Ready To Ship yang resinya = Order ID (+ yang resinya kosong / keliru) di gudang yang dipilih
export const GET = handle(async (req: Request) => {
  await requireUser(ROLES.RESI_WH);
  const gudang = bersih((new URL(req.url).searchParams.get('gudang') ?? '').split(','));
  if (!gudang.length) return fail('Pilih minimal satu gudang.');
  return ok((await ordersLabel({ gudang })).map((x) => x.order));
});

// Buat satu PDF label internal untuk pesanan yang dicentang
export const POST = handle(async (req: Request) => {
  const me = await requireUser(ROLES.RESI_WH);
  const body = (await req.json()) as { ids?: unknown; ulang?: boolean };
  const ids = Array.isArray(body.ids) ? bersih(body.ids) : [];
  if (!ids.length) return fail('Centang minimal satu pesanan.');
  if (ids.length > MAX_LABEL) return fail(`Maksimal ${MAX_LABEL} label sekali buat.`);

  const { pdf, batch, jumlah, dilewati } = await generateLabels(ids, body.ulang === true, me);
  const res = attachment(pdf, `label-internal-${jumlah}-${stampWib()}.pdf`, 'application/pdf');
  res.headers.set('X-Label-Batch', batch);
  res.headers.set('X-Label-Jumlah', String(jumlah));
  res.headers.set('X-Label-Dilewati', String(dilewati));
  return res;
});
