'use client';

import { useCallback, useEffect, useState } from 'react';
import { Ban, Undo2 } from 'lucide-react';
import { ActionBar, Empty, Field, Loading, Modal, ModalButtons, PosStatusBadge, TabLabel } from '@/components/ui';
import { alertErr, api, confirmBox, toastOk } from '@/lib/client';
import { tglJam } from '@/lib/format';
import { itemRingkas, SOURCE_LABEL, type BarangPesanan, type PesananBatal, type RiwayatBatal } from '@/lib/types';

type Data = { rows: PesananBatal[]; aktifLagi: RiwayatBatal[]; riwayat: RiwayatBatal[] };
const kunci = (o: PesananBatal) => `${o.source}:${o.posOrderId}`;
const barang = (items: BarangPesanan[]) => items.map((i) => itemRingkas({ ...i, isGift: i.itemType === 'gift' })).join(', ') || '-';
const STATUS: Record<RiwayatBatal['status'], [string, string]> = {
  KEMBALI: ['MASUK STOK', 'badge--approved'], TIDAK_ADA: ['BARANG TIDAK ADA', 'badge--rejected'], AKTIF_LAGI: ['AKTIF LAGI, STOK DIPOTONG', 'badge--cancel'],
};

/** Pesanan yang dibatalkan di POS sebelum dikirim. POS tidak mengembalikan stoknya, jadi Leader yang memasukkannya lagi. */
export default function PesananBatalPage() {
  const [data, setData] = useState<Data | null>(null);
  const [tab, setTab] = useState<'TUNGGU' | 'RIWAYAT'>('TUNGGU');
  const [pilih, setPilih] = useState<Set<string>>(new Set());
  const [tidakAda, setTidakAda] = useState(false);
  const [catatan, setCatatan] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data: d } = await api<Data>('/api/batal');
      setData(d);
      const ada = new Set(d.rows.map(kunci));
      setPilih((p) => new Set([...p].filter((k) => ada.has(k))));
    } catch (err) {
      alertErr(err);
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  const terpilih = (data?.rows ?? []).filter((o) => pilih.has(kunci(o)));
  const kirim = async (json: object) => {
    setSaving(true);
    try {
      toastOk((await api('/api/batal', { method: 'POST', json })).message);
      setPilih(new Set());
      setTidakAda(false);
      setCatatan('');
    } catch (err) {
      alertErr(err);
    }
    await load();
    setSaving(false);
  };
  const pesanan = () => terpilih.map(({ source, posOrderId }) => ({ source, posOrderId }));
  const kembalikan = async () => {
    const total = new Map<string, number>();
    for (const i of terpilih.flatMap((o) => o.items)) total.set(i.productName, (total.get(i.productName) ?? 0) + i.qty);
    const teks = `Stok Tersedia bertambah: ${[...total].map(([n, q]) => `${n} ${q} pcs`).join(', ')}. Pastikan barangnya sudah dicek dan masih bagus.`;
    if (await confirmBox(`Kembalikan ${terpilih.length} pesanan ke stok?`, teks, 'Ya, kembalikan')) await kirim({ aksi: 'KEMBALI', pesanan: pesanan() });
  };
  const ambil = async (r: RiwayatBatal) => {
    if (await confirmBox(`Potong lagi stok ${r.orderCode}?`, `Stok Tersedia berkurang: ${barang(r.items)}.`, 'Ya, potong')) await kirim({ aksi: 'AMBIL_LAGI', id: r.id });
  };

  return (
    <div>
      <ActionBar
        left={<TabLabel>Pesanan Batal</TabLabel>}
        right={
          tab === 'TUNGGU' && (
            <>
              <button className="btn btn--cancel" onClick={() => setTidakAda(true)} disabled={!terpilih.length || saving}><Ban size={16} /> Barang tidak ada</button>
              <button className="btn btn--primary" onClick={kembalikan} disabled={!terpilih.length || saving}><Undo2 size={16} /> {saving ? 'Memproses…' : `Kembalikan ke stok (${terpilih.length})`}</button>
            </>
          )
        }
      />
      <p className="m-0 mb-4 text-sm text-[var(--text-soft)]">
        POS tidak mengembalikan stok saat pesanan dibatalkan. Cek barangnya, lalu kembalikan ke stok. Selama belum dikembalikan, jumlahnya tetap dihitung di Total (fisik) sebagai Batal.
      </p>

      {!data ? (
        <Loading />
      ) : (
        <>
          {data.aktifLagi.length > 0 && (
            <div className="rounded-xl border-2 border-amber-400 bg-amber-50 px-4 py-3 mb-4" role="alert">
              <p className="m-0 text-sm font-bold text-amber-900">Pesanan ini aktif lagi di POS setelah barangnya diproses di sini. POS tidak memotong stoknya ulang, jadi potong lagi sebelum paketnya dikirim.</p>
              <ul className="m-0 mt-2 p-0 list-none grid gap-2">
                {data.aktifLagi.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-3 text-sm">
                    <b className="font-mono">{r.orderCode}</b>{r.posStatus && <PosStatusBadge status={r.posStatus} prefix="POS: " />}<span>{barang(r.items)}</span>
                    <button className="btn btn--secondary btn--sm" onClick={() => ambil(r)} disabled={saving}>Potong lagi stoknya</button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label="Tampilkan pesanan batal">
            {([['TUNGGU', 'Belum dikembalikan', data.rows.length], ['RIWAYAT', 'Riwayat', data.riwayat.length]] as const).map(([k, label, n]) => (
              <button key={k} type="button" aria-pressed={tab === k} className={`btn ${tab === k ? 'btn--primary' : 'btn--secondary'}`} onClick={() => setTab(k)}>{label} ({n})</button>
            ))}
          </div>

          {tab === 'TUNGGU' ? (
            data.rows.length === 0 ? <Empty text="Tidak ada pesanan batal yang menunggu." /> : (
              <div className="mcard overflow-x-auto">
                <table className="data-table otable">
                  <thead>
                    <tr>
                      <th style={{ width: 40 }}><input type="checkbox" aria-label="Pilih semua" checked={terpilih.length === data.rows.length} onChange={(e) => setPilih(new Set(e.target.checked ? data.rows.map(kunci) : []))} /></th>
                      <th>Order ID</th><th>Penerima</th><th>Barang</th><th>Ekspedisi</th><th>Sumber</th><th>Posisi barang</th><th>Dibatalkan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((o) => (
                      <tr key={kunci(o)} className={pilih.has(kunci(o)) ? 'sel' : ''}>
                        <td><input type="checkbox" aria-label={`Pilih ${o.orderCode}`} checked={pilih.has(kunci(o))} onChange={(e) => setPilih((p) => { const n = new Set(p); if (e.target.checked) n.add(kunci(o)); else n.delete(kunci(o)); return n; })} /></td>
                        <td className="font-mono font-bold">{o.orderCode}</td>
                        <td className="wrap">{o.customerName}</td>
                        <td className="wrap text-xs">{barang(o.items)}{o.tanpaStok.length > 0 && <span className="block text-amber-700">Tidak terdaftar di master POS: {o.tanpaStok.join(', ')}</span>}</td>
                        <td className="text-xs">{o.courierName ?? '-'}</td>
                        <td className="text-xs">{SOURCE_LABEL[o.source] ?? o.source}</td>
                        <td className="text-xs">{o.scannedAt ? <b className="text-red-700">Sudah dikemas & di-scan, tarik paketnya</b> : 'Belum di-scan'}</td>
                        <td className="text-xs">{tglJam(o.dibatalkan)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : data.riwayat.length === 0 ? <Empty text="Belum ada riwayat." /> : (
            <div className="mcard overflow-x-auto">
              <table className="data-table otable">
                <thead><tr><th>ID</th><th>Order ID</th><th>Barang</th><th>Hasil</th><th>Keterangan</th><th>Oleh</th></tr></thead>
                <tbody>
                  {data.riwayat.map((r) => (
                    <tr key={r.id}>
                      <td className="font-mono text-xs">{r.kode}</td>
                      <td className="font-mono font-bold">{r.orderCode}</td>
                      <td className="wrap text-xs">{barang(r.items)}</td>
                      <td><span className={`badge ${STATUS[r.status][1]}`}>{STATUS[r.status][0]}</span></td>
                      <td className="wrap text-xs">{r.catatan ?? '-'}</td>
                      <td className="text-xs"><b>{r.oleh}</b><span className="block text-[var(--text-muted)]">{tglJam(r.createdAt)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {tidakAda && (
        <Modal open title={`Barang tidak ada (${terpilih.length} pesanan)`} onClose={() => setTidakAda(false)}
          footer={<ModalButtons onCancel={() => setTidakAda(false)} onOk={() => kirim({ aksi: 'TIDAK_ADA', pesanan: pesanan(), catatan })} busy={saving} disabled={!catatan.trim()} />}>
          <p className="m-0 text-sm">{terpilih.slice(0, 10).map((o) => o.orderCode).join(', ')}{terpilih.length > 10 ? ', …' : ''}</p>
          <Field label="Keterangan * :" hint="Stok Tersedia tidak bertambah dan pesanan ini tidak lagi dihitung di Total (fisik).">
            <input className="form-input" maxLength={500} value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="Contoh: barang rusak / hilang" />
          </Field>
        </Modal>
      )}
    </div>
  );
}
