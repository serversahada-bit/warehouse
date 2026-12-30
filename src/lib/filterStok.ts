// Filter daftar Inbound / Outbound Request dan Inbound RTS dari URL. Dipakai daftar di layar dan Export Excel, supaya isinya selalu sama.
import type { Prisma } from '@prisma/client';
import { CAN } from './access';
import { dateOnly, WIB_MS } from './format';
import { isItemType } from './pos';
import type { SessionUser } from './session';

const STATUSES = ['PENDING', 'APPROVED', 'PARTIALLY_APPROVED', 'REJECTED'] as const;

export const bacaTipe = (sp: URLSearchParams) => (sp.get('tipe') === 'OUTBOUND' ? 'OUTBOUND' : 'INBOUND');

/** ?dari= & ?sampai= (YYYY-MM-DD, keduanya ikut dihitung) sebagai Date UTC tengah malam. Kosong / tidak valid = tidak dibatasi. */
function bacaTanggal(sp: URLSearchParams, key: 'dari' | 'sampai'): Date | null {
  const v = sp.get(key) ?? '';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? dateOnly(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

/** Filter barang: itemType (product | gift) + productId (id produk atau id hadiah). */
export function whereRequest(sp: URLSearchParams, me: SessionUser): Prisma.StockRequestWhereInput {
  const [dari, sampai] = [bacaTanggal(sp, 'dari'), bacaTanggal(sp, 'sampai')];
  const status = STATUSES.find((s) => s === sp.get('status'));
  const productId = Number(sp.get('productId')) || undefined;
  const itemType = sp.get('itemType');
  return {
    tipe: bacaTipe(sp),
    ...(status ? { status } : {}),
    ...(isItemType(itemType) ? { itemType } : {}),
    ...(productId ? { productId } : {}),
    // Tanggal Req, dihitung per hari WIB
    ...(dari || sampai ? { requestedAt: { ...(dari ? { gte: new Date(dari.getTime() - WIB_MS) } : {}), ...(sampai ? { lt: new Date(sampai.getTime() - WIB_MS + 86400000) } : {}) } } : {}),
    ...(CAN.approveStock(me) ? {} : { requestedById: me.id }), // tanpa izin Approve: hanya pengajuan sendiri
  };
}

export function whereRetur(sp: URLSearchParams): Prisma.ReturRtsWhereInput {
  const [dari, sampai] = [bacaTanggal(sp, 'dari'), bacaTanggal(sp, 'sampai')];
  const status = sp.get('status');
  const productId = Number(sp.get('productId')) || undefined;
  const itemType = sp.get('itemType');
  const q = sp.get('q')?.trim();
  return {
    ...(status === 'PENDING' || status === 'APPROVED' ? { status } : {}),
    ...(isItemType(itemType) && productId ? { items: { some: { itemType, productId } } } : {}),
    ...(dari || sampai ? { tanggal: { ...(dari ? { gte: dari } : {}), ...(sampai ? { lte: sampai } : {}) } } : {}), // Tanggal RTS
    ...(q ? { OR: [{ noResi: { contains: q } }, { orderCode: { contains: q } }, { kode: { contains: q } }, { customerName: { contains: q } }] } : {}),
  };
}
