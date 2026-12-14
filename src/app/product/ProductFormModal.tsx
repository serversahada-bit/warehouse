'use client';

import { useEffect, useState } from 'react';
import { ImagePlus } from 'lucide-react';
import { Modal, ModalButtons, Field } from '@/components/ui';
import { alertErr, toastOk } from '@/lib/client';
import type { Product } from '@/lib/types';

// Form disamakan dengan "Tambah Produk" di POS: Nama Produk*, Kode Produk, SKU*, Harga, Berat (gram), Status, Gambar.
// Data disimpan langsung ke master produk POS (SKU unik).
const EMPTY = { product_name: '', product_code: '', sku: '', price: '0', weight_gram: '0', status: 'active' };

export function productImageSrc(url: string | null) {
  return url ? `/api/products/image?u=${encodeURIComponent(url)}` : null;
}

export default function ProductFormModal({ open, product, onClose, onSaved }: {
  open: boolean; product?: Product; onClose: () => void; onSaved: () => void;
}) {
  const [f, setF] = useState(EMPTY);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setF(
      product
        ? {
            product_name: product.product_name, product_code: product.product_code ?? '', sku: product.sku ?? '',
            price: String(product.price), weight_gram: String(product.weight_gram), status: product.status,
          }
        : EMPTY,
    );
    setPreview(product ? productImageSrc(product.image_url) : null);
  }, [open, product]);

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((s) => ({ ...s, [k]: e.target.value }));

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fl = e.target.files?.[0] ?? null;
    if (fl && fl.size > 2 * 1024 * 1024) {
      alertErr(new Error('Ukuran gambar maksimal 2 MB.'));
      return;
    }
    setFile(fl);
    setPreview(fl ? URL.createObjectURL(fl) : null);
  };

  const submit = async () => {
    if (!f.product_name.trim() || !f.sku.trim()) {
      alertErr(new Error('Nama Produk dan SKU wajib diisi.'));
      return;
    }
    setSaving(true);
    try {
      const fd = new FormData();
      Object.entries(f).forEach(([k, v]) => fd.append(k, v));
      if (file) fd.append('product_image', file);
      const res = await fetch(product ? `/api/products/${product.id}` : '/api/products', { method: product ? 'PATCH' : 'POST', body: fd });
      const j = await res.json();
      if (!j.ok) throw new Error(j.message);
      toastOk(j.message);
      onSaved();
    } catch (err) {
      alertErr(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} title={product ? 'Edit Produk' : 'Tambah Produk Baru'} onClose={onClose} size="lg" footer={<ModalButtons onCancel={onClose} onOk={submit} busy={saving} />}>
      <p className="m-0 text-xs text-[var(--text-muted)]">Disimpan ke master produk POS — perubahan langsung terlihat di POS. SKU harus unik.</p>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Nama Produk *"><input className="form-input" value={f.product_name} onChange={set('product_name')} placeholder="Gamamilk" /></Field>
        <Field label="Kode Produk" hint="Contoh: GM, GMP — dipakai di ID request & rekap."><input className="form-input" value={f.product_code} onChange={set('product_code')} /></Field>
        <Field label="SKU *"><input className="form-input" value={f.sku} onChange={set('sku')} placeholder="GM1023200" /></Field>
        <Field label="Harga (Rp)"><input type="number" min={0} className="form-input" value={f.price} onChange={set('price')} /></Field>
        <Field label="Berat (gram)"><input type="number" min={0} className="form-input" value={f.weight_gram} onChange={set('weight_gram')} /></Field>
        <Field label="Status">
          <select className="form-input" value={f.status} onChange={set('status')}>
            <option value="active">Aktif</option>
            <option value="inactive">Tidak aktif</option>
          </select>
        </Field>
      </div>
      <Field label="Gambar Produk" hint="jpg, jpeg, png, webp — maks 2 MB (sama dengan POS)">
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-2xl border border-[var(--border)] bg-[var(--surface-soft)] overflow-hidden flex items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {preview ? <img src={preview} alt="" className="w-full h-full object-cover" /> : <ImagePlus size={22} className="text-[var(--text-muted)]" />}
          </div>
          <label className="btn btn--secondary btn--sm cursor-pointer">
            Pilih Gambar
            <input type="file" accept=".jpg,.jpeg,.png,.webp" className="hidden" onChange={pick} />
          </label>
        </div>
      </Field>
    </Modal>
  );
}
