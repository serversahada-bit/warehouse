import { handle, ok, requireUser } from '@/lib/auth';
import { ROLES } from '@/lib/access';
import { listGifts, listProducts } from '@/lib/pos';

// Pilihan produk & hadiah untuk input retur manual dan filter. Tanpa harga & stok, karena dibuka juga oleh Packer.
export const GET = handle(async () => {
  await requireUser(ROLES.RTS);
  const [products, gifts] = await Promise.all([listProducts({ status: 'all' }), listGifts({ status: 'all' })]);
  return ok([
    ...products.map((p) => ({ itemType: 'product', id: p.id, name: p.product_name, sku: p.sku, stock: 0, status: p.status })),
    ...gifts.map((g) => ({ itemType: 'gift', id: g.id, name: g.gift_name, sku: g.sku, stock: 0, status: g.status })),
  ]);
});
