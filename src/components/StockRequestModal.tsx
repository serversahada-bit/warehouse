'use client';

import { useEffect, useState } from 'react';
import { Modal, ModalButtons, Field, PcsInput } from './ui';
import { api, alertErr, toastOk } from '@/lib/client';
import { angka } from '@/lib/format';
import type { ItemType } from '@/lib/types';

export type StockReqTarget = {
  tipe: 'INBOUND' | 'OUTBOUND';
  item: { itemType: ItemType; id: number; name: string; sku: string | null; stock: number };
} | null;

/** Form Inbound/Outbound Stock (Admin OPS) untuk produk maupun hadiah. Status awal PENDING. */
export default function StockRequestModal({ state, onClose, onDone }: { state: StockReqTarget; onClose: () => void; onDone: () => void }) {
  const [qty, setQty] = useState('');
  const [resi, setResi] = useState('');
  const [catatan, setCatatan] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setQty('');
    setResi('');
    setCatatan('');
  }, [state]);

  if (!state) return null;
  const inbound = state.tipe === 'INBOUND';
  const jenis = state.item.itemType === 'gift' ? 'Hadiah' : 'Produk';

  const submit = async () => {
    setSaving(true);
    try {
      const r = await api('/api/requests', {
        method: 'POST',
        json: { tipe: state.tipe, itemType: state.item.itemType, productId: state.item.id, qty: Number(qty), resiNopol: resi, catatan },
      });
      toastOk(r.message);
      onClose();
      onDone();
    } catch (err) {
      alertErr(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open title={`${inbound ? 'Inbound' : 'Outbound'} ${jenis}`} onClose={onClose} footer={<ModalButtons onCancel={onClose} onOk={submit} busy={saving} disabled={!qty} />}>
      <p className="m-0 text-sm text-[var(--text-soft)] break-words">
        <b className="uppercase">{state.item.name}</b> [{state.item.sku ?? '-'}] · stok sekarang <b>{angka(state.item.stock)} pcs</b>
      </p>
      <Field label={inbound ? 'Quantity perkiraan :' : 'Quantity :'}>
        <PcsInput value={qty} onChange={(e) => setQty(e.target.value)} autoFocus />
      </Field>
      {inbound && (
        <Field label="Resi / Nopol :">
          <input className="form-input" value={resi} onChange={(e) => setResi(e.target.value)} />
        </Field>
      )}
      <Field label="Catatan :">
        <input className="form-input" value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder={inbound ? '' : 'Contoh: Pull out ke Bekasi (wajib)'} />
      </Field>
      <p className="m-0 text-xs text-[var(--text-muted)]">Status awal PENDING — stok belum berubah sampai Leader Warehouse menyetujui sesuai jumlah barang aktual.</p>
    </Modal>
  );
}
