'use client';

import { useEffect, useState } from 'react';
import { FileDown, Printer, Tags } from 'lucide-react';
import { Empty, Modal } from '../ui';
import { alertErr, confirmBox, fetchFile, simpanBlob, toastOk } from '@/lib/client';
import { tglJam } from '@/lib/format';
import { itemRingkas, SOURCE_LABEL, type LabelOrder } from '@/lib/types';
import { printPdf } from './printFlow';

type Hasil = { url: string; blob: Blob; nama: string; jumlah: number };

/** Label Generator: centang pesanan Ready To Ship yang resinya = Order ID -> satu PDF label internal, lihat dulu lalu cetak / download. */
export default function LabelGeneratorModal({ rows, onClose, onChanged }: {
  rows: LabelOrder[]; onClose: () => void; onChanged: () => Promise<void>;
}) {
  const [dicentang, setDicentang] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [hasil, setHasil] = useState<Hasil | null>(null);

  useEffect(() => () => {
    if (hasil) URL.revokeObjectURL(hasil.url);
  }, [hasil]);

  const bisa = rows.filter((o) => !o.kurang);
  const pilihan = bisa.filter((o) => dicentang.includes(o.id)); // daftar bisa berubah setelah dimuat ulang
  const bagian = [
    { judul: 'Belum berlabel', isi: rows.filter((o) => !o.resiSalah && !o.labelCount) },
    { judul: 'Sudah berlabel', isi: rows.filter((o) => !o.resiSalah && o.labelCount > 0) },
  ];
  const salah = rows.filter((o) => o.resiSalah);

  const generate = async () => {
    const pernah = pilihan.filter((o) => o.labelCount > 0);
    if (pernah.length && !(await confirmBox(
      'Label sudah pernah dibuat',
      `Order ID yang Anda centang sudah dibuatkan labelnya. Apakah Anda yakin ingin membuatnya lagi? (${pernah.slice(0, 10).map((o) => `${o.orderCode} (${o.labelLastBy ?? '-'}, ${tglJam(o.labelLastAt)})`).join('; ')}${pernah.length > 10 ? `; dan ${pernah.length - 10} lainnya` : ''})`,
      'Ya, buat lagi',
    ))) return;
    setBusy(true);
    try {
      const { blob, name, headers } = await fetchFile('/api/label', { ids: pilihan.map((o) => o.id), ulang: pernah.length > 0 }, 'label-internal.pdf');
      const jumlah = Number(headers.get('X-Label-Jumlah'));
      const dilewati = Number(headers.get('X-Label-Dilewati'));
      setHasil({ url: URL.createObjectURL(blob), blob, nama: name, jumlah });
      setDicentang([]);
      if (dilewati) alertErr(new Error(`${jumlah} label dibuat, ${dilewati} pesanan tidak ikut karena datanya baru saja berubah di POS (resinya diganti, bukan Ready To Ship lagi, atau alamatnya kosong).`));
      else toastOk(`${jumlah} label dibuat, masuk batch ${headers.get('X-Label-Batch')}.`);
    } catch (err) {
      alertErr(err);
    } finally {
      setBusy(false);
      await onChanged();
    }
  };

  const tutup = () => {
    if (!busy) onClose();
  };

  return (
    <Modal
      open
      title="Label Generator"
      onClose={tutup}
      size="lg"
      footer={
        <>
          <button className="btn btn--cancel" style={{ minWidth: 110 }} onClick={tutup}>Tutup</button>
          <button className="btn btn--primary" onClick={generate} disabled={busy || !pilihan.length}>
            <Tags size={16} /> {busy ? 'Membuat label...' : `Generate Label${pilihan.length ? ` (${pilihan.length})` : ''}`}
          </button>
        </>
      }
    >
      <p className="m-0 text-xs text-[var(--text-muted)]">
        Pesanan <b>Ready To Ship</b> yang nomor resinya di POS diisi <b>Order ID</b>, dari gudang yang dicentang. Label ini <b>bukan resi kurir</b>: barcode-nya hanya berisi Order ID.
        Status pesanan di POS dan Rekap Harian tidak berubah. Pesanan yang punya PDF resi diproses lewat Upload Resi.
      </p>

      {hasil && (
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn--blue btn--sm" onClick={() => printPdf(hasil.url)}><Printer size={14} /> Print Label ({hasil.jumlah})</button>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => simpanBlob(hasil.blob, hasil.nama)}><FileDown size={14} /> Download PDF</button>
          </div>
          <iframe src={hasil.url} title="Pratinjau label" className="w-full h-[460px] rounded-2xl border border-[var(--border)]" />
        </div>
      )}

      {salah.length > 0 && (
        <div role="alert" className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
          <b>{salah.length} pesanan Ready To Ship resinya perlu dibetulkan di POS</b>, jadi belum bisa dibuatkan label:
          <ul className="m-0 mt-2 grid max-h-48 gap-2 overflow-auto pl-5 list-disc">
            {salah.map((o) => (
              <li key={o.id}>
                <b className="font-mono text-xs">{o.orderCode}</b> · {o.customerName} · {o.courierName ?? '-'} · {o.warehouseName}
                <span className="block text-xs">{o.resiPos && <>Resi di POS: <span className="font-mono">{o.resiPos}</span>. </>}{o.kurang}.</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {rows.length === salah.length ? (
        <Empty text="Tidak ada pesanan Ready To Ship yang resinya diisi Order ID di gudang ini." />
      ) : (
        bagian.map(({ judul, isi }) => {
          const ids = isi.filter((o) => !o.kurang).map((o) => o.id);
          const semua = ids.length > 0 && ids.every((id) => dicentang.includes(id));
          return (
            <section key={judul} className="grid gap-2">
              <h3 className="m-0 text-sm font-extrabold text-[#3b0764]">{judul} ({isi.length})</h3>
              {isi.length === 0 ? (
                <p className="m-0 text-xs text-[var(--text-muted)]">Tidak ada.</p>
              ) : (
                <div className="max-h-72 overflow-auto rounded-2xl border border-[var(--border)]">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>
                          <input
                            type="checkbox"
                            className="w-4 h-4 accent-[#6d28d9] cursor-pointer"
                            aria-label={`Pilih semua: ${judul}`}
                            checked={semua}
                            disabled={busy || !ids.length}
                            onChange={() => setDicentang((l) => [...l.filter((id) => !ids.includes(id)), ...(semua ? [] : ids)])}
                          />
                        </th>
                        <th>Order ID</th><th>Penerima</th><th>Produk</th><th>Ekspedisi</th><th>Label</th>
                      </tr>
                    </thead>
                    <tbody>
                      {isi.map((o) => (
                        <tr key={o.id}>
                          <td>
                            <input
                              type="checkbox"
                              className="w-4 h-4 accent-[#6d28d9] cursor-pointer disabled:cursor-not-allowed"
                              aria-label={`Pilih ${o.orderCode}`}
                              checked={pilihan.includes(o)}
                              disabled={busy || !!o.kurang}
                              onChange={(e) => setDicentang((l) => (e.target.checked ? [...l, o.id] : l.filter((x) => x !== o.id)))}
                            />
                          </td>
                          <td>
                            <span className="font-mono text-xs">{o.orderCode}</span>
                            <span className="block text-xs text-[var(--text-muted)]">{SOURCE_LABEL[o.source] ?? o.source} · {o.warehouseName}</span>
                          </td>
                          <td style={{ whiteSpace: 'normal', minWidth: 180 }}>
                            {o.customerName}
                            {o.kurang ? <b className="block text-xs text-red-600">{o.kurang}</b> : <span className="line-clamp-3 text-xs text-[var(--text-muted)]" title={o.address ?? ''}>{o.address}</span>}
                          </td>
                          <td className="text-xs" style={{ whiteSpace: 'normal' }}><span className="line-clamp-3" title={o.items.map(itemRingkas).join(', ')}>{o.items.map(itemRingkas).join(', ')}</span></td>
                          <td className="text-xs">{o.courierName ?? '-'}</td>
                          <td className="text-xs" style={{ minWidth: 135 }}>
                            {o.labelCount > 0 ? <><b className="text-emerald-700">Sudah dibuat {o.labelCount}×</b><span className="block text-[var(--text-muted)]">{o.labelLastBy} · {tglJam(o.labelLastAt)}</span></> : 'Belum dibuat'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          );
        })
      )}
    </Modal>
  );
}
