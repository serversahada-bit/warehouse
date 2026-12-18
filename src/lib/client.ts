'use client';

import Swal from 'sweetalert2';

export type ApiResult<T> = { ok: boolean; data: T; message?: string };

/** fetch JSON ke API internal. Melempar Error berisi pesan dari server kalau gagal. */
export async function api<T = unknown>(url: string, init?: RequestInit & { json?: unknown }): Promise<ApiResult<T>> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(url, {
    cache: 'no-store',
    ...rest,
    headers: json !== undefined ? { 'Content-Type': 'application/json', ...(rest.headers ?? {}) } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (res.status === 401) {
    window.location.href = '/login';
    throw new Error('Sesi habis');
  }
  const body = (await res.json().catch(() => ({ ok: false, message: 'Respon server tidak valid.' }))) as ApiResult<T>;
  if (!res.ok || !body.ok) throw new Error(body.message || 'Terjadi kesalahan.');
  return body;
}

const PURPLE = '#4c1d95';

/** UUID v4. crypto.randomUUID hanya ada di localhost / HTTPS, jadi tidak tersedia saat WMS dibuka dari PC lain lewat http://<IP>. */
export function uuid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Gudang yang terakhir dicentang (disimpan per user di browser ini). Kosong / gudang sudah dihapus -> null. */
export function bacaPilihan(storageKey: string, list: { id: number }[]): number[] | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    const ids = Array.isArray(v) ? list.map((w) => w.id).filter((id) => v.includes(id)) : [];
    return ids.length ? ids : null;
  } catch {
    return null;
  }
}

export function toastOk(msg?: string) {
  if (!msg) return;
  void Swal.fire({ toast: true, position: 'top-end', icon: 'success', title: msg, showConfirmButton: false, timer: 2600, timerProgressBar: true });
}

export function alertErr(err: unknown) {
  const msg = err instanceof Error ? err.message : String(err);
  void Swal.fire({ icon: 'error', title: 'Gagal', text: msg, confirmButtonColor: PURPLE });
}

export async function confirmBox(title: string, text?: string, confirmText = 'Ya, lanjut'): Promise<boolean> {
  const r = await Swal.fire({
    icon: 'question', title, text, showCancelButton: true,
    confirmButtonText: confirmText, cancelButtonText: 'Batal',
    confirmButtonColor: PURPLE, cancelButtonColor: '#94a3b8', reverseButtons: true,
  });
  return r.isConfirmed;
}

/** Dua pilihan + Batal. Batal / ditutup -> null. */
export async function pilihBox(title: string, text: string, utama: string, kedua: string): Promise<'utama' | 'kedua' | null> {
  const r = await Swal.fire({
    icon: 'question', title, text, showCancelButton: true, showDenyButton: true,
    confirmButtonText: utama, denyButtonText: kedua, cancelButtonText: 'Batal',
    confirmButtonColor: PURPLE, denyButtonColor: '#b45309', cancelButtonColor: '#94a3b8',
  });
  return r.isConfirmed ? 'utama' : r.isDenied ? 'kedua' : null;
}

/** Download file dari endpoint GET (xlsx dsb.) */
export async function downloadFile(url: string, fallbackName: string) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.message || 'Gagal mengunduh file.');
  }
  const blob = await res.blob();
  const name = res.headers.get('Content-Disposition')?.match(/filename="(.+?)"/)?.[1] ?? fallbackName;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Ambil file dari endpoint POST tanpa menyimpannya (untuk pratinjau). */
export async function fetchFile(url: string, body: unknown, fallbackName: string): Promise<{ blob: Blob; name: string; headers: Headers }> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' });
  if (!res.ok) {
    const j = await res.json().catch(() => null);
    throw new Error(j?.message || 'Gagal mengunduh file.');
  }
  const name = res.headers.get('Content-Disposition')?.match(/filename="(.+?)"/)?.[1] ?? fallbackName;
  return { blob: await res.blob(), name, headers: res.headers };
}

export function simpanBlob(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Download file dari endpoint POST (ZIP / Excel). */
export async function downloadPost(url: string, body: unknown, fallbackName: string) {
  const { blob, name } = await fetchFile(url, body, fallbackName);
  simpanBlob(blob, name);
}
