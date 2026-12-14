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

/** Download file dari endpoint POST (ZIP / Excel). */
export async function downloadPost(url: string, body: unknown, fallbackName: string) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' });
  if (!res.ok) {
    const j = await res.json().catch(() => null);
    throw new Error(j?.message || 'Gagal mengunduh file.');
  }
  const blob = await res.blob();
  const name = res.headers.get('Content-Disposition')?.match(/filename="(.+?)"/)?.[1] ?? fallbackName;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
