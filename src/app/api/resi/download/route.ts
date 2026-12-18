import JSZip from 'jszip';
import prisma from '@/lib/db';
import { fail, handle, requireUser } from '@/lib/auth';
import { attachment, loadFile } from '@/lib/storage';
import { batchInclude, stagedWhere, type StagedFilter } from '@/lib/staged';
import { kodeBatch } from '@/lib/types';
import { ROLES } from '@/lib/access';

// Download Resi massal (ZIP): hanya resi valid + ringkasan pesanan yang belum punya resi.
// Tidak mengubah status cetak.
export const POST = handle(async (req: Request) => {
  await requireUser(ROLES.WH);
  const body = (await req.json()) as { ids?: number[]; filter?: StagedFilter; batchId?: number };
  const where = stagedWhere({ ...(body.filter ?? {}), ids: body.ids?.map(Number), batchId: body.batchId ?? body.filter?.batchId });
  const orders = await prisma.stagedOrder.findMany({
    where,
    orderBy: { id: 'asc' },
    take: 2000,
    select: { id: true, orderCode: true, customerName: true, matchStatus: true, awbNumber: true, activeResiId: true, ...batchInclude },
  });
  if (!orders.length) return fail('Tidak ada pesanan yang dipilih.');

  const zip = new JSZip();
  const tanpa: string[] = [];
  let n = 0;
  const files = await prisma.resiFile.findMany({ where: { id: { in: orders.map((o) => o.activeResiId).filter((x): x is number => !!x) } } });
  for (const o of orders) {
    const f = o.matchStatus === 'MATCHED' ? files.find((x) => x.id === o.activeResiId) : undefined;
    if (!f) {
      tanpa.push(`${o.orderCode};${o.customerName};${kodeBatch(o)};${o.matchStatus === 'SKIPPED' ? 'Dilewati' : 'Belum ada resi'}`);
      continue;
    }
    try {
      zip.file(`${o.orderCode}_${f.awbNumber}.pdf`, await loadFile(f.filePath));
      n++;
    } catch {
      tanpa.push(`${o.orderCode};${o.customerName};${kodeBatch(o)};File resi hilang di server`);
    }
  }
  zip.file(
    'RINGKASAN.txt',
    [`Resi valid di dalam ZIP: ${n}`, `Pesanan tanpa resi valid: ${tanpa.length}`, '', 'Order ID;Pelanggan;Batch;Keterangan', ...tanpa].join('\r\n'),
  );
  if (!n) return fail(`Tidak ada resi valid pada ${orders.length} pesanan yang dipilih (${tanpa.length} belum punya resi).`);
  const buf = await zip.generateAsync({ type: 'uint8array' });
  const batch = body.batchId ? orders[0].batches.find((b) => b.batch.id === body.batchId)?.batch.kode : null;
  return attachment(buf, `resi-${batch ? `batch-${batch}` : 'pilihan'}-${n}.zip`, 'application/zip');
});
