'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ActionBar, FilterButton, Field, Loading, Empty, TabLabel } from '@/components/ui';
import OrderTable from '@/components/orders/OrderTable';
import OrderDetailModal from '@/components/orders/OrderDetailModal';
import BulkActions from '@/components/orders/BulkActions';
import Pager from '@/components/orders/Pager';
import { api, alertErr } from '@/lib/client';
import { SUMBER_BATCH_LABEL, type Batch, type StagedOrder, type StagedSummary } from '@/lib/types';

// Data All: hanya pesanan yang sudah diproses (resinya matched lewat Upload Resi, atau labelnya dibuat di Label Generator).
// Tidak menampilkan / menarik status pesanan dari POS: statusnya dari Scan Packing, Serah Terima Kurir, dan Cancel di sini.
// Yang belum diproses (Waiting AWB) ada di Generate Order dan Data All Old.

type ListData = { rows: StagedOrder[]; total: number; page: number; size: number; summary: StagedSummary };
const EMPTY = { q: '', dari: '', sampai: '', batchId: '', jenis: '', wms: '', printStatus: '', matchStatus: '' }; // matchStatus hanya dari tautan Dashboard
const DASAR = { proses: 'SUDAH', denganDiambil: true } as const; // tetap berlaku walaupun filter di-reset

export default function DataAllWrapper() {
  return (
    <Suspense fallback={<Loading />}>
      <DataAllPage />
    </Suspense>
  );
}

function DataAllPage() {
  const sp = useSearchParams();
  const [filter, setFilter] = useState({ ...EMPTY, printStatus: sp.get('printStatus') ?? '', wms: sp.get('wms') ?? '', matchStatus: sp.get('matchStatus') ?? '' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ListData | null>(null);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [detail, setDetail] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const p = new URLSearchParams({ page: String(page), size: '50', ringkasan: 'wms', proses: DASAR.proses, denganDiambil: '1' });
      Object.entries(filter).forEach(([k, v]) => v && p.set(k, v));
      setData((await api<ListData>(`/api/staged?${p}`)).data);
    } catch (err) {
      alertErr(err);
    }
  }, [filter, page]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    api<Batch[]>('/api/batches').then((r) => setBatches(r.data)).catch(() => {});
  }, []);

  const setF = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setPage(1);
    setFilter((s) => ({ ...s, [k]: e.target.value }));
  };
  const apiFilter = { ...filter, ...DASAR, batchId: Number(filter.batchId) || null };
  const w = data?.summary.wms;

  return (
    <div>
      <ActionBar
        left={<TabLabel>Data All</TabLabel>}
        right={
          <FilterButton active={Object.values(filter).filter(Boolean).length} onReset={() => { setFilter(EMPTY); setPage(1); }}>
            <Field label="Cari Order ID / resi / pelanggan"><input className="form-input" value={filter.q} onChange={setF('q')} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Tanggal pesanan dari"><input type="date" className="form-input" value={filter.dari} onChange={setF('dari')} /></Field>
              <Field label="Sampai"><input type="date" className="form-input" value={filter.sampai} onChange={setF('sampai')} /></Field>
            </div>
            <Field label="Batch">
              <select className="form-input" value={filter.batchId} onChange={setF('batchId')}>
                <option value="">Semua batch</option>
                {batches.map((b) => <option key={b.id} value={b.id}>{b.kode} · {SUMBER_BATCH_LABEL[b.sumber]} ({b.total})</option>)}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Sumber">
                <select className="form-input" value={filter.jenis} onChange={setF('jenis')}>
                  <option value="">Semua</option>
                  <option value="SOSCOM">Soscom</option>
                  <option value="MARKETPLACE">Marketplace</option>
                </select>
              </Field>
              <Field label="Status">
                <select className="form-input" value={filter.wms} onChange={setF('wms')}>
                  <option value="">Semua</option>
                  <option value="BELUM_SCAN">Belum scan</option>
                  <option value="SUDAH_SCAN">Sudah scan</option>
                  <option value="DIAMBIL">Diambil kurir</option>
                  <option value="DIBATALKAN">Di-cancel</option>
                </select>
              </Field>
            </div>
            <Field label="Cetak">
              <select className="form-input" value={filter.printStatus} onChange={setF('printStatus')}>
                <option value="">Semua</option>
                <option value="NOT_PRINTED">Not Printed</option>
                <option value="PRINTED">Printed</option>
                <option value="REPRINTED">Reprinted</option>
              </select>
            </Field>
          </FilterButton>
        }
      />

      {data && w && (
        <div className="flex flex-wrap gap-2 mb-4">
          <div className="stat"><b>{data.total}</b><span>Pesanan</span></div>
          <div className="stat"><b className="!text-amber-600">{w.belumScan}</b><span>Belum scan</span></div>
          <div className="stat"><b className="!text-emerald-700">{w.sudahScan}</b><span>Sudah scan</span></div>
          <div className="stat"><b className="!text-blue-700">{w.diambil}</b><span>Diambil kurir</span></div>
          <div className="stat"><b className="!text-red-600">{w.dibatalkan}</b><span>Di-cancel</span></div>
        </div>
      )}

      {data && (
        <BulkActions
          selected={[...selected]}
          filter={apiFilter}
          total={data.total}
          dataAll
          onPrinted={load}
          onClear={() => setSelected(new Set())}
        />
      )}

      {!data ? (
        <Loading />
      ) : data.rows.length === 0 ? (
        <Empty text="Tidak ada pesanan dengan filter ini. Data All hanya berisi pesanan yang resinya sudah matched atau labelnya sudah dibuat." />
      ) : (
        <>
          <OrderTable
            rows={data.rows}
            selected={selected}
            onSelect={(ids, on) => setSelected((cur) => { const n = new Set(cur); ids.forEach((i) => (on ? n.add(i) : n.delete(i))); return n; })}
            onDetail={setDetail}
            onChanged={load}
            dataAll
          />
          <Pager page={data.page} size={data.size} total={data.total} onPage={setPage} />
        </>
      )}
      <OrderDetailModal id={detail} onClose={() => setDetail(null)} onChanged={load} />
    </div>
  );
}
