'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { CheckSquare, FileDown, OctagonX, PlusCircle, ScanLine, Trash2 } from 'lucide-react';
import { ActionBar, Cells, Chip, Empty, Field, FilterButton, Kebab, type KebabItem, Loading, TabLabel } from '@/components/ui';
import ItemSelect from '@/components/ItemSelect';
import { ReturManualModal, ReturModal } from '@/components/ReturModal';
import { useUser } from '@/components/UserContext';
import { api, alertErr, confirmBox, downloadFile, toastOk } from '@/lib/client';
import { CAN } from '@/lib/access';
import { angka, tgl, tglJam } from '@/lib/format';
import type { HasilCekRetur, PesananRetur, Rts, StockOption } from '@/lib/types';

export default function InboundRtsWrapper() {
  return (
    <Suspense fallback={<Loading />}>
      <InboundRtsPage />
    </Suspense>
  );
}

type Buka = { jenis: 'SCAN'; order: PesananRetur } | { jenis: 'MANUAL'; resi: string } | { jenis: 'APPROVE'; retur: Rts } | null;

function InboundRtsPage() {
  const user = useUser();
  const sp = useSearchParams();
  const bolehInput = CAN.inputRts(user);
  const [rows, setRows] = useState<Rts[] | null>(null);
  const [options, setOptions] = useState<StockOption[]>([]);
  const [status, setStatus] = useState(sp.get('status') ?? '');
  const [itemKey, setItemKey] = useState('');
  const [q, setQ] = useState('');
  const [dari, setDari] = useState('');
  const [sampai, setSampai] = useState('');
  const [kode, setKode] = useState('');
  const [mencari, setMencari] = useState(false);
  const [mengekspor, setMengekspor] = useState(false);
  const [hasil, setHasil] = useState<HasilCekRetur | null>(null);
  const [buka, setBuka] = useState<Buka>(null);
  const input = useRef<HTMLInputElement>(null);

  const filter = useCallback(() => {
    const p = new URLSearchParams();
    if (status) p.set('status', status);
    if (dari) p.set('dari', dari);
    if (sampai) p.set('sampai', sampai);
    if (q.trim()) p.set('q', q.trim());
    if (itemKey) {
      const [it, id] = itemKey.split(':');
      p.set('itemType', it);
      p.set('productId', id);
    }
    return p;
  }, [status, itemKey, q, dari, sampai]);

  const load = useCallback(async () => {
    try {
      setRows((await api<Rts[]>(`/api/rts?${filter()}`)).data);
    } catch (err) {
      alertErr(err);
    }
  }, [filter]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    api<StockOption[]>('/api/rts/barang').then((r) => setOptions(r.data)).catch(() => {});
  }, []);

  // Alat scan mengetik seperti keyboard: ketikan di luar kolom isian diarahkan ke kolom scan, kecuali form sedang terbuka.
  useEffect(() => {
    if (!bolehInput) return;
    const keKolom = (e: KeyboardEvent) => {
      if (e.key.length !== 1 || e.ctrlKey || e.altKey || e.metaKey || document.querySelector('.modal, .swal2-container')) return;
      if (!document.activeElement?.matches('input, select, textarea')) input.current?.focus();
    };
    document.addEventListener('keydown', keKolom, true);
    return () => document.removeEventListener('keydown', keKolom, true);
  }, [bolehInput]);

  const cari = async (e: React.FormEvent) => {
    e.preventDefault();
    const k = kode.trim();
    setKode('');
    if (!k || mencari) return;
    setMencari(true);
    setHasil(null);
    try {
      const h = (await api<HasilCekRetur>(`/api/rts/cek?kode=${encodeURIComponent(k)}`)).data;
      if (h.hasil === 'OK' && h.order) {
        input.current?.blur(); // tembakan berikutnya tidak masuk ke kolom di belakang form
        setBuka({ jenis: 'SCAN', order: h.order });
      } else setHasil(h);
    } catch (err) {
      alertErr(err);
    } finally {
      setMencari(false);
    }
  };

  const tutup = useCallback(() => {
    setBuka(null);
    input.current?.focus();
  }, []);
  const selesai = () => {
    setHasil(null);
    tutup();
    void load();
  };

  // Filter yang sama dipakai daftar di layar dan Export Excel
  const eksport = async () => {
    setMengekspor(true);
    try {
      await downloadFile(`/api/rts/export?${filter()}`, 'inbound-rts.xlsx');
    } catch (err) {
      alertErr(err);
    } finally {
      setMengekspor(false);
    }
  };

  const hapus = async (r: Rts) => {
    if (!(await confirmBox(`Hapus ${r.kode}?`, 'Stok belum berubah. Paketnya bisa di-scan lagi.', 'Ya, hapus'))) return;
    try {
      toastOk((await api(`/api/rts/${r.id}`, { method: 'DELETE' })).message);
    } catch (err) {
      alertErr(err);
    }
    void load();
  };

  const menu = (r: Rts): KebabItem[] => {
    if (r.status !== 'PENDING') return [];
    const leader = CAN.approveRts(user);
    return [
      ...(leader ? [{ label: 'Approve', icon: <CheckSquare size={16} />, onClick: () => setBuka({ jenis: 'APPROVE', retur: r }) }] : []),
      ...(leader || r.createdBy.id === user.id ? [{ label: 'Hapus', icon: <Trash2 size={16} />, onClick: () => hapus(r), danger: true }] : []),
    ];
  };

  return (
    <div>
      <ActionBar
        left={<TabLabel>Inbound RTS</TabLabel>}
        right={
          <>
            <button type="button" className="btn btn--secondary" onClick={eksport} disabled={mengekspor || !rows?.length}><FileDown size={16} /> {mengekspor ? 'Menyiapkan...' : 'Export Excel'}</button>
            <FilterButton active={(status ? 1 : 0) + (itemKey ? 1 : 0) + (dari || sampai ? 1 : 0) + (q ? 1 : 0)} onReset={() => { setStatus(''); setItemKey(''); setQ(''); setDari(''); setSampai(''); }}>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Tanggal RTS dari"><input type="date" className="form-input" max={sampai || undefined} value={dari} onChange={(e) => setDari(e.target.value)} /></Field>
                <Field label="Sampai"><input type="date" className="form-input" min={dari || undefined} value={sampai} onChange={(e) => setSampai(e.target.value)} /></Field>
              </div>
              <Field label="Cari"><input className="form-input" placeholder="No. resi / Order ID / penerima" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
              <Field label="Produk / Hadiah">
                <ItemSelect options={options} value={itemKey} onChange={setItemKey} emptyLabel="Semua produk & hadiah" />
              </Field>
              <Field label="Status">
                <select className="form-input" value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="">Semua status</option>
                  <option value="PENDING">Pending</option>
                  <option value="APPROVED">Approved</option>
                </select>
              </Field>
            </FilterButton>
          </>
        }
      />

      {bolehInput && (
        <form onSubmit={cari} className="mcard p-4 mb-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <label className="flex items-center gap-2 text-sm font-extrabold text-[#3b0764]" htmlFor="kolom-scan-retur">
              <ScanLine size={18} /> Scan barcode resi retur {mencari && <span className="text-xs font-semibold text-[var(--text-muted)]">mencari…</span>}
            </label>
            <button type="button" className="btn btn--soft btn--sm" onClick={() => setBuka({ jenis: 'MANUAL', resi: '' })}>Tambah Retur Manual <PlusCircle size={16} fill="#3b0764" color="#fff" /></button>
          </div>
          <input
            id="kolom-scan-retur"
            ref={input}
            className="form-input font-mono"
            style={{ height: 56, fontSize: 22 }}
            value={kode}
            onChange={(e) => setKode(e.target.value)}
            placeholder="Siap di-scan…"
            autoFocus
            autoComplete="off"
            spellCheck={false}
          />
        </form>
      )}

      {hasil && (
        <div className="rounded-2xl border-2 p-5 mb-4 bg-red-50 border-red-400 text-red-800" role="status" data-hasil={hasil.hasil}>
          <div className="flex flex-wrap items-center gap-3">
            <OctagonX size={32} strokeWidth={2.4} />
            <b className="text-xl font-extrabold">{hasil.hasil === 'TIDAK_DITEMUKAN' ? 'RESI TIDAK DITEMUKAN' : 'TIDAK BISA DIRETUR'}</b>
            <span className="font-mono text-xl font-bold break-all">{hasil.kode}</span>
          </div>
          <p className="m-0 mt-2 text-base font-bold">{hasil.pesan}</p>
          {hasil.hasil === 'TIDAK_DITEMUKAN' && <button className="btn btn--primary btn--sm mt-3" onClick={() => setBuka({ jenis: 'MANUAL', resi: hasil.kode })}>Isi manual</button>}
        </div>
      )}

      {!rows ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty text={status || itemKey || q || dari || sampai ? 'Tidak ada retur yang cocok dengan filter.' : 'Belum ada retur.'} />
      ) : (
        <div className="grid gap-4">
          {rows.map((r) => (
            <div key={r.id} className="mcard">
              <div className="mcard__head">
                <h3 className="mcard__title"><span className="font-mono">{r.orderCode ?? r.noResi}</span>{r.customerName ? ` · ${r.customerName}` : ''}</h3>
                <div className="flex items-center gap-2">
                  {r.metode === 'MANUAL' && <span className="badge badge--purple">MANUAL</span>}
                  <Chip status={r.status} />
                  <Kebab items={menu(r)} />
                </div>
              </div>
              <div className="mcard__body">
                <Cells
                  cells={[
                    { label: 'ID Retur', value: <span className="font-mono">{r.kode}</span> },
                    { label: 'No. Resi', value: <span className="font-mono break-all">{r.noResi ?? '-'}</span> },
                    { label: 'Ekspedisi', value: r.courierName ?? '-' },
                    { label: 'Tanggal RTS', value: tgl(r.tanggal) },
                    { label: 'Di-input oleh', value: <>{r.createdBy.name}<span className="block">{tglJam(r.createdAt)}</span></> },
                    { label: 'Disetujui oleh', value: r.confirmedBy ? <>{r.confirmedBy.name}<span className="block">{tglJam(r.confirmedAt)}</span></> : 'Menunggu Leader' },
                  ]}
                />
                <ul className="m-0 mt-3 p-0 list-none grid gap-1">
                  {r.items.map((i) => (
                    <li key={i.id} className="text-sm flex flex-wrap items-center gap-x-3 gap-y-1">
                      <b>{i.qty}× {i.productName}</b>{i.itemType === 'gift' && <span className="badge badge--gift">HADIAH</span>}
                      <span className="text-emerald-700 font-bold">Good {angka(i.qtyGood)}</span>
                      <span className={i.qtyBad ? 'text-red-600 font-bold' : 'text-[var(--text-muted)]'}>Bad {angka(i.qtyBad)}</span>
                      {i.qtyGood + i.qtyBad < i.qty && <span className="text-amber-700 font-bold">Kurang {angka(i.qty - i.qtyGood - i.qtyBad)}</span>}
                    </li>
                  ))}
                </ul>
                {(r.keterangan || r.catatanWh) && (
                  <p className="m-0 mt-2 text-xs text-[var(--text-soft)] flex flex-wrap gap-x-6 gap-y-1">
                    {r.keterangan && <span>Keterangan: {r.keterangan}</span>}
                    {r.catatanWh && <span>Catatan Leader: {r.catatanWh}</span>}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {buka?.jenis === 'SCAN' && <ReturModal key={buka.order.orderCode} order={buka.order} onClose={tutup} onDone={selesai} />}
      {buka?.jenis === 'APPROVE' && <ReturModal key={buka.retur.id} retur={buka.retur} onClose={tutup} onDone={selesai} />}
      {buka?.jenis === 'MANUAL' && <ReturManualModal key={buka.resi} resiAwal={buka.resi} options={options} onClose={tutup} onDone={selesai} />}
    </div>
  );
}
