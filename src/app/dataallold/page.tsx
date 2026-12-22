'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ActionBar, FilterButton, Field, Loading, Empty, TabLabel, POS_STATUS_BADGE } from '@/components/ui';
import OrderTable from '@/components/orders/OrderTable';
import OrderDetailModal from '@/components/orders/OrderDetailModal';
import BulkActions from '@/components/orders/BulkActions';
import Pager from '@/components/orders/Pager';
import { api, alertErr } from '@/lib/client';
import { SUMBER_BATCH_LABEL, type Batch, type StagedOrder, type StagedSummary } from '@/lib/types';

type ListData = { rows: StagedOrder[]; total: number; page: number; size: number; summary: StagedSummary };
const EMPTY = { q: '', dari: '', sampai: '', batchId: '', posStatus: '', matchStatus: '', printStatus: '' };
const POS_STATUS = ['processing', 'ready_to_ship', 'shipped', 'completed', 'cancelled', 'rts', 'problem'];

export default function DataAllOldWrapper() {
  return (
    <Suspense fallback={<Loading />}>
      <DataAllOldPage />
    </Suspense>
  );
}

function DataAllOldPage() {
  const sp = useSearchParams();
  const [filter, setFilter] = useState({ ...EMPTY, matchStatus: sp.get('matchStatus') ?? '', printStatus: sp.get('printStatus') ?? '' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ListData | null>(null);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [detail, setDetail] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const p = new URLSearchParams({ page: String(page), size: '50' });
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
  const apiFilter = { ...filter, batchId: Number(filter.batchId) || null };
  const s = data?.summary;

  return (
    <div>
      <ActionBar
        left={<TabLabel>Data All Old</TabLabel>}
        right={
          <FilterButton active={Object.values(filter).filter(Boolean).length} onReset={() => { setFilter(EMPTY); setPage(1); }}>
            <Field label="Cari Order ID / resi / pelanggan"><input className="form-input" value={filter.q} onChange={setF('q')} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Tanggal dari"><input type="date" className="form-input" value={filter.dari} onChange={setF('dari')} /></Field>
              <Field label="Sampai"><input type="date" className="form-input" value={filter.sampai} onChange={setF('sampai')} /></Field>
            </div>
            <Field label="Batch">
              <select className="form-input" value={filter.batchId} onChange={setF('batchId')}>
                <option value="">Semua batch</option>
                {batches.map((b) => <option key={b.id} value={b.id}>{b.kode} · {SUMBER_BATCH_LABEL[b.sumber]} ({b.total})</option>)}
              </select>
            </Field>
            <Field label="Status pesanan (POS)">
              <select className="form-input" value={filter.posStatus} onChange={setF('posStatus')}>
                <option value="">Semua</option>
                {POS_STATUS.map((x) => <option key={x} value={x}>{POS_STATUS_BADGE[x]?.label ?? x}</option>)}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Matching">
                <select className="form-input" value={filter.matchStatus} onChange={setF('matchStatus')}>
                  <option value="">Semua</option>
                  <option value="WAITING_AWB">Waiting AWB</option>
                  <option value="MATCHED">Matched</option>
                  <option value="SKIPPED">Skipped</option>
                </select>
              </Field>
              <Field label="Cetak">
                <select className="form-input" value={filter.printStatus} onChange={setF('printStatus')}>
                  <option value="">Semua</option>
                  <option value="NOT_PRINTED">Not Printed</option>
                  <option value="PRINTED">Printed</option>
                  <option value="REPRINTED">Reprinted</option>
                </select>
              </Field>
            </div>
          </FilterButton>
        }
      />

      {s && (
        <div className="flex flex-wrap gap-2 mb-4">
          <div className="stat"><b>{data!.total}</b><span>Pesanan</span></div>
          <div className="stat"><b className="!text-emerald-700">{s.matched}</b><span>Matched</span></div>
          <div className="stat"><b className="!text-amber-600">{s.waiting}</b><span>Waiting AWB</span></div>
          <div className="stat"><b>{s.notPrinted}</b><span>Not Printed</span></div>
          <div className="stat"><b className="!text-blue-700">{s.printed}</b><span>Printed</span></div>
          <div className="stat"><b className="!text-violet-700">{s.reprinted}</b><span>Reprinted</span></div>
        </div>
      )}

      {data && (
        <BulkActions
          selected={[...selected]}
          filter={apiFilter}
          total={data.total}
          onPrinted={load}
          onClear={() => setSelected(new Set())}
        />
      )}

      {!data ? (
        <Loading />
      ) : data.rows.length === 0 ? (
        <Empty text="Tidak ada pesanan dengan filter ini." />
      ) : (
        <>
          <OrderTable
            rows={data.rows}
            selected={selected}
            onSelect={(ids, on) => setSelected((cur) => { const n = new Set(cur); ids.forEach((i) => (on ? n.add(i) : n.delete(i))); return n; })}
            onDetail={setDetail}
            onChanged={load}
          />
          <Pager page={data.page} size={data.size} total={data.total} onPage={setPage} />
        </>
      )}
      <OrderDetailModal id={detail} onClose={() => setDetail(null)} onChanged={load} />
    </div>
  );
}
