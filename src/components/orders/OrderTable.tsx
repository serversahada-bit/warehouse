'use client';

import { Eye, Download, Printer, SkipForward, Undo2, Upload, FilePlus2, RefreshCw } from 'lucide-react';
import Swal from 'sweetalert2';
import { Chip, Kebab, PosStatusBadge, type KebabItem } from '../ui';
import { useUser } from '../UserContext';
import { api, alertErr, toastOk, downloadFile } from '@/lib/client';
import { CAN } from '@/lib/access';
import { tglJam } from '@/lib/format';
import { SOURCE_LABEL, itemRingkas, type StagedOrder } from '@/lib/types';
import { printResi } from './printFlow';

export default function OrderTable({
  rows, selected, onSelect, onDetail, onReupload, onChanged, showBatch = true,
}: {
  rows: StagedOrder[];
  selected?: Set<number>;
  onSelect?: (ids: number[], checked: boolean) => void;
  onDetail: (id: number) => void;
  onReupload?: (o: StagedOrder) => void;
  onChanged: () => void;
  showBatch?: boolean;
}) {
  const user = useUser();
  const canOperate = CAN.operateBatch(user.role);
  const canMatch = CAN.matchResi(user.role);
  const allChecked = !!selected && rows.length > 0 && rows.every((r) => selected.has(r.id));

  const act = async (o: StagedOrder, action: 'skip' | 'unskip' | 'sync' | 'create_awb') => {
    let alasan: string | undefined;
    if (action === 'skip') {
      const r = await Swal.fire({
        title: `Lewati ${o.orderCode}?`,
        text: 'Pesanan dilewati dari proses resi batch ini saja — TIDAK membatalkan pesanan di POS dan bisa diproses lagi.',
        input: 'text', inputPlaceholder: 'Alasan (opsional)', showCancelButton: true,
        confirmButtonText: 'Lewati', cancelButtonText: 'Batal', confirmButtonColor: '#4c1d95', reverseButtons: true,
      });
      if (!r.isConfirmed) return;
      alasan = r.value;
    }
    try {
      toastOk((await api(`/api/staged/${o.id}`, { method: 'POST', json: { action, alasan } })).message);
      onChanged();
    } catch (err) {
      alertErr(err);
    }
  };

  const menu = (o: StagedOrder): KebabItem[] => {
    const items: KebabItem[] = [{ label: 'Detail & histori', icon: <Eye size={15} />, onClick: () => onDetail(o.id) }];
    if (o.matchStatus === 'MATCHED' && o.activeResiId) {
      items.push({ label: 'Download Resi', icon: <Download size={15} />, onClick: () => downloadFile(`/api/resi/file/${o.activeResiId}`, `resi-${o.orderCode}.pdf`).catch(alertErr) });
      if (canOperate) items.push({ label: o.printCount ? 'Cetak Ulang Resi' : 'Print Resi', icon: <Printer size={15} />, onClick: () => printResi([o.id], onChanged) });
    }
    if (canMatch) {
      if (o.matchStatus !== 'SKIPPED' && onReupload) items.push({ label: o.matchStatus === 'MATCHED' ? 'Upload Ulang Resi' : 'Upload Resi', icon: <Upload size={15} />, onClick: () => onReupload(o) });
      if (o.matchStatus === 'WAITING_AWB') {
        items.push({ label: 'Buat Resi (Ninja API)', icon: <FilePlus2 size={15} />, onClick: () => act(o, 'create_awb') });
        items.push({ label: 'Lewati', icon: <SkipForward size={15} />, onClick: () => act(o, 'skip') });
      }
      if (o.matchStatus === 'SKIPPED') items.push({ label: 'Proses Lagi', icon: <Undo2 size={15} />, onClick: () => act(o, 'unskip') });
      if (o.syncStatus === 'FAILED') items.push({ label: 'Retry Sinkron POS', icon: <RefreshCw size={15} />, onClick: () => act(o, 'sync') });
    }
    return items;
  };

  return (
    <div className="mcard overflow-x-auto">
      <table className="data-table otable">
        <thead>
          <tr>
            {selected && (
              <th style={{ width: 36 }}>
                <input type="checkbox" checked={allChecked} onChange={(e) => onSelect?.(rows.map((r) => r.id), e.target.checked)} aria-label="Pilih semua" />
              </th>
            )}
            <th>Order ID</th>
            <th>Tanggal</th>
            <th>Pelanggan</th>
            <th>Produk</th>
            <th>Ekspedisi</th>
            <th>No. Resi</th>
            <th>Status Pesanan</th>
            <th>Matching</th>
            <th>Cetak</th>
            <th>First Printed</th>
            <th className="num">Jml Cetak</th>
            {showBatch && <th>Batch</th>}
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((o) => (
            <tr key={o.id} className={selected?.has(o.id) ? 'sel' : ''}>
              {selected && (
                <td><input type="checkbox" checked={selected.has(o.id)} onChange={(e) => onSelect?.([o.id], e.target.checked)} aria-label={`Pilih ${o.orderCode}`} /></td>
              )}
              <td>
                <button className="font-mono font-bold underline decoration-dotted cursor-pointer" onClick={() => onDetail(o.id)}>{o.orderCode}</button>
                <span className="block text-[10px] text-[var(--text-muted)]">{SOURCE_LABEL[o.source] ?? o.source}</span>
              </td>
              <td className="text-xs">{tglJam(o.tanggal)}</td>
              <td className="wrap">{o.customerName}</td>
              <td className="wrap text-xs">{o.items.map(itemRingkas).join(', ')}</td>
              <td className="text-xs">{o.courierName ?? '-'}</td>
              <td className="font-mono text-xs">
                {o.awbNumber ? (
                  o.awbNumber
                ) : o.posTracking ? (
                  <>
                    {o.posTracking}
                    <span className="block text-[10px] font-sans text-amber-600">dari POS · file resi belum di-upload</span>
                  </>
                ) : (
                  <span className="text-amber-600 font-sans">Resi belum tersedia</span>
                )}
                {o.syncStatus === 'FAILED' && <span className="block"><Chip status="SYNC_FAILED" /></span>}
              </td>
              <td><PosStatusBadge status={o.posStatus} /></td>
              <td><Chip status={o.matchStatus} /></td>
              <td><Chip status={o.printStatus} /></td>
              <td className="text-xs">{o.firstPrintedBy ? <>{o.firstPrintedBy}<span className="block text-[var(--text-muted)]">{tglJam(o.firstPrintedAt)}</span></> : '-'}</td>
              <td className="num font-bold">{o.printCount}</td>
              {showBatch && <td className="text-xs font-mono">{o.batch.kode}</td>}
              <td><Kebab items={menu(o)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
