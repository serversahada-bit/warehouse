import prisma from '@/lib/db';
import { fail, handle, HttpError, ok, requireUser } from '@/lib/auth';
import { dateOnly } from '@/lib/format';
import { applyPosStock, isItemType } from '@/lib/pos';
import { ROLES } from '@/lib/access';

type Ctx = { params: Promise<{ id: string }> };

// Approval Inbound RTS (Leader Warehouse):
//   APPROVE = produk bagus -> good stock POS + qty
//   REJECT  = produk rusak -> bad stock POS + qty
export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireUser(ROLES.WH);
  const id = Number((await ctx.params).id);
  const body = (await req.json()) as { action?: string; qty?: number; tanggal?: string; catatan?: string; alasan?: string };
  const action = body.action === 'REJECT' ? 'REJECT' : body.action === 'APPROVE' ? 'APPROVE' : null;
  if (!action) return fail('Pilih Approved (produk bagus) atau Reject (produk rusak).');

  const result = await prisma.$transaction(async (tx) => {
    const r = await tx.returRts.findUnique({ where: { id } });
    if (!r) throw new HttpError(404, 'Data RTS tidak ditemukan.');
    if (r.status !== 'PENDING') throw new HttpError(409, `RTS ${r.kode} sudah diproses (${r.status}).`);
    const qty = Number(body.qty ?? r.qty);
    if (!Number.isInteger(qty) || qty <= 0 || qty > r.qty) throw new HttpError(400, `Quantity harus 1 sampai ${r.qty}.`);
    const good = action === 'APPROVE';

    const lock = await tx.returRts.updateMany({
      where: { id, status: 'PENDING' },
      data: {
        status: good ? 'APPROVED' : 'REJECTED', kondisi: good ? 'GOOD' : 'BAD', qtyApproved: qty,
        catatanWh: [body.catatan?.trim(), body.alasan?.trim()].filter(Boolean).join(' | ') || null,
        confirmedById: me.id, confirmedAt: new Date(), tanggalProses: body.tanggal ? dateOnly(body.tanggal) : null,
      },
    });
    if (lock.count !== 1) throw new HttpError(409, 'Data sudah diproses user lain.');

    const res = await applyPosStock(tx, {
      itemType: isItemType(r.itemType) ? r.itemType : 'product', itemId: r.productId,
      stockType: good ? 'good' : 'bad', delta: qty, refKode: r.kode,
      jenis: good ? 'RTS_GOOD' : 'RTS_BAD', userId: me.id, username: me.username,
      keterangan: `RTS ${good ? 'produk bagus' : 'produk rusak'}${r.noResi ? ` resi ${r.noResi}` : ''}${r.keterangan ? ` - ${r.keterangan}` : ''}`,
    });
    return tx.returRts.update({ where: { id }, data: { stockBefore: res.before, stockAfter: res.after, posAdjustmentId: res.adjustmentId } });
  }, { timeout: 15000 });

  return ok(result, action === 'APPROVE' ? 'RTS disetujui: masuk Good Stock (POS terupdate).' : 'RTS di-reject: masuk Bad Stock (POS terupdate).');
});

export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  await requireUser(ROLES.WH);
  const id = Number((await ctx.params).id);
  const r = await prisma.returRts.findUnique({ where: { id } });
  if (!r) return fail('Data RTS tidak ditemukan.', 404);
  const del = await prisma.returRts.deleteMany({ where: { id, status: 'PENDING' } });
  if (!del.count) return fail('Hanya RTS PENDING yang bisa dihapus.');
  return ok(null, `RTS ${r.kode} dihapus.`);
});
