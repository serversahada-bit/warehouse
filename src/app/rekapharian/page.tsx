'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { api, alertErr } from '@/lib/client';
import { angka, todayInput } from '@/lib/format';

type Data = {
  products: { id: number; kode: string; nama: string }[];
  rows: { tanggal: string; qty: number[]; jumlah: number }[];
  ekspedisi: { nama: string; jumlah: number }[];
  totalPaket: number;
  hadiah: { nama: string; jumlah: number }[];
};

function awalBulan() {
  return `${todayInput().slice(0, 7)}-01`; // bulan ini (WIB)
}

/** Label kolom Tanggal: angka hari (seperti mockup), plus bulan kalau rentang lintas bulan. */
function labelTanggal(iso: string, lintasBulan: boolean) {
  const [y, m, d] = iso.split('-');
  return lintasBulan ? `${Number(d)}/${m}/${y.slice(2)}` : String(Number(d));
}

export default function RekapHarianPage() {
  const [start, setStart] = useState(awalBulan);
  const [end, setEnd] = useState(todayInput);
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (s: string, e: string) => {
    setLoading(true);
    try {
      setData((await api<Data>(`/api/rekap?start=${s}&end=${e}`)).data);
    } catch (err) {
      alertErr(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(awalBulan(), todayInput());
  }, [load]);

  const lintasBulan = !!data && data.rows.length > 0 && data.rows[0].tanggal.slice(0, 7) !== data.rows[data.rows.length - 1].tanggal.slice(0, 7);
  const totalPerProduk = data?.products.map((_, i) => data.rows.reduce((s, r) => s + r.qty[i], 0)) ?? [];

  return (
    <div>
      <h1 className="m-0 text-xl font-extrabold text-[#1f1235]">Rekap Harian</h1>
      <p className="m-0 mt-1 text-sm text-[#3b0764]">Rekap produk , ekspedisi yang digunakan per hari</p>

      <form
        className="flex flex-wrap items-end gap-3 mt-4"
        onSubmit={(e) => {
          e.preventDefault();
          void load(start, end);
        }}
      >
        <div>
          <label className="form-label !text-purple-800">Tanggal Mulai</label>
          <input type="date" className="form-input" value={start} max={end} onChange={(e) => setStart(e.target.value)} />
        </div>
        <div>
          <label className="form-label !text-purple-800">Tanggal Akhir</label>
          <input type="date" className="form-input" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
        </div>
        <button className="btn btn--soft" type="submit">Terapkan</button>
        {loading && <Loader2 size={18} className="animate-spin text-[var(--text-muted)]" />}
      </form>

      {data && (
        <div className="grid gap-6 mt-5 grid-cols-1 xl:grid-cols-[1fr_340px] items-start">
          <div className="mcard overflow-x-auto">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="!text-center !text-purple-800">Tanggal</th>
                  {data.products.map((p) => <th key={p.id} className="!text-center !text-purple-800" title={p.nama}>{p.kode}</th>)}
                  <th className="!text-center !text-purple-800">Jumlah</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r, i) => (
                  <tr key={r.tanggal} className={i % 2 === 0 ? 'bg-[#faf7fd]' : ''}>
                    <td className="!text-center font-semibold" title={r.tanggal}>{labelTanggal(r.tanggal, lintasBulan)}</td>
                    {r.qty.map((q, j) => <td key={j} className="!text-center">{q ? angka(q) : ''}</td>)}
                    <td className="!text-center font-extrabold">{r.jumlah ? angka(r.jumlah) : ''}</td>
                  </tr>
                ))}
                <tr>
                  <td className="!text-center font-extrabold">TOTAL</td>
                  {totalPerProduk.map((t, i) => <td key={i} className="!text-center font-extrabold">{angka(t)}</td>)}
                  <td className="!text-center font-extrabold">{angka(totalPerProduk.reduce((a, b) => a + b, 0))}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="grid gap-6">
          <div className="mcard overflow-hidden">
            <table className="data-table">
              <thead>
                <tr><th className="!text-center !text-purple-800">Ekspedisi</th><th className="!text-center !text-purple-800">Jumlah</th></tr>
              </thead>
              <tbody>
                {data.ekspedisi.map((e, i) => (
                  <tr key={e.nama} className={i % 2 === 0 ? 'bg-[#faf7fd]' : ''}>
                    <td className="!text-center font-semibold uppercase">{e.nama}</td>
                    <td className="!text-center font-bold">{angka(e.jumlah)}</td>
                  </tr>
                ))}
                <tr>
                  <td className="!text-center font-extrabold">TOTAL PAKET</td>
                  <td className="!text-center font-extrabold">{angka(data.totalPaket)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="mcard overflow-hidden">
            <table className="data-table">
              <thead>
                <tr><th className="!text-left !text-purple-800">Hadiah keluar</th><th className="!text-center !text-purple-800">Pcs</th></tr>
              </thead>
              <tbody>
                {data.hadiah.length === 0 ? (
                  <tr><td colSpan={2} className="!text-center text-[var(--text-muted)]">Tidak ada hadiah di rentang ini.</td></tr>
                ) : (
                  data.hadiah.map((h, i) => (
                    <tr key={h.nama + i} className={i % 2 === 0 ? 'bg-[#faf7fd]' : ''}>
                      <td className="wrap text-sm font-semibold">{h.nama}</td>
                      <td className="!text-center font-bold">{angka(h.jumlah)}</td>
                    </tr>
                  ))
                )}
                {data.hadiah.length > 0 && (
                  <tr>
                    <td className="font-extrabold">TOTAL HADIAH</td>
                    <td className="!text-center font-extrabold">{angka(data.hadiah.reduce((s, h) => s + h.jumlah, 0))}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          </div>
        </div>
      )}
    </div>
  );
}
