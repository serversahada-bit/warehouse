'use client';

import { alertErr, fetchFile, simpanBlob, toastOk } from '@/lib/client';
import type { StagedFilter } from '@/lib/staged';

export type ResiGabungan = { blob: Blob; nama: string; jumlah: number; hilang: string };

/** Buat satu PDF label (resi + daftar produk) dari semua resi matched pilihan / sesuai filter. Tidak mencatat cetak. */
export async function buatResiGabungan(body: { ids: number[] } | { filter: StagedFilter }): Promise<ResiGabungan> {
  const { blob, name, headers } = await fetchFile('/api/resi/gabungan', body, 'resi-gabungan.pdf');
  return { blob, nama: name, jumlah: Number(headers.get('X-Resi-Jumlah')), hilang: decodeURIComponent(headers.get('X-Resi-Hilang') ?? '') };
}

export const pesanHilang = (hilang: string) => `File resi ini tidak bisa dibaca di server, jadi tidak ikut digabung: ${hilang}. Pakai Upload Ulang Resi di menu pesanannya.`;

export async function downloadResiGabungan(body: { ids: number[] } | { filter: StagedFilter }) {
  try {
    const r = await buatResiGabungan(body);
    simpanBlob(r.blob, r.nama);
    if (r.hilang) alertErr(new Error(pesanHilang(r.hilang)));
    else toastOk(`${r.jumlah} resi digabung jadi satu PDF.`);
  } catch (err) {
    alertErr(err);
  }
}
