import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { handle, requireUser } from '@/lib/auth';
import { ROLES } from '@/lib/access';

const MIME: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

// Tampilkan gambar produk yang disimpan POS (image_url = /uploads/products/xxx.jpg)
export const GET = handle(async (req: Request) => {
  await requireUser(ROLES.KANTOR);
  const url = new URL(req.url).searchParams.get('u') ?? '';
  const m = url.match(/^\/uploads\/products\/([\w.-]+)$/);
  const root = process.env.POS_UPLOAD_ROOT?.trim();
  if (!m || !root) return new Response('Not found', { status: 404 });
  const file = path.join(root, 'products', path.basename(m[1]));
  const mime = MIME[path.extname(file).toLowerCase()];
  if (!mime) return new Response('Not found', { status: 404 });
  try {
    const buf = await readFile(file);
    return new Response(new Uint8Array(buf), { headers: { 'Content-Type': mime, 'Cache-Control': 'private, max-age=3600' } });
  } catch {
    return new Response('Not found', { status: 404 });
  }
});
