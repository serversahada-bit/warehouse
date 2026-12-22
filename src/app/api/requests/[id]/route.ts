import prisma from '@/lib/db';
import { fail, handle, HttpError, ok, requireUser } from '@/lib/auth';
import { dateOnly } from '@/lib/format';
import { applyPosStock, assertBolehInbound, getStockItem, isItemType } from '@/lib/pos';
import { AKSES, CAN, isSuperAdmin } from '@/lib/access';

type Ctx = { params: Promise<{ id: string }> };

// Approval oleh user dengan izin Approve request (request buatan sendiri tidak bisa, kecuali Super Admin):
//   APPROVE qty == qty request -> APPROVED ; 0 < qty < request -> PARTIALLY_APPROVED (request ditutup)
//   REJECT -> REJECTED, stok tetap, alasan wajib
// Update status (hanya dari PENDING) + perubahan stok POS + movement berjalan dalam satu transaksi,
// jadi klik ganda / retry tidak bisa mengubah stok dua kali.
export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireUser('request.approve');
  const id = Number((await ctx.params).id);
  const body = (await req.json()) as { action?: string; qty?: number; tanggal?: string; catatan?: string; alasan?: string };
  const action = body.action === 'REJECT' ? 'REJECT' : body.action === 'APPROVE' ? 'APPROVE' : null;
  if (!action) return fail('Pilih Approve atau Reject.');
  if (action === 'REJECT' && !body.alasan?.trim()) return fail('Alasan penolakan wajib diisi.');

  const result = await prisma.$transaction(async (tx) => {
    const r = await tx.stockRequest.findUnique({ where: { id } });
    if (!r) throw new HttpError(404, 'Request tidak ditemukan.');
    if (r.status !== 'PENDING') throw new HttpError(409, `Request ${r.kode} sudah diproses (${r.status}).`);
    if (r.requestedById === me.id && !isSuperAdmin(me)) throw new HttpError(403, `Request ${r.kode} Anda buat sendiri, jadi harus di-approve orang lain.`);

    let qty: number | null = null;
    let status: 'APPROVED' | 'PARTIALLY_APPROVED' | 'REJECTED' = 'REJECTED';
    if (action === 'APPROVE') {
      qty = Number(body.qty);
      if (!Number.isInteger(qty) || qty <= 0) throw new HttpError(400, `Quantity harus angka bulat 1 sampai ${r.qtyRequest}.`);
      if (qty > r.qtyRequest) {
        throw new HttpError(400, `Request hanya ${r.qtyRequest} pcs. Approve ${r.qtyRequest}, lalu minta Admin OPS membuat request baru untuk kelebihannya (${qty - r.qtyRequest} pcs).`);
      }
      // Hadiahnya bisa saja baru dihubungkan ke Produk Utama setelah request dibuat
      const item = r.tipe === 'INBOUND' && r.itemType === 'gift' ? await getStockItem('gift', r.productId, tx) : null;
      if (item) assertBolehInbound(item);
      status = qty === r.qtyRequest ? 'APPROVED' : 'PARTIALLY_APPROVED';
    }

    // Kunci: hanya berhasil kalau masih PENDING
    const lock = await tx.stockRequest.updateMany({
      where: { id, status: 'PENDING' },
      data: {
        status, qtyApproved: qty, confirmedById: me.id, confirmedAt: new Date(),
        catatanWh: body.catatan?.trim() || null,
        rejectReason: action === 'REJECT' ? body.alasan!.trim() : null,
        tanggalProses: body.tanggal ? dateOnly(body.tanggal) : null,
      },
    });
    if (lock.count !== 1) throw new HttpError(409, 'Request sudah diproses oleh user lain.');

    if (qty) {
      const res = await applyPosStock(tx, {
        itemType: isItemType(r.itemType) ? r.itemType : 'product', itemId: r.productId,
        stockType: 'good', delta: r.tipe === 'INBOUND' ? qty : -qty,
        refKode: r.kode, jenis: r.tipe, userId: me.id, username: me.username,
        keterangan: `${r.tipe === 'INBOUND' ? 'Inbound' : 'Outbound'} ${qty}/${r.qtyRequest} pcs${r.catatan ? ` - ${r.catatan}` : ''}`,
      });
      await tx.stockRequest.update({
        where: { id },
        data: { stockBefore: res.before, stockAfter: res.after, posAdjustmentId: res.adjustmentId },
      });
    }
    return tx.stockRequest.findUnique({ where: { id } });
  }, { timeout: 15000 });

  const msg =
    result!.status === 'REJECTED' ? `Request ${result!.kode} ditolak. Stok tidak berubah.`
    : `Request ${result!.kode} ${result!.status === 'APPROVED' ? 'disetujui' : 'disetujui sebagian'}: stok ${result!.stockBefore} → ${result!.stockAfter} pcs (POS ikut terupdate).`;
  return ok(result, msg);
});

// Hapus request PENDING (Leader Warehouse, atau requester pemiliknya)
export const DELETE = handle(async (_req: Request, ctx: Ctx) => {
  const me = await requireUser(AKSES.REQUEST);
  const id = Number((await ctx.params).id);
  const r = await prisma.stockRequest.findUnique({ where: { id } });
  if (!r) return fail('Request tidak ditemukan.', 404);
  if (r.status !== 'PENDING') return fail('Hanya request PENDING yang bisa dihapus.');
  if (!CAN.approveStock(me) && r.requestedById !== me.id) return fail('Anda hanya bisa menghapus request milik sendiri.', 403);
  const del = await prisma.stockRequest.deleteMany({ where: { id, status: 'PENDING' } });
  if (!del.count) return fail('Request sudah diproses, tidak bisa dihapus.', 409);
  return ok(null, `Request ${r.kode} dihapus.`);
});
