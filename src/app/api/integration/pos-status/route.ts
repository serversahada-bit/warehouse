import { timingSafeEqual } from 'node:crypto';
import { syncFromPos, type PosChange } from '@/lib/generate';

// Dipanggil server POS setiap kali status pesanan berubah (lib/wmsNotify.ts di POS), supaya status di
// WMS langsung sama dengan POS. Diamankan dengan kunci bersama WMS_SYNC_KEY di header x-wms-key.
// Body: { items: [{ source: 'CSO' | 'CSO_AUTO' | 'CRM', id?: number, orderCode?: string }] }
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

export async function POST(req: Request) {
  const key = process.env.WMS_SYNC_KEY ?? '';
  const given = req.headers.get('x-wms-key') ?? '';
  if (!key || key.length !== given.length || !timingSafeEqual(Buffer.from(key), Buffer.from(given))) {
    return json({ ok: false, message: 'Tidak berwenang.' }, 401);
  }
  let items: PosChange[] = [];
  try {
    const body = (await req.json()) as { items?: PosChange[] };
    items = Array.isArray(body.items) ? body.items.slice(0, 1000) : [];
  } catch {
    return json({ ok: false, message: 'Body tidak valid.' }, 400);
  }
  if (!items.length) return json({ ok: true, data: null, message: 'Tidak ada perubahan.' });
  try {
    const r = await syncFromPos(items.map((i) => ({ source: String(i.source ?? ''), id: Number(i.id) || undefined, orderCode: i.orderCode ? String(i.orderCode) : undefined })));
    if (r.statusBerubah || r.resiDilepas || r.baru) {
      console.log(`[pos-status] ${r.statusBerubah} status berubah, ${r.resiDilepas} resi dilepas, ${r.baru} pesanan baru`);
    }
    return json({ ok: true, data: r });
  } catch (e) {
    console.error('[pos-status] gagal:', e);
    return json({ ok: false, message: e instanceof Error ? e.message : 'Gagal sinkron status.' }, 500);
  }
}
