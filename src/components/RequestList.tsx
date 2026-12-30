'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Ban, CheckSquare, FileDown, PlusCircle, Trash2 } from 'lucide-react';
import { ActionBar, FilterButton, Field, Loading, Empty, Chip, Kebab, type KebabItem, Cells } from './ui';
import ItemSelect from './ItemSelect';
import ApprovalModal from './ApprovalModal';
import StockRequestModal from './StockRequestModal';
import { useUser } from './UserContext';
import { api, alertErr, downloadFile, toastOk, confirmBox } from '@/lib/client';
import { CAN } from '@/lib/access';
import { angka, tglJam } from '@/lib/format';
import { stockOptions, type Gift, type Product, type StockOption, type StockRequest } from '@/lib/types';

export default function RequestList({ tipe }: { tipe: 'INBOUND' | 'OUTBOUND' }) {
  const user = useUser();
  const sp = useSearchParams();
  const [rows, setRows] = useState<StockRequest[] | null>(null);
  const [options, setOptions] = useState<StockOption[]>([]);
  const [status, setStatus] = useState(sp.get('status') ?? '');
  // Filter barang: "product:1" / "gift:30" (dari URL ?itemType=&productId=)
  const [itemKey, setItemKey] = useState(sp.get('productId') ? `${sp.get('itemType') === 'gift' ? 'gift' : 'product'}:${sp.get('productId')}` : '');
  const [dari, setDari] = useState('');
  const [sampai, setSampai] = useState('');
  const [approving, setApproving] = useState<{ r: StockRequest; action: 'APPROVE' | 'REJECT' } | null>(null);
  const [menambah, setMenambah] = useState(false);
  const [gudang, setGudang] = useState('');
  const [mengekspor, setMengekspor] = useState(false);

  const inbound = tipe === 'INBOUND';
  const label = inbound ? 'Inbound' : 'Outbound';

  const filter = useCallback(() => {
    const p = new URLSearchParams({ tipe });
    if (status) p.set('status', status);
    if (dari) p.set('dari', dari);
    if (sampai) p.set('sampai', sampai);
    if (itemKey) {
      const [it, id] = itemKey.split(':');
      p.set('itemType', it);
      p.set('productId', id);
    }
    return p;
  }, [tipe, status, itemKey, dari, sampai]);

  const load = useCallback(async () => {
    try {
      setRows((await api<StockRequest[]>(`/api/requests?${filter()}`)).data);
    } catch (err) {
      alertErr(err);
    }
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  const muatBarang = useCallback(() => {
    Promise.all([api<Product[]>('/api/products?status=all'), api<Gift[]>('/api/gifts?status=all')])
      .then(([p, g]) => setOptions(stockOptions(p.data, g.data)))
      .catch(() => {});
  }, []);
  useEffect(() => {
    muatBarang();
    api<{ warehouse: { name: string } }>('/api/config').then((r) => setGudang(r.data.warehouse.name)).catch(() => {});
  }, [muatBarang]);
  const selesai = () => {
    void load();
    muatBarang(); // angka stok di form ikut terbaru
  };

  // Filter yang sama dipakai daftar di layar dan Export Excel
  const eksport = async () => {
    setMengekspor(true);
    try {
      await downloadFile(`/api/requests/export?${filter()}`, 'request.xlsx');
    } catch (err) {
      alertErr(err);
    } finally {
      setMengekspor(false);
    }
  };

  const hapus = async (r: StockRequest) => {
    if (!(await confirmBox(`Hapus request ${r.kode}?`, 'Request PENDING ini akan dihapus permanen.', 'Ya, hapus'))) return;
    try {
      toastOk((await api(`/api/requests/${r.id}`, { method: 'DELETE' })).message);
      void load();
    } catch (err) {
      alertErr(err);
    }
  };

  const menu = (r: StockRequest): KebabItem[] => {
    if (r.status !== 'PENDING') return [];
    const items: KebabItem[] = [];
    if (CAN.approveStock(user) && (r.requestedBy.id !== user.id || user.role === 'SUPER_ADMIN')) {
      items.push(
        { label: 'Approve', icon: <CheckSquare size={16} />, onClick: () => setApproving({ r, action: 'APPROVE' }) },
        { label: 'Reject semua', icon: <Ban size={16} />, onClick: () => setApproving({ r, action: 'REJECT' }), danger: true },
      );
    }
    if (CAN.approveStock(user) || r.requestedBy.id === user.id) items.push({ label: 'Hapus', icon: <Trash2 size={16} />, onClick: () => hapus(r), danger: true });
    return items;
  };

  return (
    <div>
      <ActionBar
        left={
          <>
            <h1 className="m-0 text-xl font-extrabold text-[#1f1235]">{label} Request{CAN.approveStock(user) ? '' : ' — pengajuan saya'}</h1>
            {CAN.requestStock(user) && (
              <button className="btn btn--soft" onClick={() => setMenambah(true)}>
                {label} Produk <PlusCircle size={18} fill="#3b0764" color="#fff" />
              </button>
            )}
          </>
        }
        right={
          <>
            <button type="button" className="btn btn--secondary" onClick={eksport} disabled={mengekspor || !rows?.length}><FileDown size={16} /> {mengekspor ? 'Menyiapkan...' : 'Export Excel'}</button>
            <FilterButton active={(status ? 1 : 0) + (itemKey ? 1 : 0) + (dari || sampai ? 1 : 0)} onReset={() => { setStatus(''); setItemKey(''); setDari(''); setSampai(''); }}>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Tanggal Req dari"><input type="date" className="form-input" max={sampai || undefined} value={dari} onChange={(e) => setDari(e.target.value)} /></Field>
                <Field label="Sampai"><input type="date" className="form-input" min={dari || undefined} value={sampai} onChange={(e) => setSampai(e.target.value)} /></Field>
              </div>
              <Field label="Produk / Hadiah">
                <ItemSelect options={options} value={itemKey} onChange={setItemKey} emptyLabel="Semua produk & hadiah" />
              </Field>
              <Field label="Status">
                <select className="form-input" value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="">Semua status</option>
                  <option value="PENDING">Pending</option>
                  <option value="APPROVED">Approved</option>
                  <option value="PARTIALLY_APPROVED">Partially Approved</option>
                  <option value="REJECTED">Rejected</option>
                </select>
              </Field>
            </FilterButton>
          </>
        }
      />

      {!rows ? (
        <Loading />
      ) : rows.length === 0 ? (
        <Empty text={status || itemKey || dari || sampai ? 'Tidak ada request yang cocok dengan filter.' : `Belum ada ${label.toLowerCase()} request.`} />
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
                    { label: `ID ${label} Req`, value: <span className="font-mono">{r.kode}</span> },
                    { label: 'DI request oleh', value: r.requestedBy.name },
                    {
                      label: 'Jumlah',
                      value: (
                        <>
                          {angka(r.qtyRequest)}
                          {r.qtyApproved !== null && (
                            <span className="block text-xs text-emerald-700">{inbound ? 'datang' : 'keluar'} {angka(r.qtyApproved)}</span>
                          )}
                        </>
                      ),
                    },
                    { label: 'Gudang', value: gudang || '-' },
                    { label: 'Tanggal Req', value: tglJam(r.requestedAt) },
                    { label: 'Resi / Nopol', value: r.resiNopol || '-' },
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
                {(r.catatan || r.catatanWh || r.rejectReason || r.stockAfter !== null) && (
                  <p className="m-0 mt-2 text-xs text-[var(--text-soft)] flex flex-wrap gap-x-6 gap-y-1">
                    {r.stockAfter !== null && <span className="font-bold">Stok POS: {angka(r.stockBefore)} → {angka(r.stockAfter)} pcs</span>}
                    {r.rejectReason && <span className="text-red-600 font-bold">Alasan reject: {r.rejectReason}</span>}
                    {r.catatan && <span>Catatan: {r.catatan}</span>}
                    {r.catatanWh && <span>Catatan WH: {r.catatanWh}</span>}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <StockRequestModal state={menambah ? { tipe } : null} options={options} gudang={gudang} onClose={() => setMenambah(false)} onDone={selesai} />
      {approving && (
        <ApprovalModal
          key={`${approving.r.id}-${approving.action}`}
          r={approving.r}
          action={approving.action}
          stok={options.find((o) => o.itemType === approving.r.itemType && o.id === approving.r.productId)?.stock}
          onClose={() => setApproving(null)}
          onDone={selesai}
        />
      )}
    </div>
  );
}
