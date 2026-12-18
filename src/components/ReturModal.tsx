'use client';

import { useState } from 'react';
import { PlusCircle, Trash2 } from 'lucide-react';
import { Field, Modal, ModalButtons, PosStatusBadge } from './ui';
import ItemSelect from './ItemSelect';
import { useUser } from './UserContext';
import { api, alertErr, toastOk } from '@/lib/client';
import { CAN } from '@/lib/access';
import { todayInput } from '@/lib/format';
import type { ItemType, PesananRetur, Rts, StockOption } from '@/lib/types';

type Baris = { itemType: ItemType; productId: number; nama: string; qty: number; good: string; bad: string };
const angkaIsi = (v: string) => (v === '' ? 0 : Number(v));
const bulat = (n: number) => Number.isInteger(n) && n >= 0;

/**
 * Isi good/bad satu paket: retur baru dari scan (`order`), atau approval Leader atas input Packer (`retur`).
 * Tidak ada kolom yang otomatis fokus, supaya tembakan scanner berikutnya tidak mengisi angka.
 */
export function ReturModal({ order, retur, onClose, onDone }: { order?: PesananRetur; retur?: Rts; onClose: () => void; onDone: () => void }) {
  const user = useUser();
  const [baris, setBaris] = useState<Baris[]>(() =>
    retur
      ? retur.items.map((i) => ({ itemType: i.itemType, productId: i.productId, nama: i.productName, qty: i.qty, good: String(i.qtyGood), bad: String(i.qtyBad) }))
      : (order?.items ?? []).map((i) => ({ itemType: i.itemType, productId: i.productId, nama: i.productName, qty: i.qty, good: '', bad: '' })),
  );
  const [ket, setKet] = useState('');
  const [saving, setSaving] = useState(false);

  const ubah = (n: number, isi: Partial<Baris>) => setBaris((b) => b.map((x, i) => (i === n ? { ...x, ...isi } : x)));
  const total = (b: Baris) => angkaIsi(b.good) + angkaIsi(b.bad);
  const salah = baris.some((b) => !bulat(angkaIsi(b.good)) || !bulat(angkaIsi(b.bad)) || total(b) > b.qty);
  const kurang = baris.some((b) => total(b) < b.qty);
  const kosong = baris.every((b) => total(b) === 0);
  const wajibKet = kurang && !kosong && !retur?.keterangan;

  const submit = async () => {
    setSaving(true);
    const items = baris.map((b) => ({ itemType: b.itemType, productId: b.productId, good: angkaIsi(b.good), bad: angkaIsi(b.bad) }));
    try {
      const r = retur
        ? await api(`/api/rts/${retur.id}`, { method: 'PATCH', json: { items, catatan: ket } })
        : await api('/api/rts', { method: 'POST', json: { metode: 'SCAN', source: order!.source, posOrderId: order!.posOrderId, items, keterangan: ket } });
      toastOk(r.message);
      onDone();
    } catch (err) {
      alertErr(err);
    } finally {
      setSaving(false);
    }
  };

  const langsung = CAN.approveRts(user.role);
  return (
    <Modal
      open
      size="lg"
      title={retur ? `Approve Retur ${retur.kode}` : 'Konfirmasi Produk Retur'}
      onClose={onClose}
      footer={<ModalButtons onCancel={onClose} onOk={submit} okLabel={retur ? 'Approve' : 'Simpan'} busy={saving} disabled={salah || kosong || (wajibKet && !ket.trim())} />}
    >
      <InfoPaket kode={order?.orderCode ?? retur?.orderCode} resi={order?.noResi ?? retur?.noResi} nama={order?.customerName ?? retur?.customerName} kurir={order?.courierName ?? retur?.courierName} status={order?.posStatus} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => setBaris((b) => b.map((x) => ({ ...x, good: String(x.qty), bad: '0' })))}>Semua good</button>
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => setBaris((b) => b.map((x) => ({ ...x, good: '0', bad: String(x.qty) })))}>Semua bad</button>
      </div>
      <div className="overflow-x-auto">
        <table className="data-table">
          <thead><tr><th>Produk</th><th className="!text-right">Isi paket</th><th style={{ width: 120 }}>Good</th><th style={{ width: 120 }}>Bad</th></tr></thead>
          <tbody>
            {baris.map((b, n) => (
              <tr key={`${b.itemType}:${b.productId}`}>
                <td className="wrap font-semibold">
                  {b.itemType === 'gift' && <span className="badge badge--gift mr-2">HADIAH</span>}{b.nama}
                  {total(b) > b.qty && <span className="block text-xs text-red-600" role="alert">Good + bad {total(b)}, lebih dari isi paket.</span>}
                </td>
                <td className="!text-right font-bold">{b.qty}</td>
                <td><input type="number" min={0} max={b.qty} className="form-input" aria-label={`Good ${b.nama}`} value={b.good} onChange={(e) => ubah(n, { good: e.target.value })} /></td>
                <td><input type="number" min={0} max={b.qty} className="form-input" aria-label={`Bad ${b.nama}`} value={b.bad} onChange={(e) => ubah(n, { bad: e.target.value })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!!order?.tanpaStok.length && <p className="m-0 text-xs font-bold text-amber-700">Tidak terdaftar di master POS, stoknya tidak ikut berubah: {order.tanpaStok.join(', ')}</p>}
      {order?.stokUtuh && <p className="m-0 text-xs font-bold text-amber-700">Pesanan marketplace ini di-upload sebagai data saja, jadi stoknya tidak pernah dipotong POS. Kalau retur ini disimpan, stoknya bertambah.</p>}
      {retur?.keterangan && <p className="m-0 text-sm">Keterangan {retur.createdBy.name}: {retur.keterangan}</p>}
      <Field label={wajibKet ? 'Keterangan * :' : retur ? 'Catatan (opsional) :' : 'Keterangan (opsional) :'} hint={wajibKet ? 'Jumlahnya kurang dari isi paket. Tulis alasannya.' : undefined}>
        <input className="form-input" maxLength={500} value={ket} onChange={(e) => setKet(e.target.value)} />
      </Field>
      <p className="m-0 text-xs text-[var(--text-muted)]">
        {!langsung
          ? 'Tersimpan sebagai PENDING. Stok dan status pesanan berubah setelah Leader approve.'
          : `Stok langsung bertambah${(order ?? retur)?.orderCode && order?.posStatus !== 'rts' ? ' dan status pesanan di POS menjadi RTS' : ''}. Tidak bisa dibatalkan dari sini.`}
      </p>
    </Modal>
  );
}

function InfoPaket({ kode, resi, nama, kurir, status }: { kode?: string | null; resi?: string | null; nama?: string | null; kurir?: string | null; status?: string }) {
  return (
    <div className="text-sm text-[var(--text-soft)]">
      <p className="m-0 flex flex-wrap items-center gap-2"><b className="font-mono text-base text-[var(--text)]">{kode ?? 'Input manual'}</b>{status && <PosStatusBadge status={status} prefix="POS: " />}</p>
      <p className="m-0 mt-1">{[nama, kurir].filter(Boolean).join(' · ')}{nama || kurir ? ' · ' : ''}Resi <span className="font-mono">{resi ?? '-'}</span></p>
    </div>
  );
}

type BarisManual = { n: number; itemKey: string; qty: string; kondisi: 'good' | 'bad' };

/** Retur yang resinya tidak ada di POS: hanya menambah stok, tidak ada pesanan yang berubah. */
export function ReturManualModal({ resiAwal, options, onClose, onDone }: { resiAwal: string; options: StockOption[]; onClose: () => void; onDone: () => void }) {
  const user = useUser();
  const [resi, setResi] = useState(resiAwal);
  const [tanggal, setTanggal] = useState(todayInput());
  const [baris, setBaris] = useState<BarisManual[]>([{ n: 0, itemKey: '', qty: '', kondisi: 'good' }]);
  const [ket, setKet] = useState('');
  const [saving, setSaving] = useState(false);

  const ubah = (n: number, isi: Partial<BarisManual>) => setBaris((b) => b.map((x) => (x.n === n ? { ...x, ...isi } : x)));
  const siap = !!resi.trim() && !!tanggal && baris.every((b) => b.itemKey && Number.isInteger(Number(b.qty)) && Number(b.qty) > 0);

  const submit = async () => {
    setSaving(true);
    try {
      const items = baris.map((b) => {
        const [itemType, id] = b.itemKey.split(':');
        return { itemType, productId: Number(id), [b.kondisi]: Number(b.qty) };
      });
      toastOk((await api('/api/rts', { method: 'POST', json: { metode: 'MANUAL', noResi: resi, tanggal, items, keterangan: ket } })).message);
      onDone();
    } catch (err) {
      alertErr(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open size="lg" title="Tambah Retur Manual" onClose={onClose} footer={<ModalButtons onCancel={onClose} onOk={submit} busy={saving} disabled={!siap} />}>
      <p className="m-0 text-sm text-[var(--text-soft)]">Hanya untuk resi yang tidak ditemukan saat di-scan. Status pesanan di POS tidak ikut berubah.</p>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="No. AWB retur :"><input className="form-input font-mono" maxLength={100} value={resi} onChange={(e) => setResi(e.target.value)} /></Field>
        <Field label="Tanggal input RTS :"><input type="date" className="form-input" max={todayInput()} value={tanggal} onChange={(e) => setTanggal(e.target.value)} /></Field>
      </div>
      {baris.map((b) => (
        <div key={b.n} className="flex flex-wrap items-end gap-2">
          <div className="flex-1" style={{ minWidth: 220 }}>
            <Field label="Produk / Hadiah :"><ItemSelect options={options} value={b.itemKey} onChange={(v) => ubah(b.n, { itemKey: v })} emptyLabel="Pilih produk atau hadiah" showSku /></Field>
          </div>
          <div style={{ width: 100 }}><Field label="Qty :"><input type="number" min={1} className="form-input" value={b.qty} onChange={(e) => ubah(b.n, { qty: e.target.value })} /></Field></div>
          <div style={{ width: 120 }}>
            <Field label="Status :">
              <select className="form-input" value={b.kondisi} onChange={(e) => ubah(b.n, { kondisi: e.target.value as BarisManual['kondisi'] })}>
                <option value="good">Good</option>
                <option value="bad">Bad</option>
              </select>
            </Field>
          </div>
          {baris.length > 1 && <button type="button" className="kebab mb-1" aria-label="Hapus baris" title="Hapus baris" onClick={() => setBaris((x) => x.filter((y) => y.n !== b.n))}><Trash2 size={15} /></button>}
        </div>
      ))}
      <button type="button" className="btn btn--secondary btn--sm justify-self-start" onClick={() => setBaris((b) => [...b, { n: Math.max(...b.map((x) => x.n)) + 1, itemKey: '', qty: '', kondisi: 'good' }])}>
        <PlusCircle size={15} /> Tambah barang
      </button>
      <Field label="Keterangan (opsional) :"><input className="form-input" maxLength={500} value={ket} onChange={(e) => setKet(e.target.value)} /></Field>
      <p className="m-0 text-xs text-[var(--text-muted)]">{CAN.approveRts(user.role) ? 'Stok langsung bertambah. Tidak bisa dibatalkan dari sini.' : 'Tersimpan sebagai PENDING. Stok bertambah setelah Leader approve.'}</p>
    </Modal>
  );
}
