import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

// Semua file WMS (resi, file upload asli, hasil gabungan cetak) disimpan di <proyek>/storage.
// Folder ini tidak dilayani publik: hanya bisa diunduh lewat API yang mengecek hak akses.
const ROOT = path.join(process.cwd(), 'storage');

function safe(rel: string): string {
  const full = path.resolve(ROOT, rel);
  if (!full.startsWith(path.resolve(ROOT) + path.sep)) throw new Error('Path file tidak valid.');
  return full;
}

export async function saveFile(rel: string, data: Uint8Array | Buffer): Promise<string> {
  const full = safe(rel);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, data);
  return rel.replace(/\\/g, '/');
}

export async function loadFile(rel: string): Promise<Buffer> {
  return readFile(safe(rel));
}

/** Response unduhan langsung (attachment) — browser tidak membuka preview. */
export function attachment(data: Uint8Array | Buffer | ArrayBuffer, filename: string, type: string) {
  const body = data instanceof ArrayBuffer ? data : new Uint8Array(data);
  return new Response(body, {
    headers: {
      'Content-Type': type,
      'Content-Disposition': `attachment; filename="${filename.replace(/[^\w.\-]/g, '_')}"`,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
