import prisma from '@/lib/db';
import { handle, ok, requireUser } from '@/lib/auth';
import { ROLES } from '@/lib/access';
import { barangOpname, belumScanHariIni, opnameInclude, simpanOpname } from '@/lib/opname';

// Daftar barang yang dihitung (tanpa angka sistem), paket hari ini yang belum di-scan, dan riwayat opname
export const GET = handle(async () => {
  await requireUser(ROLES.SCAN);
  const [barang, belumScan, riwayat] = await Promise.all([
    barangOpname(),
    belumScanHariIni(),
    prisma.stockOpname.findMany({ orderBy: { id: 'desc' }, take: 60, include: opnameInclude }),
  ]);
  return ok({ barang, belumScan, riwayat });
});

// { items: [{ itemType, productId, good, bad, keterangan, sistemGood, sistemBad }] }, angka sistemnya dari /api/opname/cek
export const POST = handle(async (req: Request) => {
  const me = await requireUser(ROLES.SCAN);
  const { items } = (await req.json()) as { items?: unknown };
  const { opname, selisih } = await simpanOpname(items, me);
  return ok(opname, !selisih ? `Opname ${opname.kode} tersimpan, semua cocok.`
    : opname.status === 'APPROVED' ? `Opname ${opname.kode} tersimpan, stok sudah dikoreksi.`
    : `Opname ${opname.kode} tersimpan, selisihnya menunggu persetujuan Leader.`);
});
