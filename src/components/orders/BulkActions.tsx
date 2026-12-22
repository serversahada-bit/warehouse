'use client';

import { FileSpreadsheet, Download, Printer, ListOrdered, Boxes } from 'lucide-react';
import { alertErr, downloadPost } from '@/lib/client';
import { CAN, canAccess } from '@/lib/access';
import { useUser } from '../UserContext';
import type { StagedFilter } from '@/lib/staged';
import { printResi } from './printFlow';

/**
 * Aksi massal untuk pesanan terpilih, atau semua sesuai filter kalau tidak ada yang dipilih.
 * Export Excel & Download Resi tidak mengubah status cetak. Print Resi mencatat First Print / Reprint.
 * Data All (`dataAll`): Export Excel tanpa kolom Status POS, ditambah Export Data Stok (total Qty per SKU).
 */
export default function BulkActions({ selected, filter, total, tanpaResi, dataAll, onPrinted, onClear }: {
  selected: number[];
  filter: StagedFilter;
  total: number;
  tanpaResi?: boolean; // batch Label Generator: tidak ada resi untuk di-download / dicetak
  dataAll?: boolean;
  onPrinted: () => void;
  onClear?: () => void;
}) {
  const user = useUser();
  const bolehOperasi = CAN.operateBatch(user);
  const bolehRekap = canAccess(user, '/cetakrekap');
  const pakaiPilihan = selected.length > 0;
  const body = pakaiPilihan ? { ids: selected } : { filter };
  const label = pakaiPilihan ? `${selected.length} dipilih` : `semua ${total} sesuai filter`;

  const printAll = async () => {
    if (pakaiPilihan) return printResi(selected, onPrinted);
    // cetak semua sesuai filter: ambil id-nya dulu (maks 1000)
    try {
      const p = new URLSearchParams({ size: '200' });
      Object.entries(filter).forEach(([k, v]) => v && p.set(k, String(v)));
      const ids: number[] = [];
      for (let page = 1; ids.length < Math.min(total, 1000); page++) {
        p.set('page', String(page));
        const r = await fetch(`/api/staged?${p}`, { cache: 'no-store' }).then((x) => x.json());
        if (!r.ok || !r.data.rows.length) break;
        ids.push(...r.data.rows.map((o: { id: number }) => o.id));
      }
      await printResi(ids.slice(0, 1000), onPrinted);
    } catch (err) {
      alertErr(err);
    }
  };

  const cetakRekap = () => {
    const p = new URLSearchParams();
    if (pakaiPilihan) p.set('ids', selected.join(','));
    else Object.entries(filter).forEach(([k, v]) => v && p.set(k, String(v)));
    window.open(`/cetakrekap?${p}`, '_blank');
  };

  if (!bolehOperasi && !bolehRekap) return null;
  const kosong = !total && !pakaiPilihan;

  return (
    <div className="flex flex-wrap items-center gap-2 mb-3 p-3 rounded-2xl border border-[var(--border)] bg-white/80">
      <span className="text-xs font-bold text-[var(--text-soft)] mr-1">Aksi untuk {label}:</span>
      {bolehOperasi && <button className="btn btn--secondary btn--sm" disabled={kosong}
        onClick={() => downloadPost('/api/staged/export', dataAll ? { ...body, tanpaStatusPos: true } : body, 'data-pesanan.xlsx').catch(alertErr)}>
        <FileSpreadsheet size={14} /> Export Excel
      </button>}
      {bolehOperasi && dataAll && <button className="btn btn--secondary btn--sm" disabled={kosong} title="Total Qty per SKU, tanpa pesanan yang di-cancel"
        onClick={() => downloadPost('/api/staged/export-stok', body, 'data-stok.xlsx').catch(alertErr)}>
        <Boxes size={14} /> Export Data Stok
      </button>}
      {bolehOperasi && !tanpaResi && <button className="btn btn--secondary btn--sm" disabled={kosong}
        onClick={() => downloadPost('/api/resi/download', body, 'resi.zip').catch(alertErr)}>
        <Download size={14} /> Download Resi
      </button>}
      {bolehOperasi && !tanpaResi && <button className="btn btn--blue btn--sm" disabled={kosong} onClick={printAll}>
        <Printer size={14} /> Print Resi
      </button>}
      {bolehRekap && <button className="btn btn--secondary btn--sm" disabled={kosong} onClick={cetakRekap}>
        <ListOrdered size={14} /> Cetak Rekap Data
      </button>}
      {pakaiPilihan && onClear && <button className="btn btn--cancel btn--sm" onClick={onClear}>Batal pilih</button>}
    </div>
  );
}
