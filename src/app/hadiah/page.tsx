'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Download, Plus, Minus, ArrowDownToLine, ArrowUpFromLine, Gift as GiftIcon, Building2 } from 'lucide-react';
import { ActionBar, FilterButton, Loading, Empty, Kebab, type KebabItem, Field } from '@/components/ui';
import StockRequestModal, { type StockReqTarget } from '@/components/StockRequestModal';
import { useUser } from '@/components/UserContext';
import { api, alertErr, downloadFile } from '@/lib/client';
import { CAN } from '@/lib/access';
import { angka } from '@/lib/format';
import type { Gift } from '@/lib/types';

const asItem = (g: Gift) => ({ itemType: 'gift' as const, id: g.id, name: g.gift_name, sku: g.sku, stock: g.stock });

/**
 * Stok Hadiah gudang ini (POS: gifts + warehouse_gift_stock).
 * Master hadiah (nama, SKU, status aktif) dikelola di POS; di sini hanya stok:
 * Inbound/Outbound Request (Admin OPS -> approval Leader WH) dan History Stock.
 */
export default function HadiahPage() {
  const user = useUser();
  const router = useRouter();
  const [gifts, setGifts] = useState<Gift[] | null>(null);
  const [gudang, setGudang] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('active');
  const [reqModal, setReqModal] = useState<StockReqTarget>(null);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ status });
      if (q) params.set('q', q);
      setGifts((await api<Gift[]>(`/api/gifts?${params}`)).data);
    } catch (err) {
      alertErr(err);
    }
  }, [q, status]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    api<{ warehouse: { name: string } }>('/api/config').then((r) => setGudang(r.data.warehouse.name)).catch(() => {});
  }, []);

  const isOps = CAN.requestStock(user.role);

  const menuFor = (g: Gift): KebabItem[] => {
    const items: KebabItem[] = [
      { label: 'Download History Stock', icon: <Download size={15} />, onClick: () => downloadFile(`/api/gifts/${g.id}/history`, `history-hadiah-${g.id}.xlsx`).catch(alertErr) },
    ];
    if (isOps && g.status === 'active') {
      if (!g.linked_product) items.push({ label: 'Inbound Stock', icon: <Plus size={15} />, onClick: () => setReqModal({ tipe: 'INBOUND', item: asItem(g) }) });
      items.push(
        { label: 'Outbound Stock', icon: <Minus size={15} />, onClick: () => setReqModal({ tipe: 'OUTBOUND', item: asItem(g) }) },
      );
    } else if (!isOps) {
      items.push(
        { label: 'Lihat Inbound Req', icon: <ArrowDownToLine size={15} />, onClick: () => router.push(`/inboundproduct?itemType=gift&productId=${g.id}`) },
        { label: 'Lihat Outbound Req', icon: <ArrowUpFromLine size={15} />, onClick: () => router.push(`/outboundproduct?itemType=gift&productId=${g.id}`) },
      );
    }
    return items;
  };

  const totalGood = gifts?.reduce((s, g) => s + g.stock, 0) ?? 0;
  const totalBad = gifts?.reduce((s, g) => s + g.bad_stock, 0) ?? 0;

  return (
    <div>
      <ActionBar
        left={
          <div>
            <h1 className="m-0 text-xl font-extrabold text-[#1f1235] flex items-center gap-2"><GiftIcon size={20} /> Hadiah</h1>
            <p className="m-0 mt-0.5 text-sm text-[#3b0764] flex items-center gap-1"><Building2 size={14} /> {gudang || 'Gudang'} · master hadiah dikelola di POS</p>
          </div>
        }
        right={
          <FilterButton active={(q ? 1 : 0) + (status !== 'active' ? 1 : 0)} onReset={() => { setQ(''); setStatus('active'); }}>
            <Field label="Cari hadiah">
              <input className="form-input" placeholder="Nama / SKU" value={q} onChange={(e) => setQ(e.target.value)} />
            </Field>
            <Field label="Status">
              <select className="form-input" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="active">Aktif</option>
                <option value="inactive">Tidak aktif</option>
                <option value="all">Semua</option>
              </select>
            </Field>
          </FilterButton>
        }
      />

      {!gifts ? (
        <Loading />
      ) : gifts.length === 0 ? (
        <Empty text="Tidak ada hadiah." />
      ) : (
        <div className="mcard overflow-x-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th>Nama Hadiah</th>
                <th>SKU</th>
                <th className="!text-right">Berat</th>
                <th className="!text-right" title="Stok POS, masih bisa dipakai">Tersedia</th>
                <th className="!text-right" title="Sudah dipesan, paketnya belum di-scan">Diproses</th>
                <th className="!text-right" title="Yang seharusnya ada di rak">Total (fisik)</th>
                <th className="!text-right">Bad Stock</th>
                <th style={{ width: 48 }} />
              </tr>
            </thead>
            <tbody>
              {gifts.map((g, i) => (
                <tr key={g.id} className={i % 2 === 0 ? 'bg-[#faf7fd]' : ''}>
                  <td className="wrap font-semibold">
                    {g.gift_name}
                    {g.status === 'inactive' && <span className="badge badge--cancel ml-2">TIDAK AKTIF</span>}
                    {g.linked_product && <span className="block text-xs font-normal text-purple-700">Stok dari produk {g.linked_product}, ditambah lewat Alokasi Hadiah di POS</span>}
                  </td>
                  <td className="wrap text-xs text-[var(--text-soft)] break-all">{g.sku ?? '-'}</td>
                  <td className="!text-right">{angka(g.weight_gram)} g</td>
                  <td className={`!text-right font-bold ${g.stock <= 0 ? 'text-red-600' : ''}`}>{angka(g.stock)}</td>
                  <td className="!text-right">{g.diproses ? angka(g.diproses) : '-'}{g.batal > 0 && <span className="block text-xs text-amber-700">+ {angka(g.batal)} batal</span>}</td>
                  <td className="!text-right font-bold">{angka(g.total)}</td>
                  <td className="!text-right">{g.bad_stock ? angka(g.bad_stock) : '-'}</td>
                  <td><Kebab items={menuFor(g)} /></td>
                </tr>
              ))}
              <tr>
                <td colSpan={3} className="font-extrabold">TOTAL ({gifts.length} hadiah)</td>
                <td className="!text-right font-extrabold">{angka(totalGood)}</td>
                <td className="!text-right font-extrabold">{angka(gifts.reduce((n, g) => n + g.diproses, 0))}</td>
                <td className="!text-right font-extrabold">{angka(gifts.reduce((n, g) => n + g.total, 0))}</td>
                <td className="!text-right font-extrabold">{angka(totalBad)}</td>
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <StockRequestModal state={reqModal} gudang={gudang} onClose={() => setReqModal(null)} onDone={load} />
    </div>
  );
}
