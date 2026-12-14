'use client';

import { Fragment, useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, FileSpreadsheet, Download, Printer } from 'lucide-react';
import { Loading, Empty, TabLabel } from '@/components/ui';
import OrderTable from '@/components/orders/OrderTable';
import OrderDetailModal from '@/components/orders/OrderDetailModal';
import BulkActions from '@/components/orders/BulkActions';
import { printResi } from '@/components/orders/printFlow';
import { api, alertErr, downloadPost } from '@/lib/client';
import { tglJam } from '@/lib/format';
import type { Batch, StagedOrder } from '@/lib/types';

export default function BatchHistoryPage() {
  const [batches, setBatches] = useState<Batch[] | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [orders, setOrders] = useState<StagedOrder[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [detail, setDetail] = useState<number | null>(null);

  const loadBatches = useCallback(() => {
    api<Batch[]>('/api/batches').then((r) => setBatches(r.data)).catch(alertErr);
  }, []);

  const loadOrders = useCallback(async (batchId: number) => {
    try {
      const r = await api<{ rows: StagedOrder[] }>(`/api/staged?batchId=${batchId}&size=200`);
      setOrders(r.data.rows);
    } catch (err) {
      alertErr(err);
    }
  }, []);

  useEffect(() => {
    loadBatches();
  }, [loadBatches]);

  const toggle = (b: Batch) => {
    setSelected(new Set());
    if (openId === b.id) {
      setOpenId(null);
      setOrders(null);
    } else {
      setOpenId(b.id);
      setOrders(null);
      void loadOrders(b.id);
    }
  };

  const refresh = () => {
    loadBatches();
    if (openId) void loadOrders(openId);
  };

  const printBatch = async (b: Batch) => {
    try {
      const r = await api<{ rows: StagedOrder[] }>(`/api/staged?batchId=${b.id}&size=200&matchStatus=MATCHED`);
      await printResi(r.data.rows.map((o) => o.id), refresh);
    } catch (err) {
      alertErr(err);
    }
  };

  return (
    <div>
      <TabLabel>Batch History</TabLabel>
      <p className="m-0 mt-3 mb-4 text-sm text-[var(--text-soft)]">Setiap Generate Order yang menemukan pesanan baru membuat satu batch. Angka dihitung dari data yang sama dengan Data All.</p>
      {!batches ? (
        <Loading />
      ) : batches.length === 0 ? (
        <Empty text="Belum ada batch. Jalankan Generate Order dulu." />
      ) : (
        <div className="mcard overflow-x-auto">
          <table className="data-table otable">
            <thead>
              <tr>
                <th></th><th>Batch ID</th><th>Created At</th><th>Created By</th>
                <th className="num">Pesanan</th><th className="num">Matched</th><th className="num">Unmatched</th>
                <th className="num">Skipped</th><th className="num">Printed</th><th className="num">Unprinted</th><th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {batches.map((b) => (
                <Fragment key={b.id}>
                  <tr className={openId === b.id ? 'sel' : ''}>
                    <td>
                      <button className="kebab" onClick={() => toggle(b)} aria-label="Detail batch">
                        {openId === b.id ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      </button>
                    </td>
                    <td className="font-mono font-bold">{b.kode}<span className="block text-[10px] text-[var(--text-muted)] font-sans">{b.sumber === 'AUTO' ? 'otomatis' : 'manual'}</span></td>
                    <td className="text-xs">{tglJam(b.createdAt)}</td>
                    <td>{b.createdBy}</td>
                    <td className="num font-bold">{b.total}</td>
                    <td className="num text-emerald-700 font-bold">{b.matched}</td>
                    <td className="num text-amber-600 font-bold">{b.unmatched}</td>
                    <td className="num text-slate-500">{b.skipped}</td>
                    <td className="num text-blue-700 font-bold">{b.printed}</td>
                    <td className="num">{b.unprinted}</td>
                    <td>
                      <div className="flex gap-1">
                        <button className="btn btn--secondary btn--sm" onClick={() => toggle(b)}>Detail</button>
                        <button className="kebab" title="Export Excel" onClick={() => downloadPost('/api/staged/export', { filter: { batchId: b.id } }, `batch-${b.kode}.xlsx`).catch(alertErr)}><FileSpreadsheet size={16} /></button>
                        <button className="kebab" title="Download Resi (ZIP)" onClick={() => downloadPost('/api/resi/download', { batchId: b.id }, `resi-${b.kode}.zip`).catch(alertErr)}><Download size={16} /></button>
                        <button className="kebab" title="Print Resi batch" onClick={() => printBatch(b)}><Printer size={16} /></button>
                      </div>
                    </td>
                  </tr>
                  {openId === b.id && (
                    <tr>
                      <td colSpan={11} className="!bg-[#fbf9fe]" style={{ whiteSpace: 'normal' }}>
                        {!orders ? <Loading /> : (
                          <div className="py-2">
                            <BulkActions
                              selected={[...selected]}
                              filter={{ batchId: b.id }}
                              total={orders.length}
                              onPrinted={refresh}
                              onClear={() => setSelected(new Set())}
                            />
                            <OrderTable
                              rows={orders}
                              showBatch={false}
                              selected={selected}
                              onSelect={(ids, on) => setSelected((s) => { const n = new Set(s); ids.forEach((i) => (on ? n.add(i) : n.delete(i))); return n; })}
                              onDetail={setDetail}
                              onChanged={refresh}
                            />
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <OrderDetailModal id={detail} onClose={() => setDetail(null)} onChanged={refresh} />
    </div>
  );
}
