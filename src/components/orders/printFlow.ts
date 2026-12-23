'use client';

import Swal from 'sweetalert2';
import { api, alertErr, toastOk, uuid } from '@/lib/client';
import { tglJam } from '@/lib/format';

type Check = {
  valid: { id: number; orderCode: string; awbNumber: string; printCount: number; lastBy: string | null; lastAt: string | null }[];
  invalid: { id: number; orderCode: string; alasan: string }[];
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Buka PDF gabungan di iframe tersembunyi lalu panggil dialog cetak browser. */
export function printPdf(url: string) {
  const old = document.getElementById('gw-print-frame');
  old?.remove();
  const iframe = document.createElement('iframe');
  iframe.id = 'gw-print-frame';
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  iframe.src = url;
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      window.open(url, '_blank');
    }
  };
  document.body.appendChild(iframe);
}

/**
 * Print Resi (individual / massal):
 * 1. cek resi valid + yang sudah pernah dicetak
 * 2. konfirmasi cetak ulang (username & waktu cetak sebelumnya)
 * 3. catat perintah cetak (idempotency key) -> First Print / Reprint
 * 4. buka dialog cetak
 * `batchId` diisi hanya dari tombol Print baris batch di Batch History: dicatat sebagai Last Print batch itu.
 */
export async function printResi(ids: number[], onDone?: () => void, batchId?: number) {
  if (!ids.length) return;
  try {
    const check = (await api<Check>('/api/print', { method: 'POST', json: { mode: 'check', ids } })).data;
    if (!check.valid.length) {
      await Swal.fire({ icon: 'info', title: 'Tidak ada resi valid', html: `${check.invalid.length} pesanan belum punya resi valid, tidak bisa dicetak.`, confirmButtonColor: '#4c1d95' });
      return;
    }
    const pernah = check.valid.filter((v) => v.printCount > 0);
    const lines: string[] = [];
    if (check.invalid.length) lines.push(`<p style="margin:0 0 8px">${check.invalid.length} pesanan <b>dilewati</b> (belum ada resi valid).</p>`);
    if (pernah.length) {
      lines.push(`<p style="margin:0 0 6px"><b>${pernah.length} resi sudah pernah dicetak:</b></p>`);
      lines.push(
        '<div style="max-height:180px;overflow:auto;text-align:left;font-size:12px">' +
          pernah
            .slice(0, 50)
            .map((v) => `• ${esc(v.orderCode)} — ${v.printCount}x, terakhir oleh <b>${esc(v.lastBy ?? '-')}</b> ${v.lastAt ? tglJam(v.lastAt) : ''}`)
            .join('<br>') +
          (pernah.length > 50 ? `<br>… dan ${pernah.length - 50} lainnya` : '') +
          '</div>',
      );
    }
    if (pernah.length || check.invalid.length) {
      const r = await Swal.fire({
        icon: pernah.length ? 'warning' : 'info',
        title: pernah.length ? 'Cetak ulang resi?' : 'Lanjut cetak?',
        html: lines.join('') + `<p style="margin:10px 0 0">Akan dicetak: <b>${check.valid.length}</b> resi.</p>`,
        showCancelButton: true,
        confirmButtonText: pernah.length ? 'Ya, cetak ulang' : 'Cetak',
        cancelButtonText: 'Batal',
        confirmButtonColor: '#4c1d95',
        reverseButtons: true,
      });
      if (!r.isConfirmed) return;
    }
    const key = uuid();
    const commit = await api<{ jobId: number; count: number }>('/api/print', {
      method: 'POST',
      json: { mode: 'commit', ids: check.valid.map((v) => v.id), key, confirmReprint: pernah.length > 0, ...(batchId ? { batchId } : {}) },
    });
    toastOk(commit.message);
    printPdf(`/api/print/${commit.data.jobId}`);
    onDone?.();
  } catch (err) {
    alertErr(err);
  }
}
