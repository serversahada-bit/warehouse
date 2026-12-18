'use client';

import { useEffect, useState } from 'react';
import { Modal, ModalButtons, Field, PcsInput } from './ui';
import ItemSelect from './ItemSelect';
import { api, alertErr, toastOk } from '@/lib/client';
import { angka } from '@/lib/format';
import { optionKey, type ItemType, type StockOption } from '@/lib/types';

export type StockReqTarget = {
  tipe: 'INBOUND' | 'OUTBOUND';
  /** Dari menu titik tiga Produk / Hadiah. Kosong = barangnya dipilih di form (butuh `options`). */
  item?: { itemType: ItemType; id: number; name: string; sku: string | null; stock: number };
} | null;

/** Form Inbound/Outbound Stock (Admin OPS) untuk produk maupun hadiah. Status awal PENDING. */
export default function StockRequestModal({ state, options = [], gudang, onClose, onDone }: {
  state: StockReqTarget; options?: StockOption[]; gudang: string; onClose: () => void; onDone: () => void;
}) {
  const [itemKey, setItemKey] = useState('');
  const [qty, setQty] = useState('');
  const [resi, setResi] = useState('');
  const [catatan, setCatatan] = useState('');
  const [saving, setSaving] = useState(false);

  const buka = state ? `${state.tipe}:${state.item ? optionKey(state.item) : ''}` : '';
  useEffect(() => {
    setItemKey('');
    setQty('');
    setResi('');
    setCatatan('');
  }, [buka]);

  if (!state) return null;
  const inbound = state.tipe === 'INBOUND';
  const item = state.item ?? options.find((o) => optionKey(o) === itemKey);

  const submit = async () => {
    if (!item) return;
    setSaving(true);
    try {
      const r = await api('/api/requests', {
        method: 'POST',
        json: { tipe: state.tipe, itemType: item.itemType, productId: item.id, qty: Number(qty), resiNopol: resi, catatan },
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
    <Modal
      open
      title={`${inbound ? 'Inbound' : 'Outbound'} ${state.item?.itemType === 'gift' ? 'Hadiah' : 'Produk'}`}
      onClose={onClose}
      footer={<ModalButtons onCancel={onClose} onOk={submit} busy={saving} disabled={!item || !qty || (!inbound && !catatan.trim())} />}
    >
      {!state.item && (
        <Field label="Produk / Hadiah :">
          <ItemSelect options={options} value={itemKey} onChange={setItemKey} emptyLabel="Pilih produk atau hadiah" showSku activeOnly untukInbound={inbound} />
        </Field>
      )}
      {item && (
        <p className="m-0 text-sm text-[var(--text-soft)] break-words">
          <b className="uppercase">{item.name}</b> [{item.sku ?? '-'}] · stok sekarang <b>{angka(item.stock)} pcs</b>
        </p>
      )}
      <Field label="Gudang :">
        <input className="form-input" value={gudang} disabled />
      </Field>
      <Field label={inbound ? 'Quantity perkiraan :' : 'Quantity :'}>
        <PcsInput value={qty} onChange={(e) => setQty(e.target.value)} />
      </Field>
      <Field label={inbound ? 'Resi / Nopol :' : 'Resi / Nopol (opsional) :'}>
        <input className="form-input" maxLength={100} value={resi} onChange={(e) => setResi(e.target.value)} />
      </Field>
      <Field label={inbound ? 'Catatan (opsional) :' : 'Catatan / tujuan :'}>
        <input className="form-input" value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder={inbound ? '' : 'Contoh: Pull out ke Bekasi'} />
      </Field>
      <p className="m-0 text-xs text-[var(--text-muted)]">Status awal PENDING. Stok belum berubah sampai Leader Warehouse menyetujui sesuai jumlah fisiknya.</p>
    </Modal>
  );
}
