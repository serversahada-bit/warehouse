import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from '@/lib/auth';
import type { ProductInput } from '@/lib/pos';

// Form produk disamakan dengan POS (/products): Nama Produk*, Kode Produk, SKU*, Harga, Berat (gram),
// Status (active/inactive), Gambar (jpg/jpeg/png/webp). POS tidak punya kategori/varian.

const ALLOWED_EXT = ['jpg', 'jpeg', 'png', 'webp'];
const MAX_IMAGE = 2 * 1024 * 1024;

export async function parseProductForm(req: Request, existingImage: string | null = null): Promise<ProductInput> {
  const fd = await req.formData();
  const str = (k: string) => String(fd.get(k) ?? '').trim();

  const product_name = str('product_name');
  const sku = str('sku');
  if (!product_name || !sku) throw new HttpError(400, 'Nama Produk dan SKU wajib diisi.');
  if (product_name.length > 150) throw new HttpError(400, 'Nama Produk maksimal 150 karakter.');
  if (sku.length > 100) throw new HttpError(400, 'SKU maksimal 100 karakter.');

  const price = Number(str('price') || 0);
  const weight = Number(str('weight_gram') || 0);
  if (!Number.isFinite(price) || price < 0) throw new HttpError(400, 'Harga harus angka ≥ 0.');
  if (!Number.isFinite(weight) || weight < 0) throw new HttpError(400, 'Berat harus angka ≥ 0.');
  const status = str('status') === 'inactive' ? 'inactive' : 'active';

  let image_url = existingImage;
  const file = fd.get('product_image');
  if (file instanceof File && file.size > 0) {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!ALLOWED_EXT.includes(ext)) throw new HttpError(400, 'Ekstensi file tidak diizinkan (jpg, jpeg, png, webp).');
    if (file.size > MAX_IMAGE) throw new HttpError(400, 'Ukuran gambar maksimal 2 MB.');
    image_url = await saveToPosUploads(Buffer.from(await file.arrayBuffer()), ext);
  }

  return {
    product_name,
    product_code: str('product_code') || null,
    sku,
    price: Math.round(price),
    weight_gram: Math.round(weight),
    status,
    image_url,
  };
}

/** Simpan gambar ke folder upload POS dengan pola nama yang sama seperti POS (prod_<waktu>_<acak>.<ext>). */
async function saveToPosUploads(buf: Buffer, ext: string): Promise<string> {
  const root = process.env.POS_UPLOAD_ROOT?.trim();
  if (!root) throw new HttpError(500, 'POS_UPLOAD_ROOT belum diatur, gambar tidak bisa disimpan.');
  const dir = path.join(root, 'products');
  await mkdir(dir, { recursive: true });
  const filename = `prod_${Date.now()}_${randomBytes(4).toString('hex')}.${ext}`;
  await writeFile(path.join(dir, filename), buf);
  return `/uploads/products/${filename}`;
}
