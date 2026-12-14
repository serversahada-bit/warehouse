'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { RefreshCw, FileUp, ChevronDown, ChevronRight } from 'lucide-react';
import { ActionBar, FilterButton, Field, Loading, Empty, Chip, POS_STATUS_BADGE } from '@/components/ui';
import OrderTable from '@/components/orders/OrderTable';
import OrderDetailModal from '@/components/orders/OrderDetailModal';
import UploadResiModal from '@/components/orders/UploadResiModal';
import Pager from '@/components/orders/Pager';
import { api, alertErr, toastOk } from '@/lib/client';
import { tglJam } from '@/lib/format';
import type { ResiUploadRow, StagedOrder, StagedSummary } from '@/lib/types';

type ListData = { rows: StagedOrder[]; total: number; page: number; size: number; summary: StagedSummary };
// Default halaman ini: hanya pesanan yang di POS sudah Ready To Ship (resi terpasang, siap diproses gudang).
const DEFAULT_POS_STATUS = 'ready_to_ship';
const EMPTY = { q: '', posStatus: DEFAULT_POS_STATUS, matchStatus: '', syncStatus: '', printStatus: '' };
const POS_STATUS_OPTIONS = ['ready_to_ship', 'processing', 'pending', 'shipped', 'completed', 'cancelled', 'rts', 'problem'];

export default function GenerateOrderWrapper() {
  return (
    <Suspense fallback={<Loading />}>
      <GenerateOrderPage />
    </Suspense>
  );
}

function GenerateOrderPage() {
  const sp = useSearchParams();
  const [filter, setFilter] = useState({ ...EMPTY, posStatus: sp.get('posStatus') ?? DEFAULT_POS_STATUS, matchStatus: sp.get('matchStatus') ?? '', syncStatus: sp.get('syncStatus') ?? '' });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ListData | null>(null);
  const [uploads, setUploads] = useState<ResiUploadRow[]>([]);
  const [gudang, setGudang] = useState('');
  const [generating, setGenerating] = useState(false);
  const [detail, setDetail] = useState<number | null>(null);
  const [upload, setUpload] = useState<{ open: boolean; target?: { id: number; orderCode: string } }>({ open: false });
  const [showUploads, setShowUploads] = useState(false);

  const load = useCallback(async () => {
    try {
      const p = new URLSearchParams({ page: String(page), size: '50' });
      Object.entries(filter).forEach(([k, v]) => v && p.set(k, v));
      setData((await api<ListData>(`/api/staged?${p}`)).data);
    } catch (err) {
      alertErr(err);
    }
  }, [filter, page]);

  const loadUploads = useCallback(() => {
    api<ResiUploadRow[]>('/api/resi/upload').then((r) => setUploads(r.data)).catch(() => {});
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    loadUploads();
    api<{ warehouse: { name: string } }>('/api/config').then((r) => setGudang(r.data.warehouse.name)).catch(() => {});
  }, [loadUploads]);

  const generate = async () => {
    setGenerating(true);
    try {
      toastOk((await api('/api/generate', { method: 'POST' })).message);
      await load();
    } catch (err) {
      alertErr(err);
    } finally {
      setGenerating(false);
    }
  };

  const setF = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setPage(1);
    setFilter((s) => ({ ...s, [k]: e.target.value }));
  };
  const refreshAll = () => {
    void load();
    loadUploads();
  };
  const s = data?.summary;

  return (
    <div>
      <ActionBar
        left={
          <>
            <button className="btn btn--soft" onClick={generate} disabled={generating}>
              <RefreshCw size={16} className={generating ? 'animate-spin' : ''} /> Generate Order
            </button>
            <button className="btn btn--primary" onClick={() => setUpload({ open: true })}>
              <FileUp size={16} /> Upload Resi
            </button>
          </>
        }
        right={
          <FilterButton
            active={Object.entries(filter).filter(([k, v]) => v && !(k === 'posStatus' && v === DEFAULT_POS_STATUS)).length}
            onReset={() => { setFilter(EMPTY); setPage(1); }}
          >
            <Field label="Cari Order ID / resi / pelanggan"><input className="form-input" value={filter.q} onChange={setF('q')} /></Field>
            <Field label="Status pesanan (POS)">
              <select className="form-input" value={filter.posStatus} onChange={setF('posStatus')}>
                {POS_STATUS_OPTIONS.map((x) => <option key={x} value={x}>{POS_STATUS_BADGE[x]?.label ?? x}</option>)}
                <option value="">Semua status</option>
              </select>
            </Field>
            <Field label="Status matching">
              <select className="form-input" value={filter.matchStatus} onChange={setF('matchStatus')}>
                <option value="">Semua</option>
                <option value="WAITING_AWB">Waiting AWB (belum ada resi)</option>
                <option value="MATCHED">Matched</option>
                <option value="SKIPPED">Skipped</option>
              </select>
            </Field>
            <Field label="Sinkron POS">
              <select className="form-input" value={filter.syncStatus} onChange={setF('syncStatus')}>
                <option value="">Semua</option>
                <option value="FAILED">Gagal sinkron</option>
                <option value="SYNCED">Sudah sinkron</option>
              </select>
            </Field>
          </FilterButton>
        }
      />

      <div className="mb-4">
        <h1 className="m-0 text-xl font-extrabold text-[#1f1235]">Data Rekap</h1>
        <p className="m-0 mt-1 text-sm text-[var(--text-soft)]">
          Menampilkan pesanan gudang {gudang || '…'} dengan status POS{' '}
          <b>{filter.posStatus ? POS_STATUS_BADGE[filter.posStatus]?.label ?? filter.posStatus : 'semua status'}</b>.
          Pesanan Processing & Ready To Ship ditarik otomatis (langsung saat status di POS berubah) & lewat Generate Order; setelah resinya matched, status di POS jadi Ready To Ship.
          {filter.posStatus === DEFAULT_POS_STATUS && ' Pesanan yang masih menunggu resi ada di filter Status POS: Processing.'}
        </p>
      </div>

      {s && (
        <div className="flex flex-wrap gap-2 mb-4">
          <div className="stat"><b>{data!.total}</b><span>Pesanan (filter)</span></div>
          <div className="stat"><b className="!text-amber-600">{s.waiting}</b><span>Waiting AWB</span></div>
          <div className="stat"><b className="!text-emerald-700">{s.matched}</b><span>Matched</span></div>
          <div className="stat"><b className="!text-slate-500">{s.skipped}</b><span>Skipped</span></div>
          <div className="stat"><b className="!text-red-600">{s.syncFailed}</b><span>Gagal sinkron POS</span></div>
        </div>
      )}

      {!data ? (
        <Loading />
      ) : data.rows.length === 0 ? (
        <Empty
          text={
            filter.posStatus === DEFAULT_POS_STATUS
              ? 'Belum ada pesanan Ready To Ship. Pesanan Processing yang menunggu resi bisa dilihat lewat filter Status POS: Processing.'
              : 'Tidak ada pesanan untuk filter ini. Klik Generate Order untuk menarik pesanan Processing / Ready To Ship dari POS.'
          }
        />
      ) : (
        <>
          <OrderTable
            rows={data.rows}
            onDetail={setDetail}
            onReupload={(o) => setUpload({ open: true, target: { id: o.id, orderCode: o.orderCode } })}
            onChanged={refreshAll}
          />
          <Pager page={data.page} size={data.size} total={data.total} onPage={setPage} />
        </>
      )}

      <section className="mt-8">
        <button className="flex items-center gap-1 text-sm font-extrabold text-[#3b0764] cursor-pointer" onClick={() => setShowUploads((v) => !v)}>
          {showUploads ? <ChevronDown size={16} /> : <ChevronRight size={16} />} Riwayat upload resi ({uploads.length})
        </button>
        {showUploads && (
          <div className="grid gap-3 mt-3">
            {uploads.length === 0 && <Empty text="Belum ada upload resi." />}
            {uploads.map((u) => (
              <div key={u.id} className="mcard p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <b className="break-all">{u.namaFile}</b>
                    <span className="block text-xs text-[var(--text-muted)]">{tglJam(u.createdAt)} · {u.uploadedBy.username} · {u.totalPages} halaman</span>
                  </div>
                  <div className="flex flex-wrap gap-2 items-center">
                    {u.status === 'FAILED' ? <Chip status="UPLOAD_FAILED" /> : (
                      <>
                        <span className="badge badge--approved">{u.matched} matched</span>
                        <span className="badge badge--rejected">{u.unmatched} unmatched</span>
                        {u.failed > 0 && <span className="badge badge--rejected">{u.failed} gagal baca</span>}
                      </>
                    )}
                    {(u.status === 'FAILED' || u.failed > 0) && (
                      <button className="btn btn--secondary btn--sm" onClick={() => setUpload({ open: true })}><FileUp size={13} /> Upload Ulang Resi</button>
                    )}
                  </div>
                </div>
                {u.errorMessage && <p className="m-0 mt-2 text-xs text-red-600">{u.errorMessage}</p>}
                {u.items.some((i) => i.status !== 'MATCHED') && (
                  <ul className="m-0 mt-2 pl-4 text-xs text-[var(--text-soft)] grid gap-0.5">
                    {u.items.filter((i) => i.status !== 'MATCHED').map((i) => (
                      <li key={i.pageNo}>Hal. {i.pageNo} {i.awbNumber ? `(${i.awbNumber})` : ''}: <b>{i.status === 'UPLOAD_FAILED' ? 'Upload Failed' : 'Unmatched'}</b> — {i.reason}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <OrderDetailModal id={detail} onClose={() => setDetail(null)} onChanged={refreshAll} />
      <UploadResiModal
        open={upload.open}
        target={upload.target}
        waitingCount={s?.waiting}
        onClose={() => setUpload({ open: false })}
        onDone={refreshAll}
      />
    </div>
  );
}
