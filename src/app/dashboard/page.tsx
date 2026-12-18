'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Loader, Truck, RotateCcw, ShoppingBasket, ArrowDownToLine, ArrowUpFromLine, Printer, LogIn, PackageX, ClipboardCheck } from 'lucide-react';
import { Loading, TabLabel } from '@/components/ui';
import { useUser } from '@/components/UserContext';
import { api, alertErr } from '@/lib/client';
import { angka } from '@/lib/format';

type Data = {
  orders: { pending: number; shipping: number; rts: number; total: number };
  pendingInbound: number;
  pendingOutbound: number;
  pendingRts: number;
  pesananBatal: number;
  pendingOpname: number;
  matchedUnprinted: number;
  syncFailed: number;
  syncFailedMp: number;
  stock: { id: number; kode: string | null; sku: string | null; nama: string; tersedia: number; diproses: number; batal: number; total: number; badStock: number }[];
};

function StatCard({ label, value, icon, href, wide }: { label: string; value: number; icon: React.ReactNode; href: string; wide?: boolean }) {
  return (
    <Link
      href={href}
      className={`mcard flex items-center justify-between gap-4 px-6 ${wide ? 'py-6' : 'py-4'} hover:-translate-y-0.5 transition-transform`}
    >
      <div>
        <p className={`m-0 font-extrabold tracking-tight text-purple-700 ${wide ? 'text-4xl' : 'text-3xl'}`}>{angka(value)}</p>
        <p className="m-0 mt-1 text-sm font-semibold uppercase tracking-wide text-[#1f1235]">{label}</p>
      </div>
      <div className="text-[#1f1235]">{icon}</div>
    </Link>
  );
}

export default function DashboardPage() {
  const user = useUser();
  const [data, setData] = useState<Data | null>(null);

  useEffect(() => {
    api<Data>('/api/dashboard').then((r) => setData(r.data)).catch(alertErr);
  }, []);

  if (!data) return <Loading />;

  const orderHref = (q: string) => (user.role === 'ADMIN_WH' ? `/dataall${q}` : user.role === 'ADMIN_RESI' ? `/generateorder${q}` : '/dashboard');
  const tugas = [
    data.pendingInbound > 0 && { href: '/inboundproduct?status=PENDING', icon: <ArrowDownToLine size={12} />, text: `${data.pendingInbound} inbound request` },
    data.pendingOutbound > 0 && { href: '/outboundproduct?status=PENDING', icon: <ArrowUpFromLine size={12} />, text: `${data.pendingOutbound} outbound request` },
    data.pendingRts > 0 && { href: '/inboundrts?status=PENDING', icon: <LogIn size={12} />, text: `${data.pendingRts} inbound RTS` },
    data.pendingOpname > 0 && { href: '/stockopname', icon: <ClipboardCheck size={12} />, text: `${data.pendingOpname} selisih opname` },
    data.pesananBatal > 0 && { href: '/pesananbatal', icon: <PackageX size={12} />, text: `${data.pesananBatal} pesanan batal` },
    user.role === 'ADMIN_WH' && data.matchedUnprinted > 0 && { href: '/dataall?matchStatus=MATCHED&printStatus=NOT_PRINTED', icon: <Printer size={12} />, text: `${data.matchedUnprinted} resi siap dicetak` },
    user.role !== 'ADMIN_OPS' && data.syncFailed > 0 && { href: '/generateorder?syncStatus=FAILED', icon: <RotateCcw size={12} />, text: `${data.syncFailed} resi gagal sinkron POS` },
    user.role !== 'ADMIN_OPS' && data.syncFailedMp > 0 && { href: '/generateorder?jenis=MARKETPLACE&syncStatus=FAILED', icon: <RotateCcw size={12} />, text: `${data.syncFailedMp} resi marketplace gagal sinkron POS` },
  ].filter(Boolean) as { href: string; icon: React.ReactNode; text: string }[];

  return (
    <div className="grid gap-5">
      <div className="grid gap-4 grid-cols-1 md:grid-cols-3">
        <StatCard label="Pending Order" value={data.orders.pending} href={orderHref('?matchStatus=WAITING_AWB')} icon={<Loader size={30} strokeWidth={2.4} />} />
        <StatCard label="Shipping Order" value={data.orders.shipping} href={orderHref('?printStatus=PRINTED')} icon={<Truck size={30} strokeWidth={2.2} />} />
        <StatCard label="Retur To Sender" value={data.orders.rts} href={user.role === 'ADMIN_RESI' ? '/dashboard' : '/inboundrts'} icon={<RotateCcw size={30} strokeWidth={2.4} />} />
      </div>
      <StatCard label="Total Order" value={data.orders.total} href={orderHref('')} icon={<ShoppingBasket size={34} strokeWidth={2.2} />} wide />
      <p className="m-0 -mt-2 text-xs text-[var(--text-muted)]">Order = pesanan POS berstatus Processing yang sudah di-Generate. Pending = menunggu resi (Waiting AWB), Shipping = resi sudah dicetak. Stok di bawah dibaca langsung dari POS.</p>

      {tugas.length > 0 && (
        <div className="mcard px-5 py-3 flex flex-wrap gap-2 items-center">
          <span className="text-sm font-bold">{user.role === 'ADMIN_WH' ? 'Perlu approval / proses:' : 'Menunggu Admin WH:'}</span>
          {tugas.map((t) => (
            <Link key={t.href} href={t.href} className="badge badge--pending">{t.icon} {t.text}</Link>
          ))}
        </div>
      )}

      <div>
        <TabLabel>Summary Stock</TabLabel>
      </div>
      <div className="mcard overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th className="!text-center">Produk</th>
              <th className="!text-center" title="Stok POS, masih bisa dijual">Tersedia</th>
              <th className="!text-center" title="Sudah dipesan, paketnya belum di-scan">Diproses</th>
              <th className="!text-center" title="Yang seharusnya ada di rak">Total (fisik)</th>
              <th className="!text-center">Bad Stock</th>
            </tr>
          </thead>
          <tbody>
            {data.stock.map((p, i) => (
              <tr key={p.id} className={i % 2 === 0 ? 'bg-[#faf7fd]' : ''}>
                <td className="font-semibold uppercase">{p.nama} <span className="text-[11px] font-normal text-[var(--text-muted)] normal-case">{p.sku}</span></td>
                <td className="!text-center font-semibold text-emerald-700">{angka(p.tersedia)}</td>
                <td className="!text-center font-semibold text-amber-700">{angka(p.diproses)}{p.batal > 0 && <span className="block text-xs font-normal">+ {angka(p.batal)} batal</span>}</td>
                <td className="!text-center font-extrabold">{angka(p.total)}</td>
                <td className="!text-center font-semibold text-red-600">{angka(p.badStock)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
