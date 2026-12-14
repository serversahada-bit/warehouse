'use client';

import { useEffect, useState } from 'react';
import { Modal, ModalButtons, Field, PcsInput } from './ui';
import { api, alertErr, toastOk } from '@/lib/client';
import { todayInput } from '@/lib/format';

/**
 * Approval (mockup: Quantity, Tanggal, Status Approved/reject) + aturan spesifikasi:
 *  - Approve dengan qty < request => PARTIALLY APPROVED (request ditutup)
 *  - 0 < qty <= qty request
 *  - Reject wajib alasan, stok tidak berubah
 */
export default function ApprovalModal({
  open, title, info, qtyRequest, endpoint, approvedLabel = 'Approved', rejectLabel = 'Reject', partial = true, onClose, onDone,
}: {
  open: boolean;
  title: string;
  info?: React.ReactNode;
  qtyRequest: number;
  endpoint: string;
  approvedLabel?: string;
  rejectLabel?: string;
  partial?: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const [qty, setQty] = useState('');
  const [tanggal, setTanggal] = useState(todayInput());
  const [action, setAction] = useState('');
  const [alasan, setAlasan] = useState('');
  const [catatan, setCatatan] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setQty(String(qtyRequest));
    setTanggal(todayInput());
    setAction('');
    setAlasan('');
    setCatatan('');
  }, [open, qtyRequest]);

  if (!open) return null;
  const q = Number(qty);
  const qtyValid = Number.isInteger(q) && q > 0 && q <= qtyRequest;
  const isReject = action === 'REJECT';

  const submit = async () => {
    setSaving(true);
    try {
      const r = await api(endpoint, { method: 'PATCH', json: { action, qty: q, tanggal, catatan, alasan } });
      toastOk(r.message);
      onClose();
      onDone();
    } catch (err) {
      alertErr(err);
    } finally {
      setSaving(false);
    }
  };

  const disabled = !action || (isReject ? (partial && !alasan.trim()) : !qtyValid);

  return (
    <Modal open title={title} onClose={onClose} footer={<ModalButtons onCancel={onClose} onOk={submit} busy={saving} disabled={disabled} />}>
      {info && <div className="text-sm text-[var(--text-soft)]">{info}</div>}
      <Field label="Status :">
        <select className="form-input" value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">Approved / reject</option>
          <option value="APPROVE">{approvedLabel}</option>
          <option value="REJECT">{rejectLabel}</option>
        </select>
      </Field>
      {(!isReject || !partial) && (
        <Field
          label={partial ? 'Quantity aktual yang disetujui :' : 'Quantity :'}
          hint={partial ? `Request ${qtyRequest} pcs. Isi sesuai barang aktual — kurang dari request = Partially Approved.` : undefined}
        >
          <PcsInput value={qty} max={qtyRequest} onChange={(e) => setQty(e.target.value)} />
          {qty && !qtyValid && <span className="block mt-1 text-xs text-red-600">Harus 1 sampai {qtyRequest}.</span>}
          {partial && action === 'APPROVE' && qtyValid && q < qtyRequest && (
            <span className="block mt-1 text-xs font-bold text-sky-700">→ PARTIALLY APPROVED ({q}/{qtyRequest}). Sisa bisa diajukan request baru.</span>
          )}
        </Field>
      )}
      {isReject && partial && (
        <Field label="Alasan penolakan * :">
          <input className="form-input" value={alasan} onChange={(e) => setAlasan(e.target.value)} placeholder="Contoh: barang tidak datang / kemasan rusak" />
        </Field>
      )}
      <Field label="Tanggal :">
        <input type="date" className="form-input" value={tanggal} onChange={(e) => setTanggal(e.target.value)} />
      </Field>
      <Field label="Catatan (opsional)">
        <input className="form-input" value={catatan} onChange={(e) => setCatatan(e.target.value)} />
      </Field>
    </Modal>
  );
}
