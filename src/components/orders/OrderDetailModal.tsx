'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { Modal, Chip, Loading, PosStatusBadge } from '../ui';
import { api, alertErr, downloadFile } from '@/lib/client';
import { rupiah, tglJam } from '@/lib/format';
import { labelSumber, type StagedDetail } from '@/lib/types';
import { KetMarketplace, KetResi } from './OrderTable';

const AKSI_SCAN = {
  SCAN: ['SCAN', 'badge--approved'], PERBARUI: ['SCAN DIPERBARUI', 'badge--approved'], BATAL: ['SCAN DIBATALKAN', 'badge--cancel'], AMBIL: ['DIAMBIL KURIR', 'badge--delivered'], BTL_AMBIL: ['BATAL DIAMBIL', 'badge--cancel'],
} as const;

/** Detail pesanan: item, resi aktif & histori file, histori matching, histori cetak, histori scan packing. */
export default function OrderDetailModal({ id, onClose }: { id: number | null; onClose: () => void; onChanged?: () => void }) {
  const [d, setD] = useState<StagedDetail | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      setD((await api<StagedDetail>(`/api/staged/${id}`)).data);
    } catch (err) {
      alertErr(err);
    }
  }, [id]);

  useEffect(() => {
    setD(null);
    void load();
  }, [load]);

  return (
    <Modal open={!!id} title={d ? `Detail ${d.orderCode}` : 'Detail pesanan'} onClose={onClose} size="lg">
      {!d ? (
        <Loading />
      ) : (
        <div className="grid gap-4 text-sm">
          <div className="flex flex-wrap gap-2">
            <Chip status={d.matchStatus} />
            <Chip status={d.printStatus} />
            {d.batches.map(({ batch: b }) => <span key={b.id} className="badge badge--purple">Batch {b.kode}</span>)}
            <span className="badge badge--purple">{labelSumber(d)}</span>
            <PosStatusBadge status={d.posStatus} prefix="POS: " />
            <span><KetMarketplace o={d} /></span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="kv"><dt>Pelanggan</dt><dd>{d.customerName}{d.phone ? ` - ${d.phone}` : ''}</dd></div>
            <div className="kv"><dt>Tanggal (processing)</dt><dd>{tglJam(d.tanggal)}</dd></div>
            <div className="kv"><dt>Ekspedisi</dt><dd>{[d.courierName, d.courierService].filter(Boolean).join(' ') || '-'}</dd></div>
            <div className="kv"><dt>No. Resi aktif</dt><dd className="font-mono">{d.awbNumber ?? (d.posTracking ? <>{d.posTracking} <KetResi o={d} /></> : '— belum ada resi —')}</dd></div>
            <div className="kv"><dt>Total bayar</dt><dd>{rupiah(d.totalPayment)} · {d.paymentMethod ?? '-'}</dd></div>
            <div className="kv"><dt>Cetak</dt><dd>{d.printCount}x{d.firstPrintedBy ? ` · pertama ${d.firstPrintedBy} ${tglJam(d.firstPrintedAt)}` : ''}</dd></div>
            {d.address && <div className="kv col-span-2"><dt>Alamat</dt><dd className="!font-normal">{d.address}</dd></div>}
          </div>

          {d.matchNote && <p className="m-0 text-xs text-[var(--text-soft)]">{d.matchNote}</p>}
          {d.dibatalkanAt && (
            <p className="m-0 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-sm font-bold text-red-800" role="alert">
              DI-CANCEL di Data All oleh {d.dibatalkanBy}, {tglJam(d.dibatalkanAt)}: {d.alasanBatal}. Jangan dikirim.
              <span className="block text-xs font-normal">{d.batalKode ? `Stoknya sudah dikembalikan (${d.batalKode}).` : 'Stok tidak berubah.'} Status di POS tidak diubah WMS.</span>
            </p>
          )}

          <table className="data-table border border-[var(--border)]">
            <thead><tr><th className="!text-center" style={{ width: 70 }}>Qty</th><th>Produk</th></tr></thead>
            <tbody>
              {d.items.map((i) => (
                <tr key={i.id}>
                  <td className="!text-center font-bold">{i.qty}</td>
                  <td>
                    {i.isGift && <span className="badge badge--gift mr-1.5">HADIAH</span>}
                    {i.productName} <span className="text-[var(--text-muted)] break-all">[{i.sku ?? '-'}]</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <section>
            <p className="eyebrow mb-2">File resi (aktif & histori)</p>
            {d.resiFiles.length === 0 ? <p className="m-0 text-[var(--text-muted)]">Belum ada resi.</p> : (
              <table className="data-table border border-[var(--border)]">
                <tbody>
                  {d.resiFiles.map((f) => (
                    <tr key={f.id}>
                      <td className="font-mono">{f.awbNumber}</td>
                      <td>{f.isActive ? <span className="badge badge--approved">AKTIF</span> : <span className="badge badge--cancel">diganti {tglJam(f.replacedAt)}</span>}</td>
                      <td className="text-xs">{f.createdBy.username} · {tglJam(f.createdAt)}</td>
                      <td>
                        <button className="kebab" title="Download resi" onClick={() => downloadFile(`/api/resi/file/${f.id}`, `resi-${f.awbNumber}.pdf`).catch(alertErr)}>
                          <Download size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section>
            <p className="eyebrow mb-2">Histori pencetakan</p>
            {d.printEvents.length === 0 ? <p className="m-0 text-[var(--text-muted)]">Belum pernah dicetak (Not Printed).</p> : (
              <table className="data-table border border-[var(--border)]">
                <thead><tr><th>Order ID</th><th>Username</th><th>Timestamp</th><th>Aktivitas</th><th>Resi</th></tr></thead>
                <tbody>
                  {d.printEvents.map((e) => (
                    <tr key={e.id}>
                      <td>{d.orderCode}</td><td>{e.username}</td><td>{tglJam(e.createdAt)}</td>
                      <td className="font-bold">{e.type === 'FIRST_PRINT' ? 'First Print' : 'Reprint'}</td><td className="font-mono text-xs">{e.awbNumber}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {d.scanEvents.length > 0 && (
            <section>
              <p className="eyebrow mb-2">Histori scan packing & serah terima kurir</p>
              <table className="data-table border border-[var(--border)]">
                <tbody>
                  {d.scanEvents.map((e) => (
                    <tr key={e.id}>
                      <td className="text-xs whitespace-nowrap">{tglJam(e.createdAt)}</td>
                      <td><span className={`badge ${AKSI_SCAN[e.aksi][1]}`}>{AKSI_SCAN[e.aksi][0]}</span></td>
                      <td>{e.username}</td>
                      <td className="text-xs">{e.aksi === 'SCAN' ? <span className="font-mono">{e.kode}</span> : e.catatan}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {d.uploadItems.length > 0 && (
            <section>
              <p className="eyebrow mb-2">Histori matching</p>
              <table className="data-table border border-[var(--border)]">
                <tbody>
                  {d.uploadItems.map((u) => (
                    <tr key={u.id}>
                      <td className="text-xs whitespace-nowrap">{tglJam(u.createdAt)}</td>
                      <td><Chip status={u.status} /></td>
                      <td className="text-xs">{u.upload.namaFile} hal.{u.pageNo} · {u.upload.uploadedBy.username}<br />{u.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </div>
      )}
    </Modal>
  );
}
