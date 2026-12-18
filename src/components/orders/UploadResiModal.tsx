'use client';

import { useEffect, useState } from 'react';
import { FileDown, FileUp, Printer, X } from 'lucide-react';
import { Modal, ModalButtons, Chip } from '../ui';
import { useUser } from '../UserContext';
import { CAN } from '@/lib/access';
import { alertErr, simpanBlob, toastOk, uuid } from '@/lib/client';
import type { UploadItem } from '@/lib/types';
import { printResi } from './printFlow';
import { buatResiGabungan, pesanHilang, type ResiGabungan } from './resiGabungan';

type Result = {
  uploadId: number; status: 'OK' | 'FAILED'; error?: string; items: UploadItem[];
  matched: number; unmatched: number; failed: number; sync?: { orderCode?: string; ok: boolean; error?: string }[];
  batch: { id: number; kode: string } | null;
};
/** Hasil satu file. `error` = file gagal total (bukan PDF, terlalu besar, koneksi putus, ...). */
type FileResult = { key: number; nama: string; error?: string; res?: Result };

/** ID pesanan yang matched; pesanan yang muncul di dua file hanya sekali. */
const idMatched = (list: FileResult[]) => [
  ...new Set(list.flatMap((r) => r.res?.items ?? []).filter((it) => it.status === 'MATCHED' && it.stagedOrderId).map((it) => it.stagedOrderId!)),
];

/** Kode batch yang dibuat klik upload ini (kosong kalau tidak ada yang matched). */
const kodeBatch = (list: FileResult[]) => list.find((r) => r.res?.batch)?.res?.batch?.kode;

const fileKey = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;

async function uploadSatu(file: File, batchKey: string, targetId?: number): Promise<Result> {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('batchKey', batchKey);
  if (targetId) fd.append('targetOrderId', String(targetId));
  const r = await fetch('/api/resi/upload', { method: 'POST', body: fd });
  const j = await r.json().catch(() => null);
  if (!j?.ok) throw new Error(j?.message || 'Respon server tidak valid.');
  return j.data as Result;
}

/** Upload resi (PDF, boleh banyak file). target = Upload Ulang Resi untuk satu pesanan (satu file). */
export default function UploadResiModal({ open, target, marketplace, waitingCount, onClose, onDone }: {
  open: boolean; marketplace?: boolean; target?: { id: number; orderCode: string } | null; waitingCount?: number; onClose: () => void; onDone: () => void;
}) {
  const user = useUser();
  const [files, setFiles] = useState<File[]>([]);
  const [progress, setProgress] = useState<{ ke: number; total: number; nama: string } | null>(null);
  const [results, setResults] = useState<FileResult[]>([]);
  const [merging, setMerging] = useState(false);
  const [label, setLabel] = useState<(ResiGabungan & { url: string }) | null>(null);
  const busy = progress !== null;

  useEffect(() => {
    if (open) {
      setFiles([]);
      setResults([]);
      setLabel(null);
    }
  }, [open]);

  useEffect(() => () => {
    if (label) URL.revokeObjectURL(label.url);
  }, [label]);

  const pilih = (e: React.ChangeEvent<HTMLInputElement>) => {
    const baru = [...(e.target.files ?? [])];
    e.target.value = ''; // supaya file yang sama bisa dipilih lagi setelah dihapus dari daftar
    if (!baru.length) return;
    if (target) return setFiles(baru.slice(0, 1));
    setFiles((lama) => [...new Map([...lama, ...baru].map((f) => [fileKey(f), f])).values()]);
  };

  // Label siap cetak (resi + daftar produk) langsung dibuat begitu ada resi yang matched
  const buatLabel = async (ids: number[]) => {
    if (!ids.length) return;
    setMerging(true);
    try {
      const r = await buatResiGabungan({ ids });
      setLabel({ ...r, url: URL.createObjectURL(r.blob) });
    } catch (err) {
      alertErr(err);
    } finally {
      setMerging(false);
    }
  };

  // File dikirim satu per satu: satu file gagal tidak menggagalkan yang lain, dan riwayat upload tetap per file.
  const upload = async () => {
    if (!files.length || busy) return;
    const hasil: FileResult[] = [];
    const batchKey = uuid(); // semua file dalam satu klik masuk satu batch
    setResults([]);
    setLabel(null);
    for (const [i, f] of files.entries()) {
      setProgress({ ke: i + 1, total: files.length, nama: f.name });
      try {
        const res = await uploadSatu(f, batchKey, target?.id);
        hasil.push(res.status === 'FAILED' ? { key: i, nama: f.name, error: res.error ?? 'Upload gagal.' } : { key: i, nama: f.name, res });
      } catch (err) {
        hasil.push({ key: i, nama: f.name, error: err instanceof Error ? err.message : String(err) });
      }
      setResults([...hasil]);
    }
    setProgress(null);
    setFiles([]);
    const gagal = hasil.filter((h) => h.error);
    if (gagal.length) alertErr(new Error(gagal.map((h) => `${h.nama}: ${h.error}`).join(' | ')));
    else toastOk(`Selesai: ${hasil.length} file, ${hasil.reduce((n, h) => n + (h.res?.matched ?? 0), 0)} resi matched${kodeBatch(hasil) ? `, masuk batch ${kodeBatch(hasil)}` : ''}.`);
    onDone();
    await buatLabel(idMatched(hasil));
  };

  const jumlah = (k: 'matched' | 'unmatched' | 'failed') => results.reduce((n, r) => n + (r.res?.[k] ?? 0), 0);
  const matchedIds = idMatched(results);
  const syncGagal = results.flatMap((r) => r.res?.sync ?? []).filter((s) => !s.ok);

  const tutup = () => {
    if (!busy) onClose();
  };

  return (
    <Modal
      open={open}
      title={target ? `Upload Ulang Resi — ${target.orderCode}` : 'Upload Resi'}
      onClose={tutup}
      size="lg"
      footer={<ModalButtons onCancel={tutup} onOk={upload} okLabel={files.length > 1 ? `Upload ${files.length} file` : results.length ? 'Upload file lain' : 'Upload'} busy={busy} disabled={!files.length} />}
    >
      <p className="m-0 text-xs text-[var(--text-muted)]">
        {marketplace ? (
          <>
            File PDF label Shopee, TikTok, atau Lazada ({target ? '' : 'bisa pilih beberapa file sekaligus; '}boleh banyak label dalam satu file, 1 halaman = 1 resi). Pesanan dicari dari <b>Order ID</b> yang
            tercetak di label, lalu nomor resinya harus sama dengan yang tercatat di Data Marketplace POS.{' '}
          </>
        ) : (
          <>
            File PDF label J&amp;T Express, Ninja Xpress, ID Express, atau JNE ({target ? '' : 'bisa pilih beberapa file sekaligus; '}boleh banyak label dalam satu file, 1 halaman = 1 resi). Nomor resi diambil dari
            angka <b>di bawah barcode</b> lalu dicocokkan dengan resi yang tercatat di POS. Kalau resi belum ada di POS, pesanan dicari dari Order ID
            di <b>Notes</b> (J&amp;T) / <b>Keterangan</b> (Ninja), hanya untuk pesanan yang belum punya resi. Resi di POS tidak pernah ditimpa.{' '}
          </>
        )}
        Resi yang tidak cocok tidak akan ditautkan{target ? '' : ', dan pesanan yang sudah punya resi tidak diproses ulang'}. Satu klik upload tercatat sebagai satu batch di Batch History. Resi yang matched langsung dibuatkan label A6 lengkap dengan daftar produk dan jumlahnya.
        {target && ' Untuk upload ulang, Order ID pada resi harus sama dengan pesanan ini; jika gagal, resi lama tetap dipakai.'}
      </p>
      <div>
        <span className="form-label">File resi (PDF, maks 20 MB per file)</span>
        <label className={`inline-flex items-center gap-3 ${busy ? 'opacity-50' : 'cursor-pointer'}`}>
          <span className="btn btn--secondary btn--sm"><FileUp size={14} /> {files.length && !target ? 'Tambah File' : 'Choose File'}</span>
          <span className="text-sm text-[var(--text-soft)]">{files.length ? `${files.length} file dipilih` : 'Belum ada file'}</span>
          <input type="file" accept="application/pdf,.pdf" multiple={!target} disabled={busy} className="hidden" onChange={pilih} />
        </label>
        {files.length > 0 && (
          <ul className="m-0 mt-2 p-0 list-none grid gap-1 max-h-40 overflow-auto">
            {files.map((f) => (
              <li key={fileKey(f)} className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm">
                <span className="break-all">{f.name} <span className="text-xs text-[var(--text-muted)]">({(f.size / 1048576).toFixed(1)} MB)</span></span>
                {!busy && (
                  <button type="button" className="cursor-pointer text-red-600" aria-label={`Hapus ${f.name} dari daftar`} onClick={() => setFiles((l) => l.filter((x) => x !== f))}><X size={15} /></button>
                )}
              </li>
            ))}
          </ul>
        )}
        {progress && <p className="m-0 mt-2 text-sm font-bold text-[#3b0764]" role="status">Memproses file {progress.ke} dari {progress.total}: {progress.nama}</p>}
      </div>

      {results.length > 0 && (
        <div className="grid gap-3">
          <div className="flex flex-wrap gap-2">
            <div className="stat"><b className="!text-emerald-700">{jumlah('matched')}</b><span>Matched</span></div>
            <div className="stat"><b className="!text-red-600">{jumlah('unmatched')}</b><span>Unmatched</span></div>
            <div className="stat"><b className="!text-red-600">{jumlah('failed')}</b><span>Upload failed</span></div>
            {kodeBatch(results) && <div className="stat"><b>{kodeBatch(results)}</b><span>Batch</span></div>}
            {waitingCount !== undefined && <div className="stat"><b className="!text-amber-600">{waitingCount}</b><span>Menunggu PDF resi</span></div>}
          </div>
          {!busy && matchedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className="btn btn--primary btn--sm" onClick={() => (label ? simpanBlob(label.blob, label.nama) : buatLabel(matchedIds))} disabled={merging}>
                <FileDown size={14} /> {merging ? 'Membuat label...' : label ? `Download 1 PDF Gabungan (${label.jumlah} resi)` : 'Buat PDF Gabungan'}
              </button>
              {CAN.operateBatch(user.role) && (
                <button type="button" className="btn btn--blue btn--sm" onClick={() => printResi(matchedIds, onDone)}>
                  <Printer size={14} /> Print Resi ({matchedIds.length})
                </button>
              )}
              <span className="text-xs text-[var(--text-muted)]">Download tidak mengubah status cetak; yang tercatat hanya Print Resi.</span>
            </div>
          )}
          {label?.hilang && <p className="m-0 text-xs text-red-600">{pesanHilang(label.hilang)}</p>}
          {label && <iframe src={label.url} title="Pratinjau label resi" className="w-full h-[460px] rounded-2xl border border-[var(--border)]" />}
          <div className="max-h-72 overflow-auto rounded-2xl border border-[var(--border)]">
            <table className="data-table">
              <thead><tr><th>Hal.</th><th>Resi</th><th>Order ID</th><th>Status</th><th>Keterangan</th></tr></thead>
              {results.map((r) => (
                <tbody key={r.key}>
                  <tr>
                    <td colSpan={5} className="text-xs font-bold break-all" style={{ background: 'var(--surface-soft)' }}>
                      {r.nama}{r.res && ` — ${r.res.matched} dari ${r.res.items.length} halaman matched`}
                    </td>
                  </tr>
                  {r.error && <tr><td>-</td><td>-</td><td>-</td><td><Chip status="UPLOAD_FAILED" /></td><td className="text-xs" style={{ whiteSpace: 'normal' }}>{r.error}</td></tr>}
                  {r.res?.items.map((it) => (
                    <tr key={it.pageNo}>
                      <td>{it.pageNo}</td>
                      <td className="font-mono text-xs">{it.awbNumber ?? '-'}</td>
                      <td className="font-mono text-xs">{it.orderCode ?? it.orderIdFound ?? '-'}</td>
                      <td><Chip status={it.status} /></td>
                      <td className="text-xs" style={{ whiteSpace: 'normal' }}>{it.reason}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
          {syncGagal.length > 0 && (
            <p className="m-0 text-xs text-red-600">
              Gagal sinkron POS: {syncGagal.map((s) => `${s.orderCode} (${s.error})`).join('; ')}. Resi tetap tersimpan di WMS — gunakan tombol Retry Sinkron.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
