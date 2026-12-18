'use client';

import { useState } from 'react';
import { Modal, ModalButtons, Field, PcsInput } from './ui';
import { api, alertErr, toastOk } from '@/lib/client';
import { angka, todayInput } from '@/lib/format';
import type { StockRequest } from '@/lib/types';

/**
 * Approval Inbound/Outbound Request oleh Leader:
 *  - Approve: isi jumlah fisik. Kurang dari request => PARTIALLY APPROVED (request ditutup).
 *  - Jumlah fisik lebih dari request => approve sebatas request, kelebihannya dibuatkan request baru oleh Admin OPS.
 *  - Reject: seluruh request ditolak, wajib alasan, stok tidak berubah.
 */
export default function ApprovalModal({ r, action, stok, onClose, onDone }: {
  r: StockRequest; action: 'APPROVE' | 'REJECT'; stok?: number; onClose: () => void; onDone: () => void;
}) {
  const inbound = r.tipe === 'INBOUND';
  const reject = action === 'REJECT';
  const [qty, setQty] = useState(inbound ? '' : String(r.qtyRequest)); // inbound dikosongkan supaya barangnya benar-benar dihitung
  const [tanggal, setTanggal] = useState(todayInput());
  const [alasan, setAlasan] = useState('');
  const [catatan, setCatatan] = useState('');
  const [saving, setSaving] = useState(false);

  const q = Number(qty);
  const lebih = q - r.qtyRequest;
  const qtyValid = Number.isInteger(q) && q > 0 && lebih <= 0;

  const submit = async () => {
    setSaving(true);
    try {
      const res = await api(`/api/requests/${r.id}`, { method: 'PATCH', json: { action, qty: q, tanggal, catatan, alasan } });
      toastOk(res.message);
      onClose();
      onDone();
    } catch (err) {
      alertErr(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={`${reject ? 'Reject' : 'Approve'} ${inbound ? 'Inbound' : 'Outbound'} Request`}
      onClose={onClose}
      footer={<ModalButtons onCancel={onClose} onOk={submit} okLabel={reject ? 'Reject semua' : 'Approve'} busy={saving} disabled={reject ? !alasan.trim() : !qtyValid} />}
    >
      <div className="text-sm text-[var(--text-soft)]">
        <b className="font-mono">{r.kode}</b> · <span className="uppercase">{r.productName}</span> · diminta {angka(r.qtyRequest)} pcs oleh {r.requestedBy.name}
        {r.resiNopol && <span className="block">Resi / Nopol: <b>{r.resiNopol}</b></span>}
        {stok !== undefined && <span className="block">Good stock POS sekarang: <b>{angka(stok)}</b> pcs</span>}
      </div>
      {reject ? (
        <Field label="Alasan penolakan * :" hint="Seluruh request ditolak, stok tidak berubah.">
          <input className="form-input" value={alasan} onChange={(e) => setAlasan(e.target.value)} placeholder="Contoh: barang tidak datang / kemasan rusak" autoFocus />
        </Field>
      ) : (
        <div>
          <Field label={inbound ? 'Quantity Kedatangan :' : 'Quantity yang keluar :'} hint={`Isi sesuai hitungan fisik. Request ${angka(r.qtyRequest)} pcs.`}>
            <PcsInput value={qty} max={r.qtyRequest} onChange={(e) => setQty(e.target.value)} autoFocus />
          </Field>
          {qty !== '' && !qtyValid && (
            <p className="m-0 mt-1 text-xs font-bold text-red-600" role="alert">
              {lebih > 0
                ? `Lebih ${angka(lebih)} pcs dari request. Approve ${angka(r.qtyRequest)}, lalu minta Admin OPS membuat ${inbound ? 'inbound' : 'outbound'} baru untuk ${angka(lebih)} pcs itu.`
                : `Harus angka bulat 1 sampai ${angka(r.qtyRequest)}.`}
            </p>
          )}
          {qtyValid && lebih < 0 && (
            <p className="m-0 mt-1 text-xs font-bold text-sky-700">
              Kurang {angka(-lebih)} pcs, status jadi PARTIALLY APPROVED dan request ditutup. Kalau sisanya menyusul, Admin OPS membuat request baru.
            </p>
          )}
        </div>
      )}
      <Field label="Tanggal :">
        <input type="date" className="form-input" value={tanggal} onChange={(e) => setTanggal(e.target.value)} />
      </Field>
      <Field label="Catatan (opsional) :">
        <input className="form-input" value={catatan} onChange={(e) => setCatatan(e.target.value)} />
      </Field>
    </Modal>
  );
}
