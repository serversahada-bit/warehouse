'use client';

import { useEffect, useState } from 'react';
import { FileUp } from 'lucide-react';
import { Modal, ModalButtons, Field, Chip } from '../ui';
import { alertErr, toastOk } from '@/lib/client';
import type { UploadItem } from '@/lib/types';

type Result = {
  uploadId: number; status: 'OK' | 'FAILED'; error?: string; items: UploadItem[];
  matched: number; unmatched: number; failed: number; sync?: { orderCode?: string; ok: boolean; error?: string }[];
};

/** Upload resi J&T / Ninja (PDF). target = Upload Ulang Resi untuk satu pesanan. */
export default function UploadResiModal({ open, target, waitingCount, onClose, onDone }: {
  open: boolean; target?: { id: number; orderCode: string } | null; waitingCount?: number; onClose: () => void; onDone: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result | null>(null);

  useEffect(() => {
    if (open) {
      setFile(null);
      setRes(null);
    }
  }, [open]);

  const upload = async () => {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (target) fd.append('targetOrderId', String(target.id));
      const r = await fetch('/api/resi/upload', { method: 'POST', body: fd });
      const j = await r.json();
      if (!j.ok) throw new Error(j.message);
      setRes(j.data);
      setFile(null);
      if (j.data.status === 'FAILED') alertErr(new Error(j.data.error));
      else toastOk(j.message);
      onDone();
    } catch (err) {
      alertErr(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title={target ? `Upload Ulang Resi — ${target.orderCode}` : 'Upload Resi'}
      onClose={onClose}
      size="lg"
      footer={<ModalButtons onCancel={onClose} onOk={upload} okLabel={res ? 'Upload file lain' : 'Upload'} busy={busy} disabled={!file} />}
    >
      <p className="m-0 text-xs text-[var(--text-muted)]">
        File PDF label J&amp;T Express atau Ninja Xpress (boleh banyak label dalam satu file, 1 halaman = 1 resi). Nomor resi diambil dari
        angka <b>di bawah barcode</b> lalu dicocokkan dengan resi yang tercatat di POS. Kalau resi belum ada di POS, pesanan dicari dari Order ID
        di <b>Notes</b> (J&amp;T) / <b>Keterangan</b> (Ninja), hanya untuk pesanan yang belum punya resi. Resi di POS tidak pernah ditimpa.
        Resi yang tidak cocok tidak akan ditautkan.
        {target && ' Untuk upload ulang, Order ID pada resi harus sama dengan pesanan ini; jika gagal, resi lama tetap dipakai.'}
      </p>
      <Field label="File resi (PDF, maks 20 MB)">
        <label className="flex items-center gap-3 cursor-pointer">
          <span className="btn btn--secondary btn--sm"><FileUp size={14} /> Choose File</span>
          <span className="text-sm text-[var(--text-soft)] break-all">{file ? file.name : 'Belum ada file'}</span>
          <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
      </Field>

      {res && res.status === 'OK' && (
        <div className="grid gap-3">
          <div className="flex flex-wrap gap-2">
            <div className="stat"><b className="!text-emerald-700">{res.matched}</b><span>Matched</span></div>
            <div className="stat"><b className="!text-red-600">{res.unmatched}</b><span>Unmatched</span></div>
            <div className="stat"><b className="!text-red-600">{res.failed}</b><span>Upload failed</span></div>
            {waitingCount !== undefined && <div className="stat"><b className="!text-amber-600">{waitingCount}</b><span>Belum punya resi</span></div>}
          </div>
          <div className="max-h-72 overflow-auto rounded-2xl border border-[var(--border)]">
            <table className="data-table">
              <thead><tr><th>Hal.</th><th>Resi</th><th>Order ID</th><th>Status</th><th>Keterangan</th></tr></thead>
              <tbody>
                {res.items.map((it) => (
                  <tr key={it.pageNo}>
                    <td>{it.pageNo}</td>
                    <td className="font-mono text-xs">{it.awbNumber ?? '-'}</td>
                    <td className="font-mono text-xs">{it.orderCode ?? it.orderIdFound ?? '-'}</td>
                    <td><Chip status={it.status} /></td>
                    <td className="text-xs" style={{ whiteSpace: 'normal' }}>{it.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {res.sync?.some((s) => !s.ok) && (
            <p className="m-0 text-xs text-red-600">
              Gagal sinkron POS: {res.sync.filter((s) => !s.ok).map((s) => `${s.orderCode} (${s.error})`).join('; ')}. Resi tetap tersimpan di WMS — gunakan tombol Retry Sinkron.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
