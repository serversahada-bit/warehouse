'use client';

import { Eye, Download, Printer, SkipForward, Undo2, Upload, FilePlus2, Ban, RotateCcw } from 'lucide-react';
import Swal from 'sweetalert2';
import { Chip, Kebab, PosStatusBadge, type KebabItem } from '../ui';
import { useUser } from '../UserContext';
import { api, alertErr, toastOk, downloadFile } from '@/lib/client';
import { CAN } from '@/lib/access';
import { tglJam } from '@/lib/format';
import { MARKETPLACE, batalDiMarketplace, itemRingkas, jenisResiPos, labelSumber, statusWms, type StagedOrder } from '@/lib/types';
import { printResi } from './printFlow';

/** `dataAll`: tanpa status POS (kolom Status WMS dari Scan / Serah Terima / Cancel), dan bisa Cancel pesanan. */
export default function OrderTable({
  rows, selected, onSelect, onDetail, onReupload, onChanged, showBatch = true, dataAll = false,
}: {
  rows: StagedOrder[];
  selected?: Set<number>;
  onSelect?: (ids: number[], checked: boolean) => void;
  onDetail: (id: number) => void;
  onReupload?: (o: StagedOrder) => void;
  onChanged: () => void;
  showBatch?: boolean;
  dataAll?: boolean;
}) {
  const user = useUser();
  const canOperate = CAN.operateBatch(user);
  const canMatch = CAN.matchResi(user);
  const canCancel = dataAll && CAN.cancelOrder(user);
  const allChecked = !!selected && rows.length > 0 && rows.every((r) => selected.has(r.id));

  const act = async (o: StagedOrder, action: 'skip' | 'unskip' | 'create_awb' | 'cancel' | 'uncancel') => {
    let alasan: string | undefined;
    if (action === 'cancel') {
      const r = await Swal.fire({
        title: `Cancel ${o.orderCode}?`,
        html: 'Paketnya <b>jangan dikirim</b>: scan-nya dibatalkan dan Scan Packing akan menolaknya. Status di POS tidak berubah.'
          + (o.source === MARKETPLACE ? '<br>Stok tidak berubah (pesanan marketplace).' : '<br>Stok pesanan Soscom gudang ini dikembalikan.'),
        input: 'text', inputPlaceholder: 'Alasan cancel (wajib)', inputAttributes: { maxlength: '150' }, showCancelButton: true,
        confirmButtonText: 'Ya, cancel', cancelButtonText: 'Tutup', confirmButtonColor: '#b91c1c', reverseButtons: true,
        inputValidator: (v) => (v.trim() ? null : 'Alasan wajib diisi.'),
      });
      if (!r.isConfirmed) return;
      alasan = r.value;
    }
    if (action === 'uncancel') {
      const r = await Swal.fire({
        title: `Batalkan cancel ${o.orderCode}?`, text: 'Pesanan bisa di-scan dan dikirim lagi. Stok yang tadinya dikembalikan akan dipotong lagi.',
        showCancelButton: true, confirmButtonText: 'Ya, batalkan cancel', cancelButtonText: 'Tutup', confirmButtonColor: '#4c1d95', reverseButtons: true,
      });
      if (!r.isConfirmed) return;
    }
    if (action === 'skip') {
      const r = await Swal.fire({
        title: `Lewati ${o.orderCode}?`,
        text: 'Pesanan dilewati dari proses resi saja — TIDAK membatalkan pesanan di POS dan bisa diproses lagi.',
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
        if (o.source !== MARKETPLACE) items.push({ label: 'Buat Resi (Ninja API)', icon: <FilePlus2 size={15} />, onClick: () => act(o, 'create_awb') });
        items.push({ label: 'Lewati', icon: <SkipForward size={15} />, onClick: () => act(o, 'skip') });
      }
      if (o.matchStatus === 'SKIPPED') items.push({ label: 'Proses Lagi', icon: <Undo2 size={15} />, onClick: () => act(o, 'unskip') });
    }
    if (canCancel) {
      if (o.dibatalkanAt) items.push({ label: 'Batalkan Cancel', icon: <RotateCcw size={15} />, onClick: () => act(o, 'uncancel') });
      else if (!o.diambilAt) items.push({ label: 'Cancel Pesanan', icon: <Ban size={15} />, onClick: () => act(o, 'cancel'), danger: true });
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
            <th>Gudang</th>
            <th>Tanggal</th>
            <th>Pelanggan</th>
            <th>Produk</th>
            <th>Ekspedisi</th>
            <th>No. Resi</th>
            <th>{dataAll ? 'Status' : 'Status Pesanan'}</th>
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
                <span className="block text-[10px] text-[var(--text-muted)]">{labelSumber(o)}</span>
              </td>
              <td className="text-xs">{o.warehouseName ?? '-'}</td>
              <td className="text-xs">{tglJam(o.tanggal)}</td>
              <td className="wrap">{o.customerName}</td>
              <td className="wrap text-xs">{o.items.map(itemRingkas).join(', ')}</td>
              <td className="text-xs">{o.courierName ?? '-'}</td>
              <td className="font-mono text-xs">
                {o.awbNumber ? (
                  o.awbNumber
                ) : o.posTracking?.trim() ? (
                  <>
                    {o.posTracking}
                    <KetResi o={o} />
                  </>
                ) : (
                  <span className="text-amber-600 font-sans">{o.posStatus === 'ready_to_ship' ? 'Resi kosong, isi dulu di POS' : 'Resi belum tersedia'}</span>
                )}
              </td>
              <td>
                {dataAll ? <StatusWms o={o} /> : <><PosStatusBadge status={o.posStatus} /><KetMarketplace o={o} /></>}
              </td>
              <td><Chip status={o.matchStatus} /></td>
              <td><Chip status={o.printStatus} /></td>
              <td className="text-xs">{o.firstPrintedBy ? <>{o.firstPrintedBy}<span className="block text-[var(--text-muted)]">{tglJam(o.firstPrintedAt)}</span></> : '-'}</td>
              <td className="num font-bold">{o.printCount}</td>
              {showBatch && <td className="text-xs font-mono">{o.batches.length ? o.batches.map(({ batch: b }) => <span key={b.id} className="block">{b.kode}</span>) : '-'}</td>}
              <td><Kebab items={menu(o)} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const WARNA_WMS: Record<string, string> = { 'Di-cancel': 'badge--rejected', 'Diambil kurir': 'badge--shipping', 'Sudah scan': 'badge--approved', 'Belum scan': 'badge--pending' };

/** Status paket di WMS (Data All). Pesanan yang di-cancel menampilkan alasannya. */
function StatusWms({ o }: { o: StagedOrder }) {
  const s = statusWms(o);
  return (
    <>
      <span className={`badge ${WARNA_WMS[s]}`}>{s.toUpperCase()}</span>
      {o.dibatalkanAt && <span className="block mt-1 text-[10px] text-red-700 wrap" title={o.alasanBatal ?? ''}>{o.dibatalkanBy}: {o.alasanBatal}</span>}
      {!o.dibatalkanAt && o.diambilAt && <span className="block mt-1 text-[10px] text-[var(--text-muted)]">{tglJam(o.diambilAt)}</span>}
      {!o.dibatalkanAt && !o.diambilAt && o.scannedAt && <span className="block mt-1 text-[10px] text-[var(--text-muted)]">{o.scannedBy}, {tglJam(o.scannedAt)}</span>}
    </>
  );
}

/** Status menurut marketplace-nya, dan tanda kalau stoknya tidak dipotong POS. Kosong untuk pesanan Soscom. */
export function KetMarketplace({ o }: { o: Pick<StagedOrder, 'source' | 'marketplace' | 'mpStatus' | 'stokPos'> }) {
  if (o.source !== MARKETPLACE) return null;
  return (
    <>
      {o.mpStatus && <span className={`block text-[10px] ${batalDiMarketplace(o.mpStatus) ? 'font-bold text-red-600' : 'text-[var(--text-muted)]'}`}>{o.marketplace}: {o.mpStatus}</span>}
      {o.stokPos === 'none' && <span className="block text-[10px] text-amber-600" title="Di-upload ke POS sebagai data saja">stok belum dipotong</span>}
    </>
  );
}

/** Keterangan di bawah nomor resi yang baru tercatat di POS (PDF-nya belum di-upload ke WMS). */
export function KetResi({ o }: { o: Pick<StagedOrder, 'source' | 'posTracking' | 'orderCode' | 'labelCount'> }) {
  const jenis = o.source === MARKETPLACE ? 'KURIR' : jenisResiPos(o.posTracking, o.orderCode);
  const [warna, teks] =
    jenis === 'ORDER_ID' ? ['text-violet-700', `Label internal · ${o.labelCount > 0 ? 'sudah dibuat' : 'belum dibuat'}`]
    : jenis === 'KELIRU' ? ['text-red-600', 'mirip Order ID tapi bukan milik pesanan ini, betulkan di POS']
    : o.labelCount > 0 ? ['text-[var(--text-muted)]', 'resi asli dari POS · paketnya memakai label internal']
    : ['text-amber-600', 'dari POS · file resi belum di-upload'];
  return <span className={`block font-sans text-[10px] ${warna}`}>{teks}</span>;
}
