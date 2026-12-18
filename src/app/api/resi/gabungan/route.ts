import prisma from '@/lib/db';
import { fail, handle, requireUser } from '@/lib/auth';
import { stampWib } from '@/lib/format';
import { mergeResiPdf } from '@/lib/print';
import { stagedWhere, type StagedFilter } from '@/lib/staged';
import { attachment } from '@/lib/storage';
import { ROLES } from '@/lib/access';

const MAX_RESI = 1000;

// SATU PDF gabungan label resi matched (resi + daftar produk & jumlah), urut nomor resi, dari pilihan (ids) atau filter halaman.
// Sama seperti Download Resi: tidak mengubah status cetak.
export const POST = handle(async (req: Request) => {
  await requireUser(ROLES.RESI_WH);
  const body = (await req.json()) as { ids?: number[]; filter?: StagedFilter };
  const ids = body.ids ? [...new Set(body.ids.map(Number).filter(Boolean))] : null;
  if (ids ? !ids.length : !body.filter) return fail('Tidak ada pesanan yang dipilih.');

  const orders = await prisma.stagedOrder.findMany({
    where: { AND: [stagedWhere({ ...(body.filter ?? {}), ids }), { matchStatus: 'MATCHED', activeResiId: { not: null } }] },
    take: MAX_RESI + 1,
    select: { id: true, orderCode: true },
  });
  if (!orders.length) return fail('Belum ada resi yang matched untuk digabung.');
  if (orders.length > MAX_RESI) return fail(`Maksimal ${MAX_RESI} resi per PDF gabungan. Persempit filternya dulu.`);

  const { pdf, included } = await mergeResiPdf(orders.map((o) => o.id));
  if (!included.length) return fail('File resi tidak dapat dibaca dari penyimpanan server.', 500);

  const res = attachment(await pdf.save(), `resi-gabungan-${included.length}-${stampWib()}.pdf`, 'application/pdf');
  const hilang = orders.filter((o) => !included.includes(o.id)).map((o) => o.orderCode);
  res.headers.set('X-Resi-Jumlah', String(included.length));
  if (hilang.length) res.headers.set('X-Resi-Hilang', encodeURIComponent(hilang.slice(0, 50).join(', ')));
  return res;
});
