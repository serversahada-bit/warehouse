import prisma from '@/lib/db';
import { fail, handle, ok, requireUser } from '@/lib/auth';
import { dateOnly } from '@/lib/format';
import { listProducts } from '@/lib/pos';
import { ROLES } from '@/lib/access';

// Rekap harian: pcs per produk & paket per ekspedisi yang keluar gudang, dihitung dari resi yang
// pertama kali dicetak (First Print) pada tanggal tersebut (WIB). Semua tanggal & ekspedisi tampil.
// Item hadiah tidak dihitung di kolom produk; totalnya dikembalikan terpisah di `hadiah`.
export const GET = handle(async (req: Request) => {
  await requireUser(ROLES.WH);
  const sp = new URL(req.url).searchParams;
  const start = sp.get('start');
  const end = sp.get('end');
  if (!start || !end) return fail('Tanggal mulai dan akhir wajib diisi.');
  const s = dateOnly(start);
  const e = dateOnly(end);
  if (e < s) return fail('Tanggal akhir harus setelah tanggal mulai.');
  const hari = Math.round((e.getTime() - s.getTime()) / 86400000) + 1;
  if (hari > 366) return fail('Rentang maksimal 1 tahun.');
  const WIB = 7 * 3600000;

  const [products, orders] = await Promise.all([
    listProducts({ status: 'active' }),
    prisma.stagedOrder.findMany({
      where: { firstPrintedAt: { gte: new Date(s.getTime() - WIB), lt: new Date(e.getTime() + 86400000 - WIB) } },
      select: { firstPrintedAt: true, courierName: true, items: { select: { posProductId: true, isGift: true, posGiftId: true, productName: true, qty: true } } },
    }),
  ]);

  const perTanggal = new Map<string, Record<number, number>>();
  const perEkspedisi = new Map<string, number>();
  const perHadiah = new Map<string, { nama: string; jumlah: number }>();
  for (const o of orders) {
    const key = new Date(o.firstPrintedAt!.getTime() + WIB).toISOString().slice(0, 10);
    const row = perTanggal.get(key) ?? {};
    for (const it of o.items) {
      if (it.isGift) {
        const k = it.posGiftId ? `g${it.posGiftId}` : `n${it.productName}`;
        const h = perHadiah.get(k) ?? { nama: it.productName, jumlah: 0 };
        h.jumlah += it.qty;
        perHadiah.set(k, h);
      } else if (it.posProductId) {
        row[it.posProductId] = (row[it.posProductId] ?? 0) + it.qty;
      }
    }
    perTanggal.set(key, row);
    const eks = (o.courierName || 'TANPA EKSPEDISI').toUpperCase();
    perEkspedisi.set(eks, (perEkspedisi.get(eks) ?? 0) + 1);
  }

  const cols = products.map((p) => ({ id: p.id, kode: p.product_code || p.sku || String(p.id), nama: p.product_name }));
  const rows = Array.from({ length: hari }, (_, i) => {
    const tanggal = new Date(s.getTime() + i * 86400000).toISOString().slice(0, 10);
    const q = perTanggal.get(tanggal) ?? {};
    return { tanggal, qty: cols.map((c) => q[c.id] ?? 0), jumlah: cols.reduce((sum, c) => sum + (q[c.id] ?? 0), 0) };
  });
  const ekspedisi = [...perEkspedisi.entries()].sort((a, b) => b[1] - a[1]).map(([nama, jumlah]) => ({ nama, jumlah }));
  const hadiah = [...perHadiah.values()].sort((a, b) => b.jumlah - a.jumlah);
  return ok({ products: cols, rows, ekspedisi, totalPaket: orders.length, hadiah });
});
