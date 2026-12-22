'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Truck, Undo2 } from 'lucide-react';
import { ActionBar, Empty, Loading, PosStatusBadge, TabLabel } from '@/components/ui';
import { useUser } from '@/components/UserContext';
import { CAN } from '@/lib/access';
import { alertErr, api, bacaPilihan, confirmBox, toastOk } from '@/lib/client';
import { tgl, tglJam, todayInput } from '@/lib/format';
import { batalDiMarketplace, itemRingkas, janganKirim, MARKETPLACE, SOURCE_LABEL, type LupaScan, type PaketScan, type Warehouse } from '@/lib/types';

const MUAT_ULANG_MS = 10000; // scan dari komputer packer lain ikut tampil
type Tab = 'MENUNGGU' | 'DIAMBIL' | 'LUPA';
type Data = { warehouses: Warehouse[]; menunggu: PaketScan[]; diambil: PaketScan[]; lupa: LupaScan[] };

const kurirDari = (o: { courierName: string | null }) => (o.courierName?.trim() || 'Tanpa ekspedisi').toUpperCase();

export default function SerahTerimaPage() {
  const user = useUser();
  const storageKey = `gw_scan_gudang_${user.id}`; // pilihan gudang yang sama dengan Scan Packing
  const [tanggal, setTanggal] = useState(todayInput());
  const [dicentang, setDicentang] = useState<number[] | null>(null); // null = semua gudang
  const [data, setData] = useState<(Data & { kunci: string }) | null>(null);
  const [tab, setTab] = useState<Tab>('MENUNGGU');
  const [kurir, setKurir] = useState('');
  const [q, setQ] = useState('');
  const [pilih, setPilih] = useState<Set<number>>(new Set());
  const [saving, setSaving] = useState(false);
  const [terputus, setTerputus] = useState(false);
  const muatKe = useRef(0);
  const gudangTermuat = useRef(false);

  const gudang = dicentang?.join(',') ?? '';
  const kunci = `${tanggal}|${gudang}`;
  const load = useCallback(async () => {
    const ke = ++muatKe.current;
    try {
      const { data: d } = await api<Data>(`/api/serahterima?tanggal=${tanggal}&gudang=${gudang}`);
      if (ke !== muatKe.current) return; // jawaban lama yang datang belakangan
      setTerputus(false);
      const simpanan = gudangTermuat.current ? null : bacaPilihan(storageKey, d.warehouses);
      gudangTermuat.current = true;
      if (simpanan) return setDicentang(simpanan);
      setData({ ...d, kunci: `${tanggal}|${gudang}` });
      // Yang sudah tidak menunggu lagi dibuang dari pilihan
      const ada = new Set(d.menunggu.filter((o) => !janganKirim(o)).map((o) => o.id));
      setPilih((p) => ([...p].every((id) => ada.has(id)) ? p : new Set([...p].filter((id) => ada.has(id)))));
    } catch {
      if (ke === muatKe.current) setTerputus(true);
    }
  }, [tanggal, gudang, storageKey]);

  useEffect(() => {
    const awal = setTimeout(load, 0);
    const t = setInterval(() => !document.hidden && void load(), MUAT_ULANG_MS);
    return () => {
      clearTimeout(awal);
      clearInterval(t);
    };
  }, [load]);

  const siap = data?.kunci === kunci ? data : null;
  const sumber = useMemo(() => (tab === 'DIAMBIL' ? siap?.diambil : siap?.menunggu) ?? [], [siap, tab]);
  const perKurir = useMemo(() => {
    const m = new Map<string, number>();
    for (const o of sumber) m.set(kurirDari(o), (m.get(kurirDari(o)) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [sumber]);
  const kurirAktif = perKurir.some(([k]) => k === kurir) ? kurir : '';
  const cari = q.trim().toLowerCase();
  const rows = sumber.filter((o) => (!kurirAktif || kurirDari(o) === kurirAktif) && (!cari || [o.orderCode, o.awbNumber, o.customerName].some((v) => v?.toLowerCase().includes(cari))));
  const bisa = tab === 'MENUNGGU' ? rows.filter((o) => !janganKirim(o)) : [];
  // Hanya yang sedang tampil: pilihan di balik filter tidak ikut ditandai tanpa terlihat
  const terpilih = bisa.filter((o) => pilih.has(o.id));
  const semua = bisa.length > 0 && terpilih.length === bisa.length;
  const batal = (siap?.menunggu ?? []).filter(janganKirim);
  const batalSoscom = batal.filter((o) => o.source !== MARKETPLACE);
  const batalMp = batal.filter((o) => o.source === MARKETPLACE);

  const ganti = (ids: number[], centang: boolean) =>
    setPilih((p) => {
      const n = new Set(p);
      for (const id of ids) if (centang) n.add(id); else n.delete(id);
      return n;
    });
  const centangGudang = (id: number, checked: boolean) => {
    const next = (data?.warehouses ?? []).map((w) => w.id).filter((x) => (x === id ? checked : !dicentang || dicentang.includes(x)));
    if (!next.length) return; // minimal satu gudang
    setDicentang(next);
    localStorage.setItem(storageKey, JSON.stringify(next));
  };
  const pindah = (t: Tab) => {
    setTab(t);
    setKurir('');
    setQ('');
    setPilih(new Set());
  };

  const tandai = async () => {
    const per = new Map<string, number>();
    for (const o of terpilih) per.set(kurirDari(o), (per.get(kurirDari(o)) ?? 0) + 1);
    const rincian = [...per].map(([k, n]) => `${k}: ${n} paket`).join(', ');
    if (!(await confirmBox(`Tandai ${terpilih.length} paket diambil kurir?`, `${rincian}. Status di POS tidak berubah.`, 'Ya, sudah diambil'))) return;
    setSaving(true);
    try {
      toastOk((await api('/api/serahterima', { method: 'POST', json: { ids: terpilih.map((o) => o.id) } })).message);
      setPilih(new Set());
    } catch (err) {
      alertErr(err);
    }
    await load();
    setSaving(false);
  };
  const batalkan = async (o: PaketScan) => {
    if (!(await confirmBox('Batalkan tanda diambil?', `${o.orderCode} kembali ke Menunggu Kurir.`, 'Ya, batalkan'))) return;
    try {
      toastOk((await api(`/api/serahterima/${o.id}`, { method: 'DELETE' })).message);
    } catch (err) {
      alertErr(err);
    }
    void load();
  };

  return (
    <div>
      <ActionBar
        left={<TabLabel>Serah Terima Kurir</TabLabel>}
        right={
          tab === 'MENUNGGU' && (
            <button className="btn btn--primary" onClick={tandai} disabled={!terpilih.length || saving}>
              <Truck size={17} /> {saving ? 'Menyimpan…' : `Tandai Diambil Kurir (${terpilih.length})`}
            </button>
          )
        }
      />
      {terputus && <p className="m-0 mb-3 text-sm font-bold text-red-600" role="alert">Server tidak terhubung, daftar di bawah mungkin belum terbaru. Mencoba lagi otomatis…</p>}

      {(data?.warehouses.length ?? 0) > 1 && (
        <fieldset className="mcard px-4 py-3 mb-4">
          <legend className="sr-only">Gudang yang ditampilkan</legend>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span className="text-sm font-extrabold text-[#3b0764]">Gudang:</span>
            {data!.warehouses.map((w) => (
              <label key={w.id} className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
                <input type="checkbox" className="w-4 h-4 accent-[#6d28d9] cursor-pointer" checked={!dicentang || dicentang.includes(w.id)} onChange={(e) => centangGudang(w.id, e.target.checked)} />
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
          <div className="flex flex-wrap items-center gap-2 mb-4" role="group" aria-label="Tampilkan paket">
            {([['MENUNGGU', 'Menunggu Kurir', siap.menunggu.length], ['DIAMBIL', 'Sudah Diambil', siap.diambil.length], ['LUPA', 'Lupa di-scan', siap.lupa.length]] as const)
              .filter(([k, , n]) => k !== 'LUPA' || n > 0 || tab === 'LUPA')
              .map(([k, label, n]) => (
                <button key={k} type="button" aria-pressed={tab === k} className={`btn ${tab === k ? 'btn--primary' : 'btn--secondary'}`} onClick={() => pindah(k)}>{label} ({n})</button>
              ))}
            {tab === 'DIAMBIL' && (
              <label className="flex items-center gap-2 text-sm font-bold text-[#3b0764]">
                Tanggal diambil
                <input type="date" className="form-input" style={{ width: 170 }} max={todayInput()} value={tanggal} onChange={(e) => setTanggal(e.target.value || todayInput())} />
              </label>
            )}
          </div>

          {tab === 'LUPA' ? (
            <DaftarLupa rows={siap.lupa} />
          ) : (
            <>
              {tab === 'MENUNGGU' && batalMp.length > 0 && (
                <p className="m-0 mb-4 rounded-xl border-2 border-red-400 bg-red-50 px-4 py-3 text-sm font-bold text-red-800" role="alert">
                  {batalMp.length} paket marketplace batal setelah di-scan. Tarik paketnya dan jangan diberikan ke kurir: {batalMp.slice(0, 8).map((o) => o.orderCode).join(', ')}{batalMp.length > 8 ? ', …' : ''}.
                  {CAN.cancelScan(user) ? ' Kembalikan barangnya ke rak, batalkan scan-nya di Scan Packing, lalu pastikan statusnya di POS Cancelled supaya stoknya kembali otomatis.' : ' Serahkan ke Leader.'}
                </p>
              )}
              {tab === 'MENUNGGU' && batalSoscom.length > 0 && (
                <p className="m-0 mb-4 rounded-xl border-2 border-red-400 bg-red-50 px-4 py-3 text-sm font-bold text-red-800" role="alert">
                  {batalSoscom.length} paket dibatalkan di POS setelah di-scan. Tarik paketnya dan jangan diberikan ke kurir: {batalSoscom.slice(0, 8).map((o) => o.orderCode).join(', ')}{batalSoscom.length > 8 ? ', …' : ''}.
                  {CAN.cancelScan(user) ? ' Kembalikan barangnya lewat menu Pesanan Batal.' : ' Serahkan ke Leader untuk dikembalikan ke stok.'}
                </p>
              )}
              {sumber.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 mb-4" role="group" aria-label="Pilih kurir">
                  {[['', 'Semua kurir', sumber.length] as const, ...perKurir.map(([k, n]) => [k, k, n] as const)].map(([k, label, n]) => (
                    <button key={k || 'semua'} type="button" aria-pressed={kurirAktif === k} className={`btn btn--sm ${kurirAktif === k ? 'btn--primary' : 'btn--secondary'}`} onClick={() => setKurir(k)}>{label} ({n})</button>
                  ))}
                  <input className="form-input" style={{ width: 240 }} placeholder="Cari Order ID / resi / penerima" aria-label="Cari paket" value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
              )}

              {rows.length === 0 ? (
                <Empty text={sumber.length ? 'Tidak ada paket yang cocok.' : tab === 'MENUNGGU' ? 'Tidak ada paket yang menunggu kurir. Paket muncul di sini setelah di-scan di Scan Packing.' : `Belum ada paket yang ditandai diambil pada ${tgl(`${tanggal}T00:00:00Z`)}.`} />
              ) : (
                <div className="mcard overflow-x-auto">
                  <table className="data-table otable">
                    <thead>
                      <tr>
                        {tab === 'MENUNGGU' && <th style={{ width: 40 }}><input type="checkbox" aria-label="Pilih semua paket yang tampil" checked={semua} disabled={!bisa.length} onChange={(e) => ganti(bisa.map((o) => o.id), e.target.checked)} /></th>}
                        <th>Order ID</th><th>No. Resi</th><th>Penerima</th><th>Produk</th><th>Ekspedisi</th><th>Gudang</th><th>Di-scan</th>
                        {tab === 'DIAMBIL' && <th>Diambil kurir</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((o) => (
                        <tr key={o.id} className={pilih.has(o.id) ? 'sel' : ''}>
                          {tab === 'MENUNGGU' && <td><input type="checkbox" aria-label={`Pilih ${o.orderCode}`} checked={pilih.has(o.id)} disabled={janganKirim(o)} onChange={(e) => ganti([o.id], e.target.checked)} /></td>}
                          <td className="font-mono font-bold">
                            {o.orderCode}
                            {tab === 'MENUNGGU' && (janganKirim(o) || o.posStatus === 'shipped') && <span className="block mt-1 font-sans">{o.dibatalkanAt && <span className="badge badge--rejected mr-1" title={`${o.dibatalkanBy}: ${o.alasanBatal}`}>CANCEL WMS</span>}{batalDiMarketplace(o.mpStatus) && <span className="badge badge--rejected mr-1">{o.mpStatus}</span>}<PosStatusBadge status={o.posStatus} prefix="POS: " /></span>}
                          </td>
                          <td className="font-mono text-xs">{o.awbNumber ?? <span className="font-sans text-amber-700">Label internal</span>}</td>
                          <td className="wrap">{o.customerName}</td>
                          <td className="wrap text-xs">{o.items.map(itemRingkas).join(', ')}</td>
                          <td className="text-xs">{o.courierName ?? '-'}</td>
                          <td className="text-xs">{o.warehouseName ?? '-'}</td>
                          <td className="text-xs"><b>{o.scannedBy}</b><span className="block text-[var(--text-muted)]">{tglJam(o.scannedAt)}</span></td>
                          {tab === 'DIAMBIL' && (
                            <td className="text-xs">
                              <div className="flex items-center gap-2">
                                {CAN.cancelScan(user) && <button type="button" className="kebab" title="Batalkan tanda diambil" aria-label={`Batalkan tanda diambil ${o.orderCode}`} onClick={() => batalkan(o)}><Undo2 size={15} /></button>}
                                <div><b>{o.diambilBy}</b><span className="block text-[var(--text-muted)]">{tglJam(o.diambilAt)}</span></div>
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
        </>
      )}
    </div>
  );
}

function DaftarLupa({ rows }: { rows: LupaScan[] }) {
  return (
    <>
      <p className="m-0 mb-3 text-sm text-[var(--text-soft)]">
        Di POS sudah Shipped / Completed dalam 14 hari terakhir, tapi paketnya tidak pernah di-scan. Stoknya tetap dianggap sudah keluar. Kalau paketnya ternyata masih ada di gudang, betulkan statusnya di POS.
      </p>
      {rows.length === 0 ? <Empty text="Tidak ada paket yang lupa di-scan." /> : (
        <div className="mcard overflow-x-auto">
          <table className="data-table otable">
            <thead><tr><th>Order ID</th><th>No. Resi</th><th>Ekspedisi</th><th>Sumber</th><th>Status POS</th><th>Diperbarui di POS</th></tr></thead>
            <tbody>
              {rows.map((o) => (
                <tr key={`${o.source}:${o.orderCode}`}>
                  <td className="font-mono font-bold">{o.orderCode}</td>
                  <td className="font-mono text-xs">{o.noResi ?? '-'}</td>
                  <td className="text-xs">{o.courierName ?? '-'}</td>
                  <td className="text-xs">{SOURCE_LABEL[o.source] ?? o.source}</td>
                  <td><PosStatusBadge status={o.posStatus} /></td>
                  <td className="text-xs">{tglJam(o.waktu)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
