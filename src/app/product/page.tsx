'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Download, Plus, Minus, Pencil, Building2, ArrowDownToLine, ArrowUpFromLine, Boxes, PackageX } from 'lucide-react';
import { ActionBar, FilterButton, Loading, Empty, Kebab, type KebabItem, Field, Cells } from '@/components/ui';
import StockRequestModal, { type StockReqTarget } from '@/components/StockRequestModal';
import { useUser } from '@/components/UserContext';
import { api, alertErr, downloadFile } from '@/lib/client';
import { CAN } from '@/lib/access';
import { angka } from '@/lib/format';
import type { Product } from '@/lib/types';
import ProductFormModal, { productImageSrc } from './ProductFormModal';

const asItem = (p: Product) => ({ itemType: 'product' as const, id: p.id, name: p.product_name, sku: p.sku, stock: p.stock });

function Logo({ p }: { p: Product }) {
  const src = productImageSrc(p.image_url);
  return (
    <div className="w-[52px] h-[52px] shrink-0 rounded-full border-2 border-purple-900/70 bg-white overflow-hidden flex items-center justify-center">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src ?? '/app-logo.png'} alt={p.product_name} className={src ? 'w-full h-full object-cover' : 'w-3/4 h-3/4 object-contain'} />
    </div>
  );
}

export default function ProductPage() {
  const user = useUser();
  const router = useRouter();
  const [products, setProducts] = useState<Product[] | null>(null);
  const [gudang, setGudang] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('active');
  const [reqModal, setReqModal] = useState<StockReqTarget>(null);
  const [form, setForm] = useState<{ open: boolean; product?: Product }>({ open: false });

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams({ status });
      if (q) params.set('q', q);
      setProducts((await api<Product[]>(`/api/products?${params}`)).data);
    } catch (err) {
      alertErr(err);
    }
  }, [q, status]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    api<{ warehouse: { name: string } }>('/api/config').then((r) => setGudang(r.data.warehouse.name)).catch(() => {});
  }, []);

  const isOps = CAN.requestStock(user.role);

  const menuFor = (p: Product): KebabItem[] => {
    const items: KebabItem[] = [
      { label: 'Download History Stock', icon: <Download size={15} />, onClick: () => downloadFile(`/api/products/${p.id}/history`, `history-${p.sku}.xlsx`).catch(alertErr) },
    ];
    if (isOps && p.status === 'active') {
      items.push(
        { label: 'Inbound Stock', icon: <Plus size={15} />, onClick: () => setReqModal({ tipe: 'INBOUND', item: asItem(p) }) },
        { label: 'Outbound Stock', icon: <Minus size={15} />, onClick: () => setReqModal({ tipe: 'OUTBOUND', item: asItem(p) }) },
      );
    } else if (!isOps) {
      items.push(
        { label: 'Lihat Inbound Req', icon: <ArrowDownToLine size={15} />, onClick: () => router.push(`/inboundproduct?productId=${p.id}`) },
        { label: 'Lihat Outbound Req', icon: <ArrowUpFromLine size={15} />, onClick: () => router.push(`/outboundproduct?productId=${p.id}`) },
      );
    }
    if (CAN.manageProduct(user.role)) items.push({ label: 'Edit Produk', icon: <Pencil size={15} />, onClick: () => setForm({ open: true, product: p }) });
    return items;
  };

  return (
    <div>
      {/* Tambah Produk dihapus (2026-12-05): produk baru dibuat di POS. Edit Produk tetap ada di menu titik tiga. */}
      <ActionBar
        right={
          <FilterButton active={(q ? 1 : 0) + (status !== 'active' ? 1 : 0)} onReset={() => { setQ(''); setStatus('active'); }}>
            <Field label="Cari produk">
              <input className="form-input" placeholder="Nama / SKU / kode" value={q} onChange={(e) => setQ(e.target.value)} />
            </Field>
            <Field label="Status">
              <select className="form-input" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="active">Aktif</option>
                <option value="inactive">Tidak aktif</option>
                <option value="all">Semua</option>
              </select>
            </Field>
          </FilterButton>
        }
      />

      {!products ? (
        <Loading />
      ) : products.length === 0 ? (
        <Empty text="Tidak ada produk." />
      ) : (
        <div className="grid gap-4">
          {products.map((p) => (
            <div key={p.id} className="mcard">
              <div className="mcard__head">
                <div className="flex items-center gap-2">
                  <h3 className="mcard__title">{p.product_name}</h3>
                  {p.status === 'inactive' && <span className="badge badge--cancel">TIDAK AKTIF</span>}
                </div>
                <div className="flex items-center gap-2">
                  <span className="chip chip--approved" title="Good stock (produk bagus)">
                    <Boxes size={14} /> Good {angka(p.stock)} Pcs
                  </span>
                  <span className={`chip ${p.bad_stock > 0 ? 'chip--rejected' : 'chip--cancel'}`} title="Bad stock (produk rusak)">
                    <PackageX size={14} /> Bad {angka(p.bad_stock)} Pcs
                  </span>
                  <Kebab items={menuFor(p)} />
                </div>
              </div>
              <div className="mcard__body">
                <div className="flex items-center gap-4 mb-3">
                  <Logo p={p} />
                  <div>
                    <p className="m-0 font-extrabold uppercase text-[#1f1235]">{p.product_name}</p>
                    <p className="m-0 mt-0.5 text-sm text-[#3b0764] flex items-center gap-1"><Building2 size={15} /> {gudang || 'Gudang'}</p>
                  </div>
                </div>
                <Cells
                  cells={[
                    { label: 'SKU', value: p.sku ?? '-' },
                    { label: 'Kode Produk', value: p.product_code ?? '-' },
                    { label: 'Nama Produk', value: p.product_name },
                    { label: 'Harga', value: `Rp. ${angka(p.price)}` },
                    { label: 'Berat', value: `${angka(p.weight_gram)} g` },
                  ]}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      <StockRequestModal state={reqModal} onClose={() => setReqModal(null)} onDone={load} />
      <ProductFormModal
        open={form.open}
        product={form.product}
        onClose={() => setForm({ open: false })}
        onSaved={() => {
          setForm({ open: false });
          void load();
        }}
      />
    </div>
  );
}
