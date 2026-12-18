'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { RefreshCw, FileDown, FileUp, ChevronDown, ChevronRight, Tags } from 'lucide-react';
import { ActionBar, FilterButton, Field, Loading, Empty, Chip, POS_STATUS_BADGE } from '@/components/ui';
import OrderTable from '@/components/orders/OrderTable';
import OrderDetailModal from '@/components/orders/OrderDetailModal';
import UploadResiModal from '@/components/orders/UploadResiModal';
import LabelGeneratorModal from '@/components/orders/LabelGeneratorModal';
import Pager from '@/components/orders/Pager';
import { downloadResiGabungan } from '@/components/orders/resiGabungan';
import { api, alertErr, bacaPilihan, confirmBox, pilihBox, toastOk } from '@/lib/client';
import { tglJam } from '@/lib/format';
import { useUser } from '@/components/UserContext';
import { isJenis, MARKETPLACE, type Jenis, type LabelOrder, type ResiUploadRow, type StagedOrder, type StagedSummary, type Warehouse } from '@/lib/types';

type ListData = { rows: StagedOrder[]; total: number; page: number; size: number; summary: StagedSummary };
// Status POS yang tampil dari awal. Soscom: hanya Ready To Ship (resi terpasang, siap diproses gudang). Marketplace: masuk POS sebagai
// Processing dan baru Ready To Ship setelah resinya matched di sini, jadi keduanya ('aktif').
const STATUS_AWAL: Record<Jenis, string> = { SOSCOM: 'ready_to_ship', MARKETPLACE: 'aktif' };
const LABEL_AKTIF = 'Processing & Ready To Ship';
const filterAwal = (jenis: Jenis) => ({ q: '', posStatus: STATUS_AWAL[jenis], matchStatus: '', syncStatus: '', printStatus: '' });
type Filter = ReturnType<typeof filterAwal>;
type Proses = 'BELUM' | 'SUDAH'; // SUDAH = resinya matched atau label internalnya sudah dibuat
const namaStatus = (s: string) => (s === 'aktif' ? LABEL_AKTIF : POS_STATUS_BADGE[s]?.label ?? s);
const POS_STATUS_OPTIONS = ['aktif', 'ready_to_ship', 'processing', 'pending', 'shipped', 'completed', 'cancelled', 'rts', 'problem'];

export default function GenerateOrderWrapper() {
  return (
    <Suspense fallback={<Loading />}>
      <GenerateOrderPage />
    </Suspense>
  );
}

function GenerateOrderPage() {
  const sp = useSearchParams();
  const storageKey = `gw_generate_gudang_${useUser().id}`;
  const [jenis, setJenis] = useState<Jenis>(() => { const j = sp.get('jenis'); return isJenis(j) ? j : 'SOSCOM'; });
  const mp = jenis === 'MARKETPLACE';
  const [filter, setFilter] = useState<Filter>({ ...filterAwal(jenis), ...(sp.get('posStatus') !== null ? { posStatus: sp.get('posStatus')! } : {}), matchStatus: sp.get('matchStatus') ?? '', syncStatus: sp.get('syncStatus') ?? '' });
  // Tautan dari dashboard ke pesanan matched / gagal sinkron langsung membuka tab Sudah diproses
  const [proses, setProses] = useState<Proses>(sp.get('matchStatus') === 'MATCHED' || sp.get('syncStatus') === 'FAILED' || sp.get('printStatus') ? 'SUDAH' : 'BELUM');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<(ListData & { proses: Proses; jenis: Jenis }) | null>(null);
  const muatKe = useRef(0);
  const [uploads, setUploads] = useState<ResiUploadRow[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [gudangUtama, setGudangUtama] = useState('');
  const [dipilih, setDipilih] = useState<number[] | null>(null); // null = daftar gudang belum dimuat
  const [generating, setGenerating] = useState(false);
  const [merging, setMerging] = useState(false);
  const [detail, setDetail] = useState<number | null>(null);
  const [upload, setUpload] = useState<{ open: boolean; target?: { id: number; orderCode: string }; marketplace?: boolean }>({ open: false });
  const [showUploads, setShowUploads] = useState(false);
  const [tanpaResi, setTanpaResi] = useState<LabelOrder[]>([]); // Ready To Ship yang resinya = Order ID / bermasalah, untuk Label Generator
  const [labelOpen, setLabelOpen] = useState(false);

  const load = useCallback(async () => {
    if (!dipilih?.length) return;
    const ke = ++muatKe.current;
    try {
      const p = new URLSearchParams({ page: String(page), size: '50', gudang: dipilih.join(','), proses, jenis });
      Object.entries(filter).forEach(([k, v]) => v && p.set(k, v));
      const { data: d } = await api<ListData>(`/api/staged?${p}`);
      if (ke === muatKe.current) setData({ ...d, proses, jenis }); // abaikan jawaban lama yang datang belakangan
    } catch (err) {
      alertErr(err);
    }
  }, [filter, proses, jenis, page, dipilih]);

  const loadUploads = useCallback(() => {
    api<ResiUploadRow[]>('/api/resi/upload').then((r) => setUploads(r.data)).catch(() => {});
  }, []);

  const loadTanpaResi = useCallback(async () => {
    if (!dipilih?.length || mp) return setTanpaResi([]); // pesanan marketplace selalu punya PDF resi
    try {
      setTanpaResi((await api<LabelOrder[]>(`/api/label?gudang=${dipilih.join(',')}`)).data);
    } catch (err) {
      alertErr(err);
    }
  }, [dipilih, mp]);

  useEffect(() => {
    const t = setTimeout(loadTanpaResi, 250);
    return () => clearTimeout(t);
  }, [loadTanpaResi]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    loadUploads();
  }, [loadUploads]);

  useEffect(() => {
    api<{ warehouse: Warehouse; warehouses: Warehouse[] }>('/api/config')
      .then(({ data: c }) => {
        setWarehouses(c.warehouses);
        setGudangUtama(c.warehouse.name);
        setDipilih(bacaPilihan(storageKey, c.warehouses) ?? [c.warehouse.id]);
      })
      .catch(alertErr);
  }, [storageKey]);

  const centang = (id: number, checked: boolean) => {
    const next = warehouses.map((w) => w.id).filter((x) => (x === id ? checked : dipilih?.includes(x)));
    setDipilih(next);
    setPage(1);
    localStorage.setItem(storageKey, JSON.stringify(next));
  };

  const generate = async () => {
    setGenerating(true);
    try {
      toastOk((await api('/api/generate', { method: 'POST', json: { warehouseIds: dipilih, jenis } })).message);
      await Promise.all([load(), loadTanpaResi()]);
    } catch (err) {
      alertErr(err);
    } finally {
      setGenerating(false);
    }
  };

  // Semua resi matched sesuai filter & gudang yang sedang tampil -> satu PDF.
  // Hanya Print Resi yang tercatat sebagai cetak; PDF yang diunduh lalu dicetak sendiri tidak terhitung.
  const gabungResi = async () => {
    if (!s) return;
    const tercetak = s.matched - s.matchedBelumCetak;
    let printStatus = filter.printStatus;
    if (tercetak > 0) {
      const teks = `${tercetak} dari ${s.matched} resi di daftar ini sudah pernah dicetak lewat Print Resi. Kalau dicetak lagi, paketnya bisa berlabel dobel.`;
      const pilihan = s.matchedBelumCetak
        ? await pilihBox('Ada resi yang sudah dicetak', teks, `Yang belum dicetak saja (${s.matchedBelumCetak})`, `Semua (${s.matched})`)
        : (await confirmBox('Semua resi ini sudah dicetak', teks, `Gabungkan semua (${s.matched})`)) ? 'kedua' : null;
      if (!pilihan) return;
      if (pilihan === 'utama') printStatus = 'NOT_PRINTED';
    }
    setMerging(true);
    await downloadResiGabungan({ filter: { ...filter, printStatus, proses, jenis, gudang: dipilih } });
    setMerging(false);
  };

  const setF = (k: keyof Filter) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setPage(1);
    setFilter((s) => ({ ...s, [k]: e.target.value }));
  };
  const pindahTab = (p: Proses) => {
    if (p === proses) return;
    setProses(p);
    setPage(1);
    setFilter((f) => ({ ...f, matchStatus: '', syncStatus: '' })); // pilihannya berbeda di tiap tab
  };
  const pindahJenis = (j: Jenis) => {
    if (j === jenis) return;
    setJenis(j);
    setProses('BELUM');
    setPage(1);
    setFilter(filterAwal(j));
  };
  const refreshAll = () => {
    void load();
    void loadTanpaResi();
    loadUploads();
  };
  const siap = !!dipilih?.length && data?.jenis === jenis ? data : null;
  const s = siap?.summary;
  const namaDipilih = warehouses.filter((w) => dipilih?.includes(w.id)).map((w) => w.name).join(', ');

  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label="Jenis pesanan">
        {([['SOSCOM', 'Soscom'], ['MARKETPLACE', 'Marketplace']] as const).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={jenis === k} className={`btn ${jenis === k ? 'btn--primary' : 'btn--secondary'}`} onClick={() => pindahJenis(k)}>{label}</button>
        ))}
      </div>

      <ActionBar
        left={
          <>
            <button className="btn btn--soft" onClick={generate} disabled={generating || !dipilih?.length}>
              <RefreshCw size={16} className={generating ? 'animate-spin' : ''} /> Generate Order{mp && ' Marketplace'}
            </button>
            <button className="btn btn--primary" onClick={() => setUpload({ open: true, marketplace: mp })}>
              <FileUp size={16} /> Upload Resi{mp && ' Marketplace'}
            </button>
            {proses === 'SUDAH' && siap?.proses === proses && !!s?.matched && (
              <button className="btn btn--secondary" onClick={gabungResi} disabled={merging}>
                <FileDown size={16} /> {merging ? 'Menggabungkan...' : `PDF Gabungan (${s.matched})`}
              </button>
            )}
            {!mp && (
              <button className="btn btn--secondary" onClick={() => { setLabelOpen(true); void loadTanpaResi(); }} disabled={!dipilih?.length}>
                <Tags size={16} /> Label Generator ({tanpaResi.filter((o) => !o.resiSalah && !o.labelCount).length})
              </button>
            )}
          </>
        }
        right={
          <FilterButton
            active={Object.entries(filter).filter(([k, v]) => v && !(k === 'posStatus' && v === STATUS_AWAL[jenis])).length}
            onReset={() => { setFilter(filterAwal(jenis)); setPage(1); }}
          >
            <Field label="Cari Order ID / resi / pelanggan"><input className="form-input" value={filter.q} onChange={setF('q')} /></Field>
            <Field label="Status pesanan (POS)">
              <select className="form-input" value={filter.posStatus} onChange={setF('posStatus')}>
                {POS_STATUS_OPTIONS.map((x) => <option key={x} value={x}>{namaStatus(x)}</option>)}
                <option value="">Semua status</option>
              </select>
            </Field>
            <Field label="Status matching">
              <select className="form-input" value={filter.matchStatus} onChange={setF('matchStatus')}>
                <option value="">Semua</option>
                <option value="WAITING_AWB">Waiting AWB (belum ada resi)</option>
                {proses === 'SUDAH' && <option value="MATCHED">Matched</option>}
                <option value="SKIPPED">Skipped</option>
              </select>
            </Field>
            <Field label="Sinkron POS">
              <select className="form-input" value={filter.syncStatus} onChange={setF('syncStatus')}>
                <option value="">Semua</option>
                <option value="FAILED">Gagal sinkron</option>
                <option value="SYNCED">Sudah sinkron</option>
              </select>
            </Field>
          </FilterButton>
        }
      />

      <div className="mb-4">
        <h1 className="m-0 text-xl font-extrabold text-[#1f1235]">Data Rekap {mp ? 'Marketplace' : 'Soscom'}</h1>
        <p className="m-0 mt-1 text-sm text-[var(--text-soft)]">
          Menampilkan pesanan gudang {namaDipilih || '…'} dengan status POS{' '}
          <b>{filter.posStatus ? namaStatus(filter.posStatus) : 'semua status'}</b>.{' '}
          {mp
            ? 'Pesanannya dari menu Marketplace di POS (Shopee, TikTok, Lazada), ditarik lewat Generate Order Marketplace; setelah resinya matched, status di POS jadi Ready To Ship.'
            : 'Pesanan Processing & Ready To Ship ditarik otomatis (langsung saat status di POS berubah) & lewat Generate Order; setelah resinya matched, status di POS jadi Ready To Ship.'}
          {!mp && filter.posStatus === STATUS_AWAL.SOSCOM && ' Pesanan yang masih menunggu resi ada di filter Status POS: Processing.'}
        </p>
      </div>

      {!!dipilih?.length && (
        <div className="mb-4">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Tampilkan pesanan">
            {([['BELUM', 'Belum diproses', s?.belum], ['SUDAH', 'Sudah diproses', s?.sudah]] as const).map(([k, label, n]) => (
              <button key={k} type="button" aria-pressed={proses === k} className={`btn ${proses === k ? 'btn--primary' : 'btn--secondary'}`} onClick={() => pindahTab(k)}>
                {label} ({n ?? '…'})
              </button>
            ))}
          </div>
          <p className="m-0 mt-2 text-xs text-[var(--text-muted)]">
            {proses === 'BELUM'
              ? mp
                ? 'Upload PDF label dari marketplace di Upload Resi Marketplace. Nomor resinya harus sudah tercatat di Data Marketplace POS.'
                : 'Resi = Order ID: buat labelnya di Label Generator. Resi kurir: upload PDF-nya di Upload Resi. Resi kosong: isi dulu di POS.'
              : mp
              ? 'Resinya sudah matched. Paket yang sudah diambil kurir tidak tampil di sini kecuali dicari.'
              : 'Resinya sudah matched atau label internalnya sudah dibuat. Pesanan berlabel tetap bisa menerima resi asli lewat Upload Resi. Paket yang sudah diambil kurir tidak tampil di sini kecuali dicari.'}
          </p>
        </div>
      )}

      {warehouses.length > 0 && (
        <fieldset className="mcard p-4 mb-4">
          <legend className="sr-only">Gudang yang ditampilkan</legend>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span className="text-sm font-extrabold text-[#3b0764]">Gudang:</span>
            {warehouses.map((w) => (
              <label key={w.id} className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-[#6d28d9] cursor-pointer"
                  checked={dipilih?.includes(w.id) ?? false}
                  onChange={(e) => centang(w.id, e.target.checked)}
                />
                {w.name}
              </label>
            ))}
          </div>
          <p className="m-0 mt-2 text-xs text-[var(--text-muted)]">
            Setelah mencentang gudang, klik Generate Order untuk menarik pesanannya dari POS. Penarikan otomatis, stok, request, dan RTS tetap hanya untuk gudang {gudangUtama}. Gudang lain cukup sampai Batch History, tidak masuk Scan Packing.
          </p>
        </fieldset>
      )}

      {s && siap?.proses === proses && (
        <div className="flex flex-wrap gap-2 mb-4">
          <div className="stat"><b>{siap.total}</b><span>Pesanan (filter)</span></div>
          <div className="stat"><b className="!text-amber-600">{s.waiting}</b><span>Waiting AWB</span></div>
          <div className="stat"><b className="!text-emerald-700">{s.matched}</b><span>Matched</span></div>
          <div className="stat"><b className="!text-slate-500">{s.skipped}</b><span>Skipped</span></div>
          <div className="stat"><b className="!text-red-600">{s.syncFailed}</b><span>Gagal sinkron POS</span></div>
        </div>
      )}

      {dipilih?.length === 0 ? (
        <Empty text="Centang minimal satu gudang untuk menampilkan pesanan." />
      ) : siap?.proses !== proses ? (
        <Loading />
      ) : siap.rows.length === 0 ? (
        <Empty
          text={
            proses === 'BELUM' && s?.sudah
              ? `Semua pesanan untuk filter ini sudah diproses. Lihat di Sudah diproses (${s.sudah}).`
              : proses === 'SUDAH' && s?.belum
              ? `Belum ada pesanan yang diproses untuk filter ini. Lihat di Belum diproses (${s.belum}).`
              : mp
              ? 'Tidak ada pesanan marketplace untuk filter ini. Klik Generate Order Marketplace setelah datanya di-upload di POS, dan pastikan gudangnya dicentang.'
              : filter.posStatus === STATUS_AWAL.SOSCOM
              ? 'Belum ada pesanan Ready To Ship. Pesanan Processing yang menunggu resi bisa dilihat lewat filter Status POS: Processing.'
              : 'Tidak ada pesanan untuk filter ini. Klik Generate Order untuk menarik pesanan Processing / Ready To Ship dari POS.'
          }
        />
      ) : (
        <>
          <OrderTable
            rows={siap.rows}
            onDetail={setDetail}
            onReupload={(o) => setUpload({ open: true, target: { id: o.id, orderCode: o.orderCode }, marketplace: o.source === MARKETPLACE })}
            onChanged={refreshAll}
          />
          <Pager page={siap.page} size={siap.size} total={siap.total} onPage={setPage} />
        </>
      )}

      <section className="mt-8">
        <button className="flex items-center gap-1 text-sm font-extrabold text-[#3b0764] cursor-pointer" onClick={() => setShowUploads((v) => !v)}>
          {showUploads ? <ChevronDown size={16} /> : <ChevronRight size={16} />} Riwayat upload resi ({uploads.length})
        </button>
        {showUploads && (
          <div className="grid gap-3 mt-3">
            {uploads.length === 0 && <Empty text="Belum ada upload resi." />}
            {uploads.map((u) => (
              <div key={u.id} className="mcard p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <b className="break-all">{u.namaFile}</b>
                    <span className="block text-xs text-[var(--text-muted)]">{tglJam(u.createdAt)} · {u.uploadedBy.username} · {u.totalPages} halaman</span>
                  </div>
                  <div className="flex flex-wrap gap-2 items-center">
                    {u.status === 'FAILED' ? <Chip status="UPLOAD_FAILED" /> : (
                      <>
                        <span className="badge badge--approved">{u.matched} matched</span>
                        <span className="badge badge--rejected">{u.unmatched} unmatched</span>
                        {u.failed > 0 && <span className="badge badge--rejected">{u.failed} gagal baca</span>}
                      </>
                    )}
                    {(u.status === 'FAILED' || u.failed > 0) && (
                      <button className="btn btn--secondary btn--sm" onClick={() => setUpload({ open: true, marketplace: mp })}><FileUp size={13} /> Upload Ulang Resi</button>
                    )}
                  </div>
                </div>
                {u.errorMessage && <p className="m-0 mt-2 text-xs text-red-600">{u.errorMessage}</p>}
                {u.items.some((i) => i.status !== 'MATCHED') && (
                  <ul className="m-0 mt-2 pl-4 text-xs text-[var(--text-soft)] grid gap-0.5">
                    {u.items.filter((i) => i.status !== 'MATCHED').map((i) => (
                      <li key={i.pageNo}>Hal. {i.pageNo} {i.awbNumber ? `(${i.awbNumber})` : ''}: <b>{i.status === 'UPLOAD_FAILED' ? 'Upload Failed' : 'Unmatched'}</b> — {i.reason}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <OrderDetailModal id={detail} onClose={() => setDetail(null)} onChanged={refreshAll} />
      {labelOpen && <LabelGeneratorModal rows={tanpaResi} onClose={() => setLabelOpen(false)} onChanged={async () => { await Promise.all([load(), loadTanpaResi()]); }} />}
      <UploadResiModal
        open={upload.open}
        target={upload.target}
        marketplace={upload.marketplace}
        waitingCount={s?.belumResi}
        onClose={() => setUpload({ open: false })}
        onDone={refreshAll}
      />
    </div>
  );
}
