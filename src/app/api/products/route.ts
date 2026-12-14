import { handle, HttpError, ok, requireUser } from '@/lib/auth';
import { listProducts } from '@/lib/pos';
import { ROLES } from '@/lib/access';

// Daftar produk = master produk POS + stok gudang ini (warehouse_stock)
export const GET = handle(async (req: Request) => {
  await requireUser();
  const sp = new URL(req.url).searchParams;
  const status = sp.get('status');
  const products = await listProducts({
    q: sp.get('q')?.trim() || undefined,
    status: status === 'inactive' || status === 'all' ? status : 'active',
  });
  return ok(products);
});

// Tambah Produk dimatikan (2026-12-05): produk baru hanya dibuat di POS.
// Versi lama (createProduct ke master POS) ada di Warehouse_backup_20261205_sebelum_hapus_tambah_produk.
export const POST = handle(async () => {
  await requireUser(ROLES.STOCK);
  throw new HttpError(405, 'Tambah Produk tidak tersedia di Warehouse. Tambahkan produk baru lewat POS.');
});
