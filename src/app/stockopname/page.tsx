'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { ActionBar, Chip, Empty, Field, Loading, Modal, ModalButtons, TabLabel } from '@/components/ui';
import { useUser } from '@/components/UserContext';
import { CAN } from '@/lib/access';
import { alertErr, api, confirmBox, toastOk } from '@/lib/client';
import { angka, tglJam, todayInput } from '@/lib/format';
import type { AngkaOpname, BandingOpname, BarangOpname, Opname } from '@/lib/types';

type Data = { barang: BarangOpname[]; belumScan: number; riwayat: Opname[] };
type Isi = Record<string, { good?: string; bad?: string }>;

const kunci = (b: { itemType: string; productId: number }) => `${b.itemType}:${b.productId}`;
const valid = (v: string | undefined) => !v || (Number.isInteger(Number(v)) && Number(v) >= 0);
const beda = (b: AngkaOpname) => b.fisikGood !== b.sistemGood || b.fisikBad !== b.sistemBad;

function Selisih({ n }: { n: number }) {
  return <b className={n ? 'text-red-600' : 'text-emerald-700'}>{n > 0 ? '+' : ''}{n ? angka(n) : 'Cocok'}</b>;
}

/** Dari mana angka sistemnya. Good saja; bad hanya satu angka. */
function Rincian({ b }: { b: AngkaOpname }) {
  return (
    <span className="block text-xs font-normal text-[var(--text-muted)]">
      Tersedia {angka(b.tersedia)} + Diproses {angka(b.diproses)}{b.batal ? ` + Batal ${angka(b.batal)}` : ''}{b.versiHadiah ? ` + versi hadiah ${angka(b.versiHadiah)}` : ''}
    </span>
  );
}

export default function StockOpnamePage() {
  const user = useUser();
  const leader = CAN.approveOpname(user.role);
  const drafKey = `gw_opname_${user.id}`;
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<'HITUNG' | 'RIWAYAT'>('HITUNG');
  const [isi, setIsi] = useState<Isi>({});
  const [banding, setBanding] = useState<BandingOpname[] | null>(null);
  const [ket, setKet] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setData((await api<Data>('/api/opname')).data);
    } catch (err) {
      alertErr(err);
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      // Hitungan hari ini yang belum disimpan tetap ada walaupun halaman tertutup
      try {
        const d = JSON.parse(localStorage.getItem(drafKey) ?? 'null') as { tanggal: string; isi: Isi } | null;
        if (d?.tanggal === todayInput() && d.isi) setIsi(d.isi);
      } catch {
        // draf rusak: mulai dari kosong
      }
      void load();
    }, 0);
    return () => clearTimeout(t);
  }, [drafKey, load]);

  const simpanIsi = (next: Isi) => {
    setIsi(next);
    localStorage.setItem(drafKey, JSON.stringify({ tanggal: todayInput(), isi: next }));
  };
  const ubah = (b: BarangOpname, v: { good?: string; bad?: string }) => simpanIsi({ ...isi, [kunci(b)]: { ...isi[kunci(b)], ...v } });

  const pending = data?.riwayat.find((o) => o.status === 'PENDING');
  const barang = data?.barang ?? [];
  const terisi = barang.filter((b) => isi[kunci(b)]?.good);
  const badSaja = barang.filter((b) => !isi[kunci(b)]?.good && isi[kunci(b)]?.bad);
  const salah = barang.some((b) => !valid(isi[kunci(b)]?.good) || !valid(isi[kunci(b)]?.bad));

  const items = () => terisi.map((b) => ({ itemType: b.itemType, productId: b.productId, good: Number(isi[kunci(b)].good), bad: Number(isi[kunci(b)].bad || 0) }));
  const bandingkan = async () => {
    setSaving(true);
    try {
      setBanding((await api<BandingOpname[]>('/api/opname/cek', { method: 'POST', json: { items: items() } })).data);
      window.scrollTo(0, 0);
    } catch (err) {
      alertErr(err);
      void load();
    }
    setSaving(false);
  };
  const selisih = banding?.filter(beda) ?? [];
  const simpan = async () => {
    if (!banding) return;
    if (selisih.length && leader && !(await confirmBox('Simpan dan koreksi stok?', `Stok POS untuk ${selisih.length} barang yang selisih langsung disesuaikan dengan hitungan fisik.`, 'Ya, koreksi'))) return;
    setSaving(true);
    try {
      const r = await api('/api/opname', {
        method: 'POST',
        json: { items: banding.map((b) => ({ itemType: b.itemType, productId: b.productId, good: b.fisikGood, bad: b.fisikBad, sistemGood: b.sistemGood, sistemBad: b.sistemBad, keterangan: ket[kunci(b)] })) },
      });
      toastOk(r.message);
      localStorage.removeItem(drafKey);
      setIsi({});
      setKet({});
      setBanding(null);
      setTab('RIWAYAT');
    } catch (err) {
      alertErr(err);
      if (!selisih.some((b) => !ket[kunci(b)]?.trim())) setBanding(null); // angka sistem berubah: bandingkan lagi, hitungannya tetap ada
    }
    await load();
    setSaving(false);
  };

  return (
    <div>
      <ActionBar
        left={<TabLabel>Stock Opname</TabLabel>}
        right={
          tab === 'HITUNG' && !pending && data && (banding ? (
            <>
              <button className="btn btn--cancel" onClick={() => setBanding(null)} disabled={saving}>Kembali / hitung ulang</button>
              <button className="btn btn--primary" onClick={simpan} disabled={saving || selisih.some((b) => !ket[kunci(b)]?.trim())}>
                {saving ? 'Menyimpan…' : !selisih.length ? 'Simpan, semua cocok' : leader ? 'Simpan & koreksi stok' : 'Kirim ke Leader'}
              </button>
            </>
          ) : (
            <button className="btn btn--primary" onClick={bandingkan} disabled={saving || salah || !terisi.length || badSaja.length > 0}>{saving ? 'Memeriksa…' : `Bandingkan dengan sistem (${terisi.length})`}</button>
          ))
        }
      />

      <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label="Tampilan opname">
        {([['HITUNG', 'Hitung'], ['RIWAYAT', `Riwayat (${data?.riwayat.length ?? '…'})`]] as const).map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} className={`btn ${tab === k ? 'btn--primary' : 'btn--secondary'}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>

      {!data ? (
        <Loading />
      ) : tab === 'RIWAYAT' ? (
        <Riwayat rows={data.riwayat} onChanged={load} />
      ) : pending ? (
        <div className="rounded-xl border-2 border-amber-400 bg-amber-50 px-4 py-4 text-sm text-amber-900">
          <b>Opname {pending.kode} dari {pending.createdBy.name} masih menunggu {leader ? 'keputusan Anda' : 'persetujuan Leader'}.</b> Opname baru bisa dibuat setelah itu selesai.
          <button className="btn btn--secondary btn--sm ml-3" onClick={() => setTab('RIWAYAT')}>Lihat selisihnya</button>
        </div>
      ) : banding ? (
        <div className="mcard overflow-x-auto">
          <table className="data-table">
            <thead><tr><th>Barang</th><th className="!text-right">Sistem</th><th className="!text-right">Fisik</th><th className="!text-right">Selisih</th><th style={{ minWidth: 220 }}>Keterangan</th></tr></thead>
            <tbody>
              {[...banding].sort((a, b) => Number(beda(b)) - Number(beda(a))).map((b) => (
                <tr key={kunci(b)}>
                  <td className="wrap font-semibold">{b.itemType === 'gift' && <span className="badge badge--gift mr-2">HADIAH</span>}{b.nama}</td>
                  <td className="!text-right font-bold">{angka(b.sistemGood)}<Rincian b={b} />{(b.sistemBad > 0 || b.fisikBad > 0) && <span className="block text-xs">Bad {angka(b.sistemBad)}</span>}</td>
                  <td className="!text-right font-bold">{angka(b.fisikGood)}{(b.sistemBad > 0 || b.fisikBad > 0) && <span className="block text-xs">Bad {angka(b.fisikBad)}</span>}</td>
                  <td className="!text-right"><Selisih n={b.fisikGood - b.sistemGood} />{b.fisikBad !== b.sistemBad && <span className="block text-xs">Bad <Selisih n={b.fisikBad - b.sistemBad} /></span>}</td>
                  <td>{beda(b) && <input className="form-input" maxLength={300} placeholder="Wajib diisi" aria-label={`Keterangan ${b.nama}`} value={ket[kunci(b)] ?? ''} onChange={(e) => setKet((k) => ({ ...k, [kunci(b)]: e.target.value }))} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          {data.belumScan > 0 && (
            <p className="m-0 mb-3 rounded-xl border-2 border-amber-400 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-900" role="alert">
              Masih ada {data.belumScan} paket hari ini yang belum di-scan. <Link href="/scanpacking" className="underline">Selesaikan scan dulu</Link>, atau hitung juga isi paket-paket itu.
            </p>
          )}
          <ul className="m-0 mb-4 pl-5 text-sm text-[var(--text-soft)] list-disc grid gap-1">
            <li>Hitung semua barang yang ada di rak.</li>
            <li>Paket yang <b>sudah di-scan jangan dihitung</b>, karena stoknya sudah berkurang saat scan, walaupun kurir belum datang.</li>
            <li>Paket yang <b>belum di-scan ikut dihitung</b> isinya, karena stoknya belum berkurang.</li>
            <li>Tahan dulu scan, approve inbound/outbound, dan retur sampai hasilnya disimpan.</li>
            <li>Barang yang kolomnya dikosongkan tidak ikut diopname. Kalau barangnya memang habis, isi 0.</li>
          </ul>
          {badSaja.length > 0 && <p className="m-0 mb-3 text-sm font-bold text-red-600" role="alert">Jumlah good belum diisi: {badSaja.map((b) => b.nama).join(', ')}. Isi 0 kalau tidak ada.</p>}
          <div className="mcard overflow-x-auto">
            <table className="data-table">
              <thead><tr><th>Barang</th><th style={{ width: 150 }}>Good (fisik)</th><th style={{ width: 150 }}>Bad (fisik)</th></tr></thead>
              <tbody>
                {barang.map((b) => (
                  <tr key={kunci(b)}>
                    <td className="wrap font-semibold">
                      {b.itemType === 'gift' && <span className="badge badge--gift mr-2">HADIAH</span>}{b.nama}
                      {b.denganHadiah && <span className="block text-xs font-normal text-purple-700">Termasuk yang dipakai sebagai hadiah, dihitung jadi satu</span>}
                    </td>
                    {(['good', 'bad'] as const).map((j) => (
                      <td key={j}>
                        <input type="number" min={0} step={1} className="form-input" aria-label={`${j === 'good' ? 'Good' : 'Bad'} ${b.nama}`} aria-invalid={!valid(isi[kunci(b)]?.[j])}
                          placeholder={j === 'bad' ? '0' : ''} value={isi[kunci(b)]?.[j] ?? ''} onChange={(e) => ubah(b, { [j]: e.target.value })} onWheel={(e) => e.currentTarget.blur()} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function Riwayat({ rows, onChanged }: { rows: Opname[]; onChanged: () => Promise<void> }) {
  const user = useUser();
  const leader = CAN.approveOpname(user.role);
  const [buka, setBuka] = useState<Set<number>>(new Set());
  const [tolak, setTolak] = useState<Opname | null>(null);
  const [alasan, setAlasan] = useState('');
  const [saving, setSaving] = useState(false);

  const kirim = async (o: Opname, init: { method: string; json?: object }) => {
    setSaving(true);
    try {
      toastOk((await api(`/api/opname/${o.id}`, init)).message);
      setTolak(null);
      setAlasan('');
    } catch (err) {
      alertErr(err);
    }
    await onChanged();
    setSaving(false);
  };
  const approve = async (o: Opname) => {
    if (await confirmBox(`Setujui selisih ${o.kode}?`, `Stok POS untuk ${o.items.filter(beda).length} barang disesuaikan dengan hitungan fisik.`, 'Ya, setujui')) await kirim(o, { method: 'PATCH', json: { action: 'APPROVE' } });
  };
  const hapus = async (o: Opname) => {
    if (await confirmBox(`Hapus ${o.kode}?`, 'Stok belum berubah. Penghitungannya bisa diulang.', 'Ya, hapus')) await kirim(o, { method: 'DELETE' });
  };

  if (!rows.length) return <Empty text="Belum pernah ada stock opname." />;
  return (
    <div className="grid gap-4">
      {rows.map((o) => {
        const selisih = o.items.filter(beda);
        const semua = buka.has(o.id);
        const tampil = semua ? o.items : selisih;
        return (
          <div key={o.id} className="mcard">
            <div className="mcard__head">
              <h3 className="mcard__title"><span className="font-mono">{o.kode}</span></h3>
              <div className="flex flex-wrap items-center gap-2">
                <Chip status={o.status} />
                {o.status === 'PENDING' && leader && (
                  <>
                    <button className="btn btn--cancel btn--sm" onClick={() => setTolak(o)} disabled={saving}>Tolak</button>
                    <button className="btn btn--primary btn--sm" onClick={() => approve(o)} disabled={saving}>Approve</button>
                  </>
                )}
                {o.status === 'PENDING' && !leader && o.createdBy.id === user.id && <button className="btn btn--cancel btn--sm" onClick={() => hapus(o)} disabled={saving}>Hapus</button>}
              </div>
            </div>
            <div className="mcard__body">
              <p className="m-0 text-sm">
                Dihitung {o.createdBy.name}, {tglJam(o.createdAt)} · {o.items.length} barang ·{' '}
                {selisih.length ? <b className="text-red-600">{selisih.length} selisih</b> : <b className="text-emerald-700">semua cocok</b>}
                {o.confirmedBy && ` · ${o.status === 'REJECTED' ? 'ditolak' : 'disetujui'} ${o.confirmedBy.name}, ${tglJam(o.confirmedAt)}`}
              </p>
              {o.belumScan > 0 && <p className="m-0 mt-1 text-xs text-amber-700">Saat disimpan masih ada {o.belumScan} paket hari itu yang belum di-scan.</p>}
              {o.catatanWh && <p className="m-0 mt-1 text-sm">Alasan ditolak: {o.catatanWh}</p>}
              {tampil.length > 0 && (
                <div className="overflow-x-auto mt-3">
                  <table className="data-table">
                    <thead><tr><th>Barang</th><th className="!text-right">Sistem</th><th className="!text-right">Fisik</th><th className="!text-right">Selisih</th><th>Keterangan</th></tr></thead>
                    <tbody>
                      {tampil.map((b) => (
                        <tr key={b.id}>
                          <td className="wrap font-semibold">{b.itemType === 'gift' && <span className="badge badge--gift mr-2">HADIAH</span>}{b.productName}</td>
                          <td className="!text-right">{angka(b.sistemGood)}<Rincian b={b} />{(b.sistemBad > 0 || b.fisikBad > 0) && <span className="block text-xs">Bad {angka(b.sistemBad)}</span>}</td>
                          <td className="!text-right">{angka(b.fisikGood)}{(b.sistemBad > 0 || b.fisikBad > 0) && <span className="block text-xs">Bad {angka(b.fisikBad)}</span>}</td>
                          <td className="!text-right"><Selisih n={b.fisikGood - b.sistemGood} />{b.fisikBad !== b.sistemBad && <span className="block text-xs">Bad <Selisih n={b.fisikBad - b.sistemBad} /></span>}</td>
                          <td className="wrap text-xs">{b.keterangan ?? '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {selisih.length < o.items.length && (
                <button className="mt-3 flex items-center gap-1 text-sm font-bold text-[#3b0764] cursor-pointer" aria-expanded={semua} onClick={() => setBuka((s) => { const n = new Set(s); if (semua) n.delete(o.id); else n.add(o.id); return n; })}>
                  {semua ? <ChevronDown size={15} /> : <ChevronRight size={15} />} {semua ? 'Sembunyikan yang cocok' : `Lihat semua barang (${o.items.length})`}
                </button>
              )}
            </div>
          </div>
        );
      })}

      {tolak && (
        <Modal open title={`Tolak ${tolak.kode}`} onClose={() => setTolak(null)} footer={<ModalButtons onCancel={() => setTolak(null)} onOk={() => kirim(tolak, { method: 'PATCH', json: { action: 'REJECT', alasan } })} okLabel="Tolak" busy={saving} disabled={!alasan.trim()} />}>
          <Field label="Alasan * :" hint="Stok tidak berubah. Barangnya dihitung ulang dengan opname baru.">
            <input className="form-input" maxLength={500} value={alasan} onChange={(e) => setAlasan(e.target.value)} />
          </Field>
        </Modal>
      )}
    </div>
  );
}
