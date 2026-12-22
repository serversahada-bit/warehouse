import { handle, HttpError, ok, requireUser } from '@/lib/auth';
import { AKSES } from '@/lib/access';
import { produkDenganStok } from '@/lib/stok';

// Daftar produk = master produk POS + stok gudang ini: Tersedia (warehouse_stock), Diproses, Total fisik
export const GET = handle(async (req: Request) => {
  await requireUser(AKSES.PRODUK);
  const sp = new URL(req.url).searchParams;
  const status = sp.get('status');
  const products = await produkDenganStok({
    q: sp.get('q')?.trim() || undefined,
    status: status === 'inactive' || status === 'all' ? status : 'active',
  });
  return ok(products);
});

// Tambah Produk dimatikan (2026-12-05): produk baru hanya dibuat di POS.
// Versi lama (createProduct ke master POS) ada di Warehouse_backup_20261205_sebelum_hapus_tambah_produk.
export const POST = handle(async () => {
  await requireUser('produk.kelola');
  throw new HttpError(405, 'Tambah Produk tidak tersedia di Warehouse. Tambahkan produk baru lewat POS.');
});
