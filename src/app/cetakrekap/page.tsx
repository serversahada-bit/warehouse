'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Printer } from 'lucide-react';
import { Loading } from '@/components/ui';
import { alertErr } from '@/lib/client';
import { tglJam } from '@/lib/format';
import { MATCH_LABEL, PRINT_LABEL, itemRingkas, kodeBatch, type StagedOrder } from '@/lib/types';

export default function CetakRekapWrapper() {
  return (
    <Suspense fallback={<Loading />}>
      <CetakRekap />
    </Suspense>
  );
}

// Cetak rekap data pesanan (tabel). Ini BUKAN cetak resi: status cetak resi tidak berubah.
function CetakRekap() {
  const sp = useSearchParams();
  const [rows, setRows] = useState<StagedOrder[] | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const ids = sp.get('ids')?.split(',').map(Number).filter(Boolean) ?? [];
        const all: StagedOrder[] = [];
        const p = new URLSearchParams(sp);
        p.delete('ids');
        p.set('size', '200');
        for (let page = 1; page <= 10; page++) {
          p.set('page', String(page));
          const r = await fetch(`/api/staged?${p}`, { cache: 'no-store' }).then((x) => x.json());
          if (!r.ok) throw new Error(r.message);
          all.push(...r.data.rows);
          if (all.length >= r.data.total || !r.data.rows.length) break;
        }
        setRows(ids.length ? all.filter((o) => ids.includes(o.id)) : all);
      } catch (err) {
        alertErr(err);
      }
    })();
  }, [sp]);

  if (!rows) return <Loading />;
  return (
    <div>
      <div className="no-print flex items-center justify-between mb-4">
        <p className="m-0 text-sm text-[var(--text-soft)]">{rows.length} pesanan. Cetak rekap ini tidak mengubah status cetak resi.</p>
        <button className="btn btn--primary" onClick={() => window.print()}><Printer size={16} /> Cetak Rekap</button>
      </div>
      <div className="bg-white p-4 rounded-2xl">
        <div className="flex items-center gap-3 mb-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/app-logo.png" alt="" className="w-10 h-10 object-contain" />
          <div>
            <h1 className="m-0 text-lg font-extrabold">Rekap Data Pesanan</h1>
            <p className="m-0 text-xs text-slate-500">Great Warehouse · dicetak {tglJam(new Date())}</p>
          </div>
        </div>
        <table className="data-table" style={{ fontSize: 11 }}>
          <thead>
            <tr><th>#</th><th>Order ID</th><th>Tanggal</th><th>Pelanggan</th><th>Produk</th><th>Ekspedisi</th><th>No. Resi</th><th>Matching</th><th>Cetak</th><th>Batch</th></tr>
          </thead>
          <tbody>
            {rows.map((o, i) => (
              <tr key={o.id}>
                <td>{i + 1}</td>
                <td className="font-mono">{o.orderCode}</td>
                <td>{tglJam(o.tanggal)}</td>
                <td>{o.customerName}</td>
                <td>{o.items.map(itemRingkas).join(', ')}</td>
                <td>{o.courierName ?? '-'}</td>
                <td className="font-mono">{o.awbNumber ?? o.posTracking ?? 'belum ada'}</td>
                <td>{MATCH_LABEL[o.matchStatus]}</td>
                <td>{PRINT_LABEL[o.printStatus]} ({o.printCount})</td>
                <td>{kodeBatch(o)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
