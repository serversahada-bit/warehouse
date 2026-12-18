import type { Prisma } from '@prisma/client';
import prisma from '@/lib/db';
import { handle, ok, requireUser } from '@/lib/auth';
import { isItemType } from '@/lib/pos';
import { ROLES } from '@/lib/access';
import { returInclude, simpanRetur, type InputRetur } from '@/lib/retur';

export const GET = handle(async (req: Request) => {
  await requireUser(ROLES.RTS);
  const sp = new URL(req.url).searchParams;
  const status = sp.get('status');
  const productId = Number(sp.get('productId')) || undefined;
  const itemType = sp.get('itemType');
  const q = sp.get('q')?.trim();
  const where: Prisma.ReturRtsWhereInput = {
    ...(status === 'PENDING' || status === 'APPROVED' ? { status } : {}),
    ...(isItemType(itemType) && productId ? { items: { some: { itemType, productId } } } : {}),
    ...(q ? { OR: [{ noResi: { contains: q } }, { orderCode: { contains: q } }, { kode: { contains: q } }, { customerName: { contains: q } }] } : {}),
  };
  return ok(await prisma.returRts.findMany({ where, orderBy: [{ status: 'asc' }, { id: 'desc' }], take: 300, include: returInclude }));
});

// Catat retur: { metode: 'SCAN', source, posOrderId, items } atau { metode: 'MANUAL', noResi, tanggal, items }.
// items = [{ itemType, productId, good, bad }]. Aturannya di src/lib/retur.ts.
export const POST = handle(async (req: Request) => {
  const me = await requireUser(ROLES.SCAN);
  const r = await simpanRetur((await req.json()) as InputRetur, me);
  return ok(r, r.status === 'APPROVED' ? `Retur ${r.kode} tersimpan, stok sudah masuk.` : `Retur ${r.kode} tersimpan, menunggu approval Leader.`);
});
