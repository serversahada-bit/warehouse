'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Swal from 'sweetalert2';
import { ChevronDown, ChevronRight, FileArchive, FileDown, FileSpreadsheet, Download, Pencil, Printer } from 'lucide-react';
import { ActionBar, Loading, Empty, TabLabel } from '@/components/ui';
import OrderTable from '@/components/orders/OrderTable';
import OrderDetailModal from '@/components/orders/OrderDetailModal';
import BulkActions from '@/components/orders/BulkActions';
import { printPdf, printResi } from '@/components/orders/printFlow';
import { downloadResiGabungan } from '@/components/orders/resiGabungan';
import { useUser } from '@/components/UserContext';
import { api, alertErr, bacaPilihan, downloadFile, downloadPost, toastOk } from '@/lib/client';
import { tgl, tglJam } from '@/lib/format';
import { KETERANGAN_BATCH_MAKS, SUMBER_BATCH_LABEL, type Batch, type StagedOrder, type Warehouse } from '@/lib/types';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Semua pesanan satu batch di gudang yang dicentang (API membatasi 200 per halaman). */
async function pesananBatch(batchId: number, gudang: number[]): Promise<StagedOrder[]> {
  const rows: StagedOrder[] = [];
  for (let page = 1; ; page++) {
    const { data } = await api<{ rows: StagedOrder[]; total: number }>(`/api/staged?batchId=${batchId}&gudang=${gudang.join(',')}&size=200&page=${page}`);
    rows.push(...data.rows);
    if (!data.rows.length || rows.length >= data.total) return rows;
  }
}

export default function BatchHistoryPage() {
  const [tanggal, setTanggal] = useState(''); // YYYY-MM-DD, kosong = semua tanggal
  const storageKey = `gw_batch_gudang_${useUser().id}`;
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [dicentang, setDicentang] = useState<number[] | null>(null); // null = daftar gudang belum dimuat
  const [batches, setBatches] = useState<Batch[] | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [orders, setOrders] = useState<StagedOrder[] | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [detail, setDetail] = useState<number | null>(null);
  const [mencetak, setMencetak] = useState<number | null>(null); // batch yang PDF-nya sedang diambil

  // Kosong = semua gudang dicentang, jadi pesanan yang gudangnya sudah dihapus di POS pun tetap terlihat
  const gudang = useMemo(() => (dicentang && dicentang.length < warehouses.length ? dicentang : []), [dicentang, warehouses]);

  useEffect(() => {
    api<{ warehouses: Warehouse[] }>('/api/config')
      .then(({ data }) => {
        setWarehouses(data.warehouses);
        setDicentang(bacaPilihan(storageKey, data.warehouses) ?? data.warehouses.map((w) => w.id));
      })
      .catch(alertErr);
  }, [storageKey]);

  const permintaan = useRef(0);
  const loadBatches = useCallback(() => {
    if (!dicentang?.length) return;
    const ke = ++permintaan.current; // jawaban untuk tanggal / gudang yang sudah diganti diabaikan
    api<Batch[]>(`/api/batches?tanggal=${tanggal}&gudang=${gudang.join(',')}`)
      .then((r) => ke === permintaan.current && setBatches(r.data))
      .catch(alertErr);
  }, [tanggal, gudang, dicentang]);

  const muatPesanan = useRef(0);
  const loadOrders = useCallback(async (batchId: number) => {
    const ke = ++muatPesanan.current;
    try {
      const rows = await pesananBatch(batchId, gudang);
      if (ke === muatPesanan.current) setOrders(rows);
    } catch (err) {
      alertErr(err);
    }
  }, [gudang]);

  useEffect(() => {
    loadBatches();
  }, [loadBatches]);

  const tutupSemua = () => {
    setBatches(null);
    setOpenId(null);
    setOrders(null);
    setSelected(new Set());
  };
  const pilihTanggal = (v: string) => {
    setTanggal(v);
    tutupSemua();
  };
  const centang = (id: number, checked: boolean) => {
    const next = warehouses.map((w) => w.id).filter((x) => (x === id ? checked : dicentang?.includes(x)));
    setDicentang(next);
    localStorage.setItem(storageKey, JSON.stringify(next));
    tutupSemua();
  };
  /** Unduh / cetak label internal hanya untuk gudang yang dicentang. */
  const urlLabel = (b: Batch) => `/api/label/${b.id}${b.sebagian ? `?gudang=${gudang.join(',')}` : ''}`;

  const toggle = (b: Batch) => {
    setSelected(new Set());
    if (openId === b.id) {
      setOpenId(null);
      setOrders(null);
    } else {
      setOpenId(b.id);
      setOrders(null);
      void loadOrders(b.id);
    }
  };

  const refresh = () => {
    loadBatches();
    if (openId) void loadOrders(openId);
  };

  /** Cetak semua label satu batch memakai PDF yang tersimpan. Tidak dicatat sebagai cetak resi, hanya sebagai Last Print batch. */
  const printLabel = async (b: Batch) => {
    setMencetak(b.id);
    try {
      const res = await fetch(urlLabel(b), { cache: 'no-store' });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.message || 'Gagal mengambil PDF label.');
      const url = URL.createObjectURL(await res.blob());
      printPdf(url);
      setTimeout(() => URL.revokeObjectURL(url), 10 * 60000); // dialog cetak masih membaca PDF-nya selama terbuka
      await api(`/api/batches/${b.id}`, { method: 'POST' });
      loadBatches();
    } catch (err) {
      alertErr(err);
    } finally {
      setMencetak(null);
    }
  };

  /** Satu PDF siap cetak: resi + daftar SKU & qty. Tidak dicatat sebagai cetak. */
  const downloadGabungan = async (b: Batch) => {
    setMencetak(b.id);
    await downloadResiGabungan({ filter: { batchId: b.id, gudang } });
    setMencetak(null);
  };

  const printBatch = async (b: Batch) => {
    try {
      await printResi((await pesananBatch(b.id, gudang)).map((o) => o.id), refresh, b.id);
    } catch (err) {
      alertErr(err);
    }
  };

  const ubahKeterangan = async (b: Batch) => {
    const r = await Swal.fire({
      title: `Keterangan ${b.kode}`,
      input: 'textarea', inputValue: b.keterangan ?? '', inputPlaceholder: 'Tulis keterangan batch ini (kosongkan untuk menghapus)',
      inputAttributes: { maxlength: String(KETERANGAN_BATCH_MAKS) },
      html: b.keteranganBy ? `<span style="font-size:12px">Terakhir diubah oleh <b>${esc(b.keteranganBy)}</b>, ${tglJam(b.keteranganAt)}</span>` : undefined,
      showCancelButton: true, confirmButtonText: 'Simpan', cancelButtonText: 'Batal', confirmButtonColor: '#4c1d95', reverseButtons: true,
    });
    if (!r.isConfirmed || (r.value ?? '').trim() === (b.keterangan ?? '')) return;
    try {
      toastOk((await api(`/api/batches/${b.id}`, { method: 'PATCH', json: { keterangan: r.value ?? '' } })).message);
      loadBatches();
    } catch (err) {
      alertErr(err);
    }
  };

  return (
    <div>
      <ActionBar
        left={<TabLabel>Batch History</TabLabel>}
        right={
          <>
            <label className="flex items-center gap-2 text-sm font-bold text-[#3b0764]">
              Tanggal batch
              <input type="date" className="form-input" style={{ width: 170 }} value={tanggal} onChange={(e) => e.target.value !== tanggal && pilihTanggal(e.target.value)} />
            </label>
            {tanggal && <button className="btn btn--cancel btn--sm" onClick={() => pilihTanggal('')}>Semua tanggal</button>}
          </>
        }
      />
      <p className="m-0 mb-4 text-sm text-[var(--text-soft)]">Setiap klik Upload Resi atau Generate Label tercatat sebagai satu batch, berisi pesanan yang berhasil diproses. Printed / Unprinted menghitung cetak resi, sama dengan Data All.</p>
      {warehouses.length > 0 && (
        <fieldset className="mcard p-4 mb-4">
          <legend className="sr-only">Gudang yang ditampilkan</legend>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span className="text-sm font-extrabold text-[#3b0764]">Gudang:</span>
            {warehouses.map((w) => (
              <label key={w.id} className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
                <input type="checkbox" className="w-4 h-4 accent-[#6d28d9] cursor-pointer" checked={dicentang?.includes(w.id) ?? false} onChange={(e) => centang(w.id, e.target.checked)} />
                {w.name}
              </label>
            ))}
          </div>
          <p className="m-0 mt-2 text-xs text-[var(--text-muted)]">
            Jumlah pesanan, Export, Download, dan Print hanya untuk gudang yang dicentang. Untuk menyerahkan resi ke tim gudang lain, centang gudang itu saja lalu klik Download PDF Gabungan (resi + SKU &amp; qty).
          </p>
        </fieldset>
      )}
      {dicentang?.length === 0 ? (
        <Empty text="Centang minimal satu gudang untuk menampilkan batch." />
      ) : !batches ? (
        <Loading />
      ) : batches.length === 0 ? (
        <Empty text={tanggal || gudang.length ? `Tidak ada batch${tanggal ? ` pada tanggal ${tgl(tanggal)}` : ''}${gudang.length ? ' untuk gudang yang dicentang' : ''}.` : 'Belum ada batch. Upload resi atau buat label dulu di halaman Generate Order.'} />
      ) : (
        <div className="mcard overflow-x-auto">
          <table className="data-table otable">
            <thead>
              <tr>
                <th></th><th>Batch ID</th><th>Tanggal Batch</th><th>Jenis</th><th>Gudang</th>
                <th className="num">Pesanan</th><th className="num">Printed</th><th className="num">Unprinted</th><th>Last Print</th><th>Keterangan</th><th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {batches.map((b) => (
                <Fragment key={b.id}>
                  <tr className={openId === b.id ? 'sel' : ''}>
                    <td>
                      <button className="kebab" onClick={() => toggle(b)} aria-label="Detail batch">
                        {openId === b.id ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                      </button>
                    </td>
                    <td className="font-mono font-bold">{b.kode}</td>
                    <td className="text-xs">{tglJam(b.createdAt)}<span className="block text-[var(--text-muted)]">oleh {b.createdBy}</span></td>
                    <td><span className={`badge ${b.sumber === 'RESI' ? 'badge--approved' : 'badge--purple'}`}>{SUMBER_BATCH_LABEL[b.sumber]}</span><span className="block mt-1 text-[10px] text-[var(--text-muted)]">{b.jenis.map((j) => (j === 'MARKETPLACE' ? 'Marketplace' : 'Soscom')).join(' + ')}</span></td>
                    <td className="text-xs" style={{ whiteSpace: 'normal' }}>{b.gudang.map((g) => <span key={g.nama} className="block">{g.nama} ({g.jumlah})</span>)}</td>
                    <td className="num font-bold">{b.total}</td>
                    <td className="num text-blue-700 font-bold">{b.sumber === 'RESI' ? b.printed : '-'}</td>
                    <td className="num">{b.sumber === 'RESI' ? b.unprinted : '-'}</td>
                    <td className="text-xs">
                      {b.lastPrintAt ? <>{tglJam(b.lastPrintAt)}<span className="block text-[var(--text-muted)]">oleh {b.lastPrintBy ?? '-'}</span></> : <span className="text-[var(--text-muted)]">Belum pernah</span>}
                    </td>
                    <td className="text-xs" style={{ whiteSpace: 'normal', minWidth: 160, maxWidth: 260 }}>
                      <button className="flex items-start gap-1.5 text-left cursor-pointer w-full" title="Ubah keterangan" onClick={() => ubahKeterangan(b)}>
                        <Pencil size={13} className="mt-0.5 shrink-0 text-[#6d28d9]" />
                        {b.keterangan ? (
                          <span>
                            <span className="whitespace-pre-line break-words">{b.keterangan}</span>
                            <span className="block mt-0.5 text-[10px] text-[var(--text-muted)]">{b.keteranganBy}, {tglJam(b.keteranganAt)}</span>
                          </span>
                        ) : <span className="text-[var(--text-muted)]">Tambah</span>}
                      </button>
                    </td>
                    <td>
                      <div className="flex gap-1">
                        <button className="btn btn--secondary btn--sm" onClick={() => toggle(b)}>Detail</button>
                        <button className="kebab" title="Export Excel" onClick={() => downloadPost('/api/staged/export', { filter: { batchId: b.id, gudang } }, `batch-${b.kode}.xlsx`).catch(alertErr)}><FileSpreadsheet size={16} /></button>
                        {b.sumber === 'RESI' && <button className="kebab" title="Download PDF Gabungan (resi + SKU & qty, siap cetak)" disabled={mencetak !== null} onClick={() => downloadGabungan(b)}><FileDown size={16} /></button>}
                        {b.sumber === 'RESI' && <button className="kebab" title="Download Resi asli per pesanan (ZIP)" onClick={() => downloadPost('/api/resi/download', { batchId: b.id, filter: { gudang } }, `resi-${b.kode}.zip`).catch(alertErr)}><FileArchive size={16} /></button>}
                        {b.sumber === 'LABEL' && <button className="kebab" title="Download Label (PDF)" onClick={() => downloadFile(urlLabel(b), `label-${b.kode}.pdf`).catch(alertErr)}><Download size={16} /></button>}
                        {b.sumber === 'RESI' && <button className="kebab" title="Print Resi batch" onClick={() => printBatch(b)}><Printer size={16} /></button>}
                        {b.sumber === 'LABEL' && <button className="kebab" title="Print Label batch" disabled={mencetak !== null} onClick={() => printLabel(b)}><Printer size={16} /></button>}
                      </div>
                    </td>
                  </tr>
                  {openId === b.id && (
                    <tr>
                      <td colSpan={11}className="!bg-[#fbf9fe]" style={{ whiteSpace: 'normal' }}>
                        {!orders ? <Loading /> : (
                          <div className="py-2">
                            <BulkActions
                              selected={[...selected]}
                              filter={{ batchId: b.id, gudang }}
                              total={orders.length}
                              tanpaResi={b.sumber === 'LABEL'}
                              onPrinted={refresh}
                              onClear={() => setSelected(new Set())}
                            />
                            <OrderTable
                              rows={orders}
                              showBatch={false}
                              selected={selected}
                              onSelect={(ids, on) => setSelected((s) => { const n = new Set(s); ids.forEach((i) => (on ? n.add(i) : n.delete(i))); return n; })}
                              onDetail={setDetail}
                              onChanged={refresh}
                            />
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <OrderDetailModal id={detail} onClose={() => setDetail(null)} onChanged={refresh} />
    </div>
  );
}
