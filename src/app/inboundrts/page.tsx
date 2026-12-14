'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { PlusCircle, CheckSquare, Trash2 } from 'lucide-react';
import { ActionBar, FilterButton, Loading, Empty, Chip, Kebab, type KebabItem, Cells, Modal, ModalButtons, Field } from '@/components/ui';
import ApprovalModal from '@/components/ApprovalModal';
import { useUser } from '@/components/UserContext';
import { api, alertErr, toastOk, confirmBox } from '@/lib/client';
import { CAN } from '@/lib/access';
import { angka, tglJam, todayInput } from '@/lib/format';
import ItemSelect from '@/components/ItemSelect';
import { stockOptions, type Gift, type Product, type Rts, type StockOption } from '@/lib/types';

export default function InboundRtsWrapper() {
  return (
    <Suspense fallback={<Loading />}>
      <InboundRtsPage />
    </Suspense>
  );
}

function InboundRtsPage() {
  const user = useUser();
  const sp = useSearchParams();
  const [rows, setRows] = useState<Rts[] | null>(null);
  const [options, setOptions] = useState<StockOption[]>([]);
  const [status, setStatus] = useState(sp.get('status') ?? '');
  const [itemKey, setItemKey] = useState('');
  const [adding, setAdding] = useState(false);
  const [approving, setApproving] = useState<Rts | null>(null);

  const load = useCallback(async () => {
    try {
      const p = new URLSearchParams();
      if (status) p.set('status', status);
      if (itemKey) {
        const [it, id] = itemKey.split(':');
        p.set('itemType', it);
        p.set('productId', id);
      }
      setRows((await api<Rts[]>(`/api/rts?${p}`)).data);
    } catch (err) {
      alertErr(err);
    }
  }, [status, itemKey]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    Promise.all([api<Product[]>('/api/products?status=all'), api<Gift[]>('/api/gifts?status=all')])
      .then(([p, g]) => setOptions(stockOptions(p.data, g.data)))
      .catch(() => {});
  }, []);

  const hapus = async (r: Rts) => {
    if (!(await confirmBox(`Hapus ${r.kode}?`, 'Data RTS PENDING ini akan dihapus.', 'Ya, hapus'))) return;
    try {
      toastOk((await api(`/api/rts/${r.id}`, { method: 'DELETE' })).message);
      void load();
    } catch (err) {
      alertErr(err);
    }
  };

  const menu = (r: Rts): KebabItem[] =>
    r.status === 'PENDING' && CAN.approveRts(user.role)
      ? [
          { label: 'Approval', icon: <CheckSquare size={16} />, onClick: () => setApproving(r) },
          { label: 'Hapus', icon: <Trash2 size={16} />, onClick: () => hapus(r), danger: true },
        ]
      : [];

  return (
    <div>
      <ActionBar
        left={
          CAN.inputRts(user.role) ? (
            <button className="btn btn--soft" onClick={() => setAdding(true)}>
              Tambah IB RTS <PlusCircle size={18} fill="#3b0764" color="#fff" />
            </button>
          ) : (
            <h1 className="m-0 text-xl font-extrabold text-[#1f1235]">Inbound RTS</h1>
          )
        }
        right={
          <FilterButton active={(status ? 1 : 0) + (itemKey ? 1 : 0)} onReset={() => { setStatus(''); setItemKey(''); }}>
            <Field label="Produk / Hadiah">
              <ItemSelect options={options} value={itemKey} onChange={setItemKey} emptyLabel="Semua produk & hadiah" />
            </Field>
            <Field label="Status">
              <select className="form-input" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">Semua status</option>
                <option value="PENDING">Pending</option>
                <option value="APPROVED">Approved (produk bagus)</option>
                <option value="REJECTED">Reject (produk rusak)</option>
              </select>
            </Field>
          </FilterButton>
        }
      />

      {!rows ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty text="Belum ada data Inbound RTS." />
      ) : (
        <div className="grid gap-4">
          {rows.map((r) => (
            <div key={r.id} className="mcard">
              <div className="mcard__head">
                <h3 className="mcard__title">
                  {r.itemType === 'gift' && <span className="badge badge--gift mr-2 align-middle">HADIAH</span>}
                  {r.productName} <span className="break-all">[{r.productSku}]</span>
                </h3>
                <div className="flex items-center gap-2">
                  <Chip status={r.status} />
                  <Kebab items={menu(r)} />
                </div>
              </div>
              <div className="mcard__body">
                <Cells
                  cells={[
                    { label: 'ID Inbound RTS', value: <span className="font-mono">{r.kode}</span> },
                    { label: 'No. Resi', value: r.noResi || '-' },
                    { label: 'DI request oleh', value: `${r.createdBy.name} [Admin WH]` },
                    {
                      label: 'Jumlah',
                      value: (
                        <>
                          {angka(r.qty)}
                          {r.qtyApproved !== null && r.qtyApproved !== r.qty && <span className="block text-xs text-emerald-700">disetujui {angka(r.qtyApproved)}</span>}
                        </>
                      ),
                    },
                    { label: 'Tanggal Req', value: tglJam(r.createdAt) },
                    { label: 'Ket', value: r.keterangan || '-' },
                    {
                      label: 'Dikonfirmasi oleh',
                      value: r.confirmedBy ? (
                        <>
                          {r.confirmedBy.name} [Admin WH]
                          <span className="block">{tglJam(r.confirmedAt)}</span>
                        </>
                      ) : (
                        'Menunggu...'
                      ),
                    },
                  ]}
                />
                <p className="m-0 mt-2 text-xs text-[var(--text-soft)] flex flex-wrap gap-x-6">
                  {r.status === 'APPROVED' && <span className="font-bold">→ Good Stock POS {angka(r.stockBefore)} → {angka(r.stockAfter)}</span>}
                  {r.status === 'REJECTED' && <span className="font-bold">→ Bad Stock POS {angka(r.stockBefore)} → {angka(r.stockAfter)}</span>}
                  {r.stagedOrder && <span>Pesanan {r.stagedOrder.orderCode} · {r.stagedOrder.customerName} · {r.stagedOrder.courierName}</span>}
                  {r.catatanWh && <span>Catatan WH: {r.catatanWh}</span>}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      <AddRtsModal open={adding} options={options} onClose={() => setAdding(false)} onDone={load} />
      <ApprovalModal
        open={!!approving}
        title="Approval Inbound RTS"
        info={approving && (
          <>
            <b className="font-mono">{approving.kode}</b> · <span className="uppercase">{approving.productName}</span> · {angka(approving.qty)} pcs
            {approving.keterangan && <> · “{approving.keterangan}”</>}
          </>
        )}
        qtyRequest={approving?.qty ?? 0}
        partial={false}
        endpoint={`/api/rts/${approving?.id}`}
        approvedLabel="Approved — produk bagus (masuk Good Stock)"
        rejectLabel="Reject — produk rusak (masuk Bad Stock)"
        onClose={() => setApproving(null)}
        onDone={load}
      />
    </div>
  );
}

function AddRtsModal({ open, options, onClose, onDone }: { open: boolean; options: StockOption[]; onClose: () => void; onDone: () => void }) {
  const [itemKey, setItemKey] = useState('');
  const [resi, setResi] = useState('');
  const [qty, setQty] = useState('1');
  const [tanggal, setTanggal] = useState(todayInput());
  const [ket, setKet] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setItemKey(''); setResi(''); setQty('1'); setTanggal(todayInput()); setKet('');
  }, [open]);

  const submit = async () => {
    setSaving(true);
    try {
      const [itemType, id] = itemKey.split(':');
      const r = await api('/api/rts', {
        method: 'POST',
        json: { itemType, productId: Number(id), noResi: resi, qty: Number(qty), tanggal, keterangan: ket },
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
    <Modal open={open} title="Tambah Inbound RTS" onClose={onClose} footer={<ModalButtons onCancel={onClose} onOk={submit} busy={saving} disabled={!itemKey} />}>
      <Field label="Produk / Hadiah :">
        <ItemSelect options={options} value={itemKey} onChange={setItemKey} emptyLabel="Pilih produk atau hadiah" showSku />
      </Field>
      <Field label="No.Resi" hint="Kalau resi ada di Data Rekap, RTS otomatis ditautkan ke pesanannya.">
        <input className="form-input" value={resi} onChange={(e) => setResi(e.target.value)} />
      </Field>
      <Field label="Quantity"><input type="number" min={1} className="form-input" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
      <Field label="Tanggal :"><input type="date" className="form-input" value={tanggal} onChange={(e) => setTanggal(e.target.value)} /></Field>
      <Field label="Keterangan :"><input className="form-input" value={ket} onChange={(e) => setKet(e.target.value)} placeholder="produk rusak / produk bagus" /></Field>
      <p className="m-0 text-xs text-[var(--text-muted)]">Tersimpan sebagai PENDING. Lewat menu ⋮ → Approval: Approved = produk bagus (Good Stock POS), Reject = produk rusak (Bad Stock POS).</p>
    </Modal>
  );
}
