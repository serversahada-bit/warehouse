import { angka } from '@/lib/format';
import type { StokRinci as Rinci } from '@/lib/types';

/** Tersedia + Diproses (+ Batal) = Total fisik, lalu Bad terpisah. Hitungannya di src/lib/stok.ts. */
export default function StokRinci({ s }: { s: Rinci & { stock: number; bad_stock: number } }) {
  const kotak = [
    { label: 'Tersedia', nilai: s.stock, ket: 'Stok POS, masih bisa dijual', warna: 'text-emerald-700' },
    { label: 'Diproses', nilai: s.diproses, ket: 'Sudah dipesan, paketnya belum di-scan', warna: 'text-amber-700' },
    ...(s.batal ? [{ label: 'Batal', nilai: s.batal, ket: 'Belum dikembalikan ke stok', warna: 'text-red-600' }] : []),
    { label: 'Total (fisik)', nilai: s.total, ket: 'Yang seharusnya ada di rak', warna: 'text-[#3b0764]', total: true },
    { label: 'Bad', nilai: s.bad_stock, ket: 'Barang rusak, dihitung terpisah', warna: s.bad_stock ? 'text-red-600' : 'text-[var(--text-muted)]' },
  ];
  return (
    <dl className="m-0 mb-3 grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
      {kotak.map((k) => (
        <div key={k.label} className={`rounded-xl border px-3 py-2 ${k.total ? 'border-purple-400 bg-purple-50' : 'border-[var(--border)] bg-white'}`}>
          <dt className="text-xs font-bold text-[var(--text-soft)]">{k.label}</dt>
          <dd className={`m-0 text-xl font-extrabold ${k.warna}`}>{angka(k.nilai)} <span className="text-xs font-semibold">pcs</span></dd>
          <dd className="m-0 text-[11px] text-[var(--text-muted)]">{k.ket}</dd>
        </div>
      ))}
    </dl>
  );
}
