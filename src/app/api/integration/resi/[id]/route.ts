import { timingSafeEqual } from 'node:crypto';
import prisma from '@/lib/db';
import { attachment, loadFile } from '@/lib/storage';

type Ctx = { params: Promise<{ id: string }> };

// Dipanggil server POS (tombol Download Resi di Data Pesanan). Diamankan dengan kunci bersama
// WMS_SYNC_KEY di header x-wms-key; POS sendiri yang mengecek login user-nya.
export async function GET(req: Request, ctx: Ctx) {
  const key = process.env.WMS_SYNC_KEY ?? '';
  const given = req.headers.get('x-wms-key') ?? '';
  if (!key || key.length !== given.length || !timingSafeEqual(Buffer.from(key), Buffer.from(given))) {
    return new Response(JSON.stringify({ ok: false, message: 'Tidak berwenang.' }), { status: 401, headers: { 'Content-Type': 'application/json' } });
  }
  const f = await prisma.resiFile.findUnique({ where: { id: Number((await ctx.params).id) }, include: { order: { select: { orderCode: true } } } });
  if (!f) return new Response(JSON.stringify({ ok: false, message: 'File resi tidak ditemukan.' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
  try {
    return attachment(await loadFile(f.filePath), `resi-${f.order.orderCode}-${f.awbNumber}.pdf`, 'application/pdf');
  } catch {
    return new Response(JSON.stringify({ ok: false, message: 'File resi hilang di server WMS.' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
  }
}
