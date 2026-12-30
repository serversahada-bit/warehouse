// Filter daftar Inbound / Outbound Request dan Inbound RTS dari URL. Dipakai daftar di layar dan Export Excel, supaya isinya selalu sama.
import type { Prisma } from '@prisma/client';
import { CAN } from './access';
import { isItemType } from './pos';
import type { SessionUser } from './session';

const STATUSES = ['PENDING', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED'] as const;

export const bacaTipe = (sp: URLSearchParams) => (sp.get('tipe') === 'OUTBOUND' ? 'OUTBOUND' : 'INBOUND');

/** Filter barang: itemType (product | gift) + productId (id produk atau id hadiah). */
export function whereRequest(sp: URLSearchParams, me: SessionUser): Prisma.StockRequestWhereInput {
  const status = STATUSES.find((s) => s === sp.get('status'));
  const productId = Number(sp.get('productId')) || undefined;
  const itemType = sp.get('itemType');
  return {
    tipe: bacaTipe(sp),
    ...(status ? { status } : {}),
    ...(isItemType(itemType) ? { itemType } : {}),
    ...(productId ? { productId } : {}),
    ...(CAN.approveStock(me) ? {} : { requestedById: me.id }), // tanpa izin Approve: hanya pengajuan sendiri
  };
}

export function whereRetur(sp: URLSearchParams): Prisma.ReturRtsWhereInput {
  const status = sp.get('status');
  const productId = Number(sp.get('productId')) || undefined;
  const itemType = sp.get('itemType');
  const q = sp.get('q')?.trim();
  return {
    ...(status === 'PENDING' || status === 'APPROVED' ? { status } : {}),
    ...(isItemType(itemType) && productId ? { items: { some: { itemType, productId } } } : {}),
    ...(q ? { OR: [{ noResi: { contains: q } }, { orderCode: { contains: q } }, { kode: { contains: q } }, { customerName: { contains: q } }] } : {}),
  };
}
