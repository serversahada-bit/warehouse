'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, OctagonX, RefreshCw, ScanLine, Undo2 } from 'lucide-react';
import { ActionBar, Empty, Loading, PosStatusBadge, TabLabel } from '@/components/ui';
import { useUser } from '@/components/UserContext';
import { CAN } from '@/lib/access';
import { alertErr, api, bacaPilihan, confirmBox, toastOk } from '@/lib/client';
import { WIB_MS, tgl, tglJam, todayInput } from '@/lib/format';
import { ALASAN_MAKS, batalDiMarketplace, itemRingkas, janganKirim, namaHadiah, type HasilScan, type PaketScan, type Warehouse } from '@/lib/types';

const MUAT_ULANG_MS = 5000; // scan dari komputer packer lain ikut tampil
type Tab = 'BELUM' | 'SUDAH' | 'BATAL';
type Data = { tanggal: string; gudang: string; rows: PaketScan[] };

const NADA: Record<HasilScan['hasil'], [hz: number, detik: number][]> = {
  OK: [[1300, 0.12]],
  DOBEL: [[700, 0.12], [700, 0.12]],
  DIPERBARUI: [[1300, 0.12]],
  JANGAN_KIRIM: [[240, 0.3], [240, 0.3], [240, 0.3]],
  GAGAL: [[240, 0.5]],
};
let audio: AudioContext | undefined;
/** Bunyi beda tiap hasil, supaya packer tidak harus melihat layar. */
function bunyi(hasil: HasilScan['hasil']) {
  try {
    audio ??= new AudioContext();
    void audio.resume();
    let t = audio.currentTime;
    for (const [hz, detik] of NADA[hasil]) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = 'square';
      osc.frequency.value = hz;
      gain.gain.value = 0.15;
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + detik);
      t += detik + 0.07;
    }
  } catch {
    // komputer tanpa audio: hasilnya tetap terlihat di layar
  }
}

const TAMPILAN = {
  OK: { judul: 'BERHASIL', icon: CheckCircle2, kelas: 'bg-emerald-50 border-emerald-400 text-emerald-800' },
  DOBEL: { judul: 'SUDAH DI-SCAN', icon: AlertTriangle, kelas: 'bg-amber-50 border-amber-400 text-amber-800' },
  DIPERBARUI: { judul: 'SCAN DIPERBARUI', icon: CheckCircle2, kelas: 'bg-emerald-50 border-emerald-400 text-emerald-800' },
  JANGAN_KIRIM: { judul: 'JANGAN DIKIRIM', icon: OctagonX, kelas: 'bg-red-100 border-red-600 text-red-800' },
  GAGAL: { judul: 'TIDAK TERCATAT', icon: OctagonX, kelas: 'bg-red-50 border-red-400 text-red-800' },
};

const tanggalWib = (iso: string) => new Date(new Date(iso).getTime() + WIB_MS).toISOString().slice(0, 10);
const tabDari = (o: PaketScan): Tab => (o.scannedAt ? 'SUDAH' : janganKirim(o) ? 'BATAL' : 'BELUM');

export default function ScanPackingPage() {
  const user = useUser();
  const bolehBatal = CAN.cancelScan(user);
  const storageKey = `gw_scan_gudang_${user.id}`;
  const [dipilihTanggal, setDipilihTanggal] = useState<string | null>(null); // null = selalu hari ini, juga kalau halaman dibiarkan terbuka lewat tengah malam
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [dicentang, setDicentang] = useState<number[] | null>(null); // null = semua gudang
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<Tab>('BELUM');
  const [kode, setKode] = useState('');
  const [antre, setAntre] = useState(0);
  const [hasil, setHasil] = useState<HasilScan | null>(null);
  const [noHasil, setNoHasil] = useState(0);
  const [terputus, setTerputus] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const muatKe = useRef(0);
  const antrean = useRef<Promise<void>>(Promise.resolve());
  const gudangTermuat = useRef(false);

  const gudang = dicentang?.join(',') ?? '';
  const load = useCallback(async () => {
    const tanggal = dipilihTanggal ?? todayInput();
    const ke = ++muatKe.current;
    try {
      const { data: d } = await api<{ warehouses: Warehouse[]; rows: PaketScan[] }>(`/api/scan?tanggal=${tanggal}&gudang=${gudang}`);
      if (ke !== muatKe.current) return; // jawaban lama yang datang belakangan
      setTerputus(false);
      setWarehouses(d.warehouses);
      const simpanan = gudangTermuat.current ? null : bacaPilihan(storageKey, d.warehouses);
      gudangTermuat.current = true;
      if (simpanan) return setDicentang(simpanan); // muat lagi dengan gudang pilihan terakhir
      setData({ tanggal, gudang, rows: d.rows });
    } catch {
      if (ke === muatKe.current) setTerputus(true); // dicoba lagi otomatis; pop-up akan menghalangi scan berikutnya
    }
  }, [dipilihTanggal, gudang, storageKey]);

  useEffect(() => {
    const awal = setTimeout(load, 0);
    const t = setInterval(() => !document.hidden && void load(), MUAT_ULANG_MS);
    return () => {
      clearTimeout(awal);
      clearInterval(t);
    };
  }, [load]);

  // Alat scan mengetik seperti keyboard. Ketikan di luar kolom scan (mis. setelah mengklik tombol) diarahkan ke kolom scan, kecuali di kolom alasan.
  useEffect(() => {
    const keKolom = (e: KeyboardEvent) => {
      if (e.key.length !== 1 || e.ctrlKey || e.altKey || e.metaKey || document.querySelector('.swal2-container')) return;
      if (document.activeElement instanceof HTMLElement && document.activeElement.closest('[data-ketik-bebas]')) return;
      if (document.activeElement !== input.current) input.current?.focus();
    };
    document.addEventListener('keydown', keKolom, true);
    return () => document.removeEventListener('keydown', keKolom, true);
  }, []);

  const tampil = (h: HasilScan) => {
    setHasil(h);
    setNoHasil((n) => n + 1); // kartu baru, kolom alasannya kosong lagi
    bunyi(h.hasil);
  };

  const simpan = (k: string, alasan?: string) => {
    // Diantrekan: scan berikutnya boleh masuk selagi yang sebelumnya masih disimpan
    setAntre((n) => n + 1);
    antrean.current = antrean.current.then(async () => {
      try {
        tampil((await api<HasilScan>('/api/scan', { method: 'POST', json: alasan ? { kode: k, perbarui: true, alasan } : { kode: k } })).data);
      } catch (err) {
        tampil({ hasil: 'GAGAL', kode: k, pesan: `Belum ${alasan ? 'diperbarui' : 'tersimpan'}, scan ulang paket ini. (${err instanceof Error ? err.message : 'server tidak terhubung'})` });
      }
      setAntre((n) => n - 1);
    }).then(load);
  };
  const kirim = (e: React.FormEvent) => {
    e.preventDefault();
    const k = kode.trim();
    setKode('');
    if (k) simpan(k);
  };
  const perbarui = (h: HasilScan, alasan: string) => {
    setHasil(null); // tombolnya hilang, jadi tidak bisa tertekan dua kali
    input.current?.focus(); // Enter dari alat scan berikutnya tidak boleh jatuh ke tombol
    simpan(h.kode, alasan);
  };

  const batalkan = async (o: PaketScan) => {
    if (!(await confirmBox('Batalkan scan?', `${o.orderCode} kembali ke Belum scan. Riwayat scan-nya tetap tersimpan.`, 'Ya, batalkan'))) return;
    try {
      toastOk((await api(`/api/scan/${o.id}`, { method: 'DELETE' })).message);
    } catch (err) {
      alertErr(err);
    }
    void load();
  };

  const tanggal = dipilihTanggal ?? data?.tanggal ?? todayInput();
  const pilihTanggal = (v: string) => {
    setDipilihTanggal(v && v !== todayInput() ? v : null);
    setHasil(null);
    input.current?.focus();
  };
  const centang = (id: number, checked: boolean) => {
    const next = warehouses.map((w) => w.id).filter((x) => (x === id ? checked : !dicentang || dicentang.includes(x)));
    input.current?.focus();
    if (!next.length) return; // minimal satu gudang
    setDicentang(next);
    localStorage.setItem(storageKey, JSON.stringify(next));
  };

  const siap = data && data.gudang === gudang && (!dipilihTanggal || data.tanggal === dipilihTanggal) ? data : null;
  const kelompok = useMemo(() => {
    const k: Record<Tab, PaketScan[]> = { BELUM: [], SUDAH: [], BATAL: [] };
    for (const o of siap?.rows ?? []) k[tabDari(o)].push(o);
    k.SUDAH.sort((a, b) => b.scannedAt!.localeCompare(a.scannedAt!)); // terakhir di-scan paling atas
    return k;
  }, [siap]);
  const tabAktif = tab === 'BATAL' && !kelompok.BATAL.length ? 'BELUM' : tab;
  const rows = kelompok[tabAktif];
  const belum = kelompok.BELUM.length;
  const sudah = kelompok.SUDAH.length;

  return (
    <div>
      <ActionBar
        left={<TabLabel>Scan Packing</TabLabel>}
        right={
          <>
            <label className="flex items-center gap-2 text-sm font-bold text-[#3b0764]">
              Tanggal batch
              <input type="date" className="form-input" style={{ width: 170 }} value={tanggal} onChange={(e) => pilihTanggal(e.target.value)} />
            </label>
            {dipilihTanggal && <button className="btn btn--cancel btn--sm" onClick={() => pilihTanggal('')}>Hari ini</button>}
          </>
        }
      />

      <form onSubmit={kirim} className="mcard p-4 mb-4">
        <label className="flex items-center gap-2 text-sm font-extrabold text-[#3b0764] mb-2" htmlFor="kolom-scan">
          <ScanLine size={18} /> Scan barcode resi atau Order ID {antre > 0 && <span className="text-xs font-semibold text-[var(--text-muted)]">menyimpan {antre}…</span>}
        </label>
        <input
          id="kolom-scan"
          ref={input}
          className="form-input font-mono"
          style={{ height: 56, fontSize: 22 }}
          value={kode}
          onChange={(e) => setKode(e.target.value)}
          placeholder="Siap di-scan…"
          autoFocus
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
        />
        {terputus && <p className="m-0 mt-2 text-sm font-bold text-red-600" role="alert">Server tidak terhubung, daftar di bawah mungkin belum terbaru. Mencoba lagi otomatis…</p>}
      </form>

      {hasil && <KartuHasil key={noHasil} h={hasil} tanggal={tanggal} dicentang={dicentang} onPerbarui={(alasan) => perbarui(hasil, alasan)} />}

      {warehouses.length > 1 && (
        <fieldset className="mcard px-4 py-3 mb-4">
          <legend className="sr-only">Gudang yang ditampilkan</legend>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span className="text-sm font-extrabold text-[#3b0764]">Gudang:</span>
            {warehouses.map((w) => (
              <label key={w.id} className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
                <input type="checkbox" className="w-4 h-4 accent-[#6d28d9] cursor-pointer" checked={!dicentang || dicentang.includes(w.id)} onChange={(e) => centang(w.id, e.target.checked)} />
                {w.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {!siap ? (
        <Loading />
      ) : (
        <>
          <div className="flex flex-wrap gap-2 mb-4">
            <div className="stat"><b>{belum + sudah}</b><span>Total paket</span></div>
            <div className="stat"><b className="!text-emerald-700">{sudah}</b><span>Sudah scan</span></div>
            <div className="stat"><b className={belum ? '!text-red-600' : '!text-emerald-700'}>{belum}</b><span>Belum scan</span></div>
          </div>

          <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label="Tampilkan paket">
            {([['BELUM', 'Belum scan'], ['SUDAH', 'Sudah scan'], ['BATAL', 'Batal / RTS']] as const).filter(([k]) => k !== 'BATAL' || kelompok.BATAL.length).map(([k, label]) => (
              <button key={k} type="button" aria-pressed={tabAktif === k} className={`btn ${tabAktif === k ? 'btn--primary' : 'btn--secondary'}`} onClick={() => { setTab(k); input.current?.focus(); }}>
                {label} ({kelompok[k].length})
              </button>
            ))}
          </div>
          {tabAktif === 'BATAL' && <p className="m-0 mb-3 text-sm text-red-700">Dibatalkan atau RTS di POS / marketplace sebelum di-scan. Paketnya jangan dikirim, jadi tidak dihitung di Belum scan.</p>}

          {rows.length === 0 ? (
            <Empty
              text={
                tabAktif === 'SUDAH' ? `Belum ada paket batch ${tgl(tanggal)} yang di-scan.`
                  : sudah ? `Semua paket batch ${tgl(tanggal)} sudah di-scan.`
                  : `Tidak ada resi atau label yang dibuat pada ${tgl(tanggal)} di gudang ini.`
              }
            />
          ) : (
            <div className="mcard overflow-x-auto">
              <table className="data-table otable">
                <thead>
                  <tr>
                    <th>Order ID</th><th>No. Resi</th><th>Penerima</th><th>Produk</th><th>Ekspedisi</th><th>Gudang</th><th>Batch</th>
                    {tabAktif === 'SUDAH' && <th>Di-scan</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((o) => (
                    <tr key={o.id}>
                      <td className="font-mono font-bold">{o.orderCode}{janganKirim(o) && <span className="block mt-1">{o.dibatalkanAt ? <span className="badge badge--rejected" title={`${o.dibatalkanBy}: ${o.alasanBatal}`}>CANCEL WMS</span> : batalDiMarketplace(o.mpStatus) ? <span className="badge badge--rejected">{o.mpStatus}</span> : <PosStatusBadge status={o.posStatus} />}</span>}</td>
                      <td className="font-mono text-xs">{o.awbNumber ?? <span className="font-sans text-amber-700">Label internal</span>}</td>
                      <td className="wrap">{o.customerName}</td>
                      <td className="wrap text-xs">{o.items.map(itemRingkas).join(', ')}</td>
                      <td className="text-xs">{o.courierName ?? '-'}</td>
                      <td className="text-xs">{o.warehouseName ?? '-'}</td>
                      <td className="text-xs font-mono">{o.batches.map((b) => <span key={b.kode} className="block">{b.kode}</span>)}</td>
                      {tabAktif === 'SUDAH' && (
                        <td className="text-xs">
                          <div className="flex items-center gap-2">
                            {bolehBatal && !o.diambilAt && <button type="button" className="kebab" title="Batalkan scan" aria-label={`Batalkan scan ${o.orderCode}`} onClick={() => batalkan(o)}><Undo2 size={15} /></button>}
                            <div><b>{o.scannedBy}</b><span className="block text-[var(--text-muted)]">{tglJam(o.scannedAt)}</span>{o.diambilAt && <span className="badge badge--approved mt-1">DIAMBIL KURIR</span>}</div>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function KartuHasil({ h, tanggal, dicentang, onPerbarui }: { h: HasilScan; tanggal: string; dicentang: number[] | null; onPerbarui: (alasan: string) => void }) {
  const { judul, icon: Icon, kelas } = TAMPILAN[h.hasil];
  const [alasan, setAlasan] = useState('');
  const alasanBersih = alasan.replace(/\s+/g, ' ').trim();
  const o = h.order;
  const tanggalBatch = o ? [...new Set(o.batches.map((b) => tanggalWib(b.createdAt)))] : [];
  const catatan = [
    h.catatan,
    h.hasil === 'OK' && tanggalBatch.length > 0 && !tanggalBatch.includes(tanggal) && `Paket dari batch tanggal ${tanggalBatch.map(tgl).join(', ')}, bukan ${tgl(tanggal)}. Tetap tercatat.`,
    h.hasil === 'OK' && o?.warehouseId && dicentang && !dicentang.includes(o.warehouseId) && `Paket gudang ${o.warehouseName}, yang tidak sedang dicentang. Tetap tercatat.`,
  ].filter(Boolean);
  return (
    <div className={`rounded-2xl border-2 p-5 mb-4 ${kelas}`} role="status" data-hasil={h.hasil}>
      <div className="flex flex-wrap items-center gap-3">
        <Icon size={36} strokeWidth={2.4} />
        <b className="text-2xl font-extrabold">{judul}</b>
        <span className="font-mono text-2xl font-bold break-all">{o?.orderCode ?? h.kode}</span>
      </div>
      {h.hasil !== 'OK' && <p className="m-0 mt-2 text-base font-bold">{h.pesan}</p>}
      {h.hasil === 'DOBEL' && !o?.diambilAt && (
        <form
          className="mt-3 grid gap-2"
          data-ketik-bebas
          onSubmit={(e) => {
            e.preventDefault();
            if (alasanBersih) onPerbarui(alasanBersih);
          }}
        >
          <label className="text-sm font-bold" htmlFor="alasan-perbarui">Alasan memperbarui waktu scan (wajib)</label>
          <div className="flex flex-wrap items-center gap-3">
            <input
              id="alasan-perbarui"
              className="form-input text-[var(--text)]"
              style={{ flex: '1 1 320px', maxWidth: 560 }}
              value={alasan}
              onChange={(e) => setAlasan(e.target.value)}
              maxLength={ALASAN_MAKS}
              placeholder="Mis. paket dibongkar ulang karena isinya kurang"
              autoComplete="off"
            />
            <button type="submit" className="btn btn--primary" disabled={!alasanBersih}><RefreshCw size={16} /> Perbarui ke waktu sekarang</button>
          </div>
          <span className="text-sm">Abaikan kalau tidak perlu, langsung scan paket berikutnya.</span>
        </form>
      )}
      {catatan.map((c) => <p key={String(c)} className="m-0 mt-2 text-sm font-bold text-amber-800">{c}</p>)}
      {o && (
        <div className="mt-3 grid gap-1 text-[var(--text)]">
          <p className="m-0 text-sm">{o.customerName} · {o.courierName ?? '-'} · <span className="font-mono">{o.awbNumber ?? 'Label internal'}</span></p>
          <ul className="m-0 p-0 list-none flex flex-wrap gap-x-6 gap-y-1">
            {o.items.map((i) => <li key={i.id} className="text-lg font-bold">{i.qty}× {i.isGift ? namaHadiah(i.productName) : i.productName}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}
