// Inbound RTS (retur): resi di-scan -> isi pesanan dibaca dari POS -> tiap barang diisi jumlah good & bad.
//  - Leader: langsung APPROVED (stok bertambah). Status POS tidak diubah WMS: Admin mengubahnya ke RTS di POS.
//  - Packer: PENDING; stok baru bertambah saat Leader approve (good/bad boleh dikoreksi).
//  - Resi yang tidak ada di POS: input manual, hanya menambah stok.
// Pesanan harus Shipped atau sudah RTS di POS. Input Retur di POS tidak menambah stok, jadi pesanan yang sudah
// rts di POS tetap boleh dicatat di sini (sekali).

import type { Prisma } from '@prisma/client';
import prisma from './db';
import { HttpError } from './auth';
import { CAN } from './access';
import { dateOnly, todayInput } from './format';
import { nextReturKode } from './kode';
import {
  applyPosStock, fetchPosOrders, getStockItem, isItemType, isSource, listWarehouses, pastikanBisaRetur, posOrderIdsByCode, posOrdersByAwb, sumberAktif, warehouseId, warehouseInfo,
  type ItemType, type PosOrder, type Source,
} from './pos';
import { bersihKode } from './scan';
import type { SessionUser } from './session';
import { transaksi } from './transaksi';
import type { HasilCekRetur, PesananRetur } from './types';

type Tx = Prisma.TransactionClient;
type Barang = { itemType: string; productId: number; productSku: string; productName: string; qty: number; qtyGood: number; qtyBad: number };
type Jumlah = Map<string, { itemType: ItemType; productId: number; good: number; bad: number }>; // kunci "product:1" / "gift:30"

export const returInclude = {
  items: { orderBy: { id: 'asc' } },
  createdBy: { select: { id: true, name: true } },
  confirmedBy: { select: { name: true } },
} satisfies Prisma.ReturRtsInclude;

const DOBEL = 'Paket ini baru saja dicatat sebagai retur oleh orang lain.';
const kunciPesanan = (source: string, id: number) => `${source}:${id}`;
const kunciManual = (resi: string) => `AWB:${resi.toUpperCase()}`;
const kunciBarang = (i: { itemType: string; productId: number }) => `${i.itemType}:${i.productId}`;
const namaBarang = (i: { itemType: string; productName: string }) => (i.itemType === 'gift' && !/^hadiah\b/i.test(i.productName) ? `Hadiah ${i.productName}` : i.productName);

/** Barang yang sama di beberapa baris pesanan digabung. Barang yang tidak terdaftar di master POS dipisah (tidak punya stok). */
export function isiPesanan(o: PosOrder): PesananRetur {
  const items = new Map<string, PesananRetur['items'][number]>();
  const tanpaStok: string[] = [];
  for (const i of o.items) {
    const itemType: ItemType = i.is_gift ? 'gift' : 'product';
    const productId = i.is_gift ? i.gift_id : i.product_id;
    if (i.qty <= 0) continue;
    if (!productId) {
      tanpaStok.push(`${i.qty}× ${i.product_name}`);
      continue;
    }
    const k = kunciBarang({ itemType, productId });
    const ada = items.get(k);
    if (ada) ada.qty += i.qty;
    else items.set(k, { itemType, productId, productName: i.product_name, sku: i.sku, qty: i.qty });
  }
  return {
    source: o.source, posOrderId: o.id, orderCode: o.order_code, noResi: o.tracking_number?.trim() || null, customerName: o.customer_name,
    courierName: o.courier_name, posStatus: o.order_status, items: [...items.values()], tanpaStok, stokUtuh: o.mp?.stok === 'none',
  };
}

async function sudahAda(where: Prisma.ReturRtsWhereInput[]): Promise<string | null> {
  const r = await prisma.returRts.findFirst({ where: { OR: where }, include: { createdBy: { select: { name: true } } } });
  return r && `Sudah dicatat sebagai retur ${r.kode} oleh ${r.createdBy.name}${r.status === 'PENDING' ? ', menunggu approval Leader' : ', stoknya sudah masuk'}.`;
}

/** Alasan pesanan ini tidak boleh diretur di sini, atau null. */
async function alasanTolak(o: PosOrder): Promise<string | null> {
  const resi = o.tracking_number?.trim();
  const dobel = await sudahAda([{ kunci: kunciPesanan(o.source, o.id) }, ...(resi ? [{ noResi: resi }] : [])]);
  if (dobel) return dobel;
  if (o.warehouse_id !== warehouseId()) {
    const asal = (await listWarehouses()).find((w) => w.id === o.warehouse_id)?.name ?? 'gudang yang tidak diketahui';
    return `Pesanan ${o.order_code} dikirim dari ${asal}. Di sini hanya retur untuk ${(await warehouseInfo()).name}.`;
  }
  if (o.order_status !== 'shipped' && o.order_status !== 'rts') {
    return `Status pesanan ${o.order_code} di POS adalah ${o.order_status}, bukan Shipped / RTS. Cek dulu status pesanannya di POS.`;
  }
  return null;
}

/** Cari paket retur dari barcode: Order ID (label internal), lalu nomor resi di POS. Tidak menyimpan apa pun. */
export async function cekRetur(mentah: string): Promise<HasilCekRetur> {
  const kode = bersihKode(mentah);
  if (!kode) return { hasil: 'DITOLAK', kode, pesan: 'Barcode kosong, scan ulang.' };
  // Order ID didahulukan: resi pesanan lain di POS bisa salah diisi Order ID ini
  const temuan: { source: Source; id: number }[] = [];
  for (const source of await sumberAktif()) {
    for (const id of (await posOrderIdsByCode(source, [kode])).values()) temuan.push({ source, id });
  }
  if (!temuan.length) temuan.push(...(await posOrdersByAwb(kode)));
  if (!temuan.length) {
    const dobel = await sudahAda([{ noResi: kode }]);
    if (dobel) return { hasil: 'DITOLAK', kode, pesan: dobel };
    return { hasil: 'TIDAK_DITEMUKAN', kode, pesan: 'Resi tidak ditemukan di POS. Pastikan yang di-scan barcode nomor resi. Kalau sudah benar, isi manual.' };
  }
  if (new Set(temuan.map((x) => kunciPesanan(x.source, x.id))).size > 1) {
    return { hasil: 'DITOLAK', kode, pesan: 'Resi ini dipakai lebih dari satu pesanan di POS. Ketik Order ID-nya, atau perbaiki nomor resinya di POS.' };
  }

  const [o] = await fetchPosOrders(temuan[0].source, { ids: [temuan[0].id] });
  if (!o) return { hasil: 'DITOLAK', kode, pesan: 'Pesanan baru saja dihapus dari POS.' };
  const order = isiPesanan(o);
  const tolak = await alasanTolak(o);
  if (tolak) return { hasil: 'DITOLAK', kode, pesan: tolak, order };
  if (!order.items.length) return { hasil: 'DITOLAK', kode, pesan: 'Barang di pesanan ini tidak terdaftar di master produk / hadiah POS.', order };
  return { hasil: 'OK', kode, pesan: '', order };
}

/** [{ itemType, productId, good, bad }] dari browser. Baris barang yang sama dijumlahkan. */
function bacaJumlah(items: unknown): Jumlah {
  if (!Array.isArray(items) || !items.length || items.length > 50) throw new HttpError(400, 'Barang retur belum diisi.');
  const out: Jumlah = new Map();
  for (const i of items as ({ itemType?: unknown; productId?: unknown; good?: unknown; bad?: unknown } | null)[]) {
    const itemType = i?.itemType;
    const [productId, good, bad] = [Number(i?.productId), Number(i?.good ?? 0), Number(i?.bad ?? 0)];
    if (!isItemType(itemType) || !Number.isInteger(productId) || productId <= 0) throw new HttpError(400, 'Pilih produk atau hadiahnya dulu.');
    if (![good, bad].every((n) => Number.isInteger(n) && n >= 0 && n <= 100000)) throw new HttpError(400, 'Jumlah good dan bad harus angka bulat, minimal 0.');
    const ada = out.get(kunciBarang({ itemType, productId }));
    out.set(kunciBarang({ itemType, productId }), { itemType, productId, good: good + (ada?.good ?? 0), bad: bad + (ada?.bad ?? 0) });
  }
  return out;
}

/** Cocokkan good/bad dengan isi paket: tidak boleh lebih; kalau kurang wajib ada keterangan. */
function isiJumlah<T extends Omit<Barang, 'qtyGood' | 'qtyBad'>>(barang: T[], jumlah: Jumlah, keterangan: string | null) {
  if ([...jumlah.keys()].some((k) => !barang.some((b) => kunciBarang(b) === k))) throw new HttpError(400, 'Ada barang yang bukan isi paket ini. Scan ulang resinya.');
  const hasil = barang.map((b) => {
    const { good, bad } = jumlah.get(kunciBarang(b)) ?? { good: 0, bad: 0 };
    if (good + bad > b.qty) throw new HttpError(400, `${namaBarang(b)}: good + bad = ${good + bad}, padahal isinya hanya ${b.qty} pcs.`);
    if (good + bad < b.qty && !keterangan) throw new HttpError(400, `${namaBarang(b)}: baru ${good + bad} dari ${b.qty} pcs. Kalau barangnya memang kurang, isi keterangannya.`);
    return { ...b, qtyGood: good, qtyBad: bad };
  });
  if (!hasil.some((b) => b.qtyGood + b.qtyBad > 0)) throw new HttpError(400, 'Isi jumlah good atau bad minimal 1 pcs.');
  return hasil;
}

/** Stok masuk (status POS dicek, tidak diubah). Selalu di transaksi yang sama dengan status retur APPROVED. */
async function terapkan(tx: Tx, r: { kode: string; noResi: string | null; source: string | null; posOrderId: number | null; orderCode: string | null }, items: Barang[], me: SessionUser) {
  if (r.source && isSource(r.source) && r.posOrderId) await pastikanBisaRetur(tx, r.source, r.posOrderId);
  const asal = [r.orderCode && `pesanan ${r.orderCode}`, r.noResi && `resi ${r.noResi}`].filter(Boolean).join(', ');
  // Urutan tetap, supaya dua retur serentak mengunci baris stok dengan urutan yang sama
  for (const i of [...items].sort((a, b) => a.itemType.localeCompare(b.itemType) || a.productId - b.productId)) {
    for (const [stockType, delta] of [['good', i.qtyGood], ['bad', i.qtyBad]] as const) {
      if (!delta) continue;
      await applyPosStock(tx, {
        itemType: i.itemType === 'gift' ? 'gift' : 'product', itemId: i.productId, stockType, delta, refKode: r.kode, jenis: stockType === 'good' ? 'RTS_GOOD' : 'RTS_BAD',
        userId: me.id, username: me.username, keterangan: `Retur kondisi ${stockType === 'good' ? 'bagus' : 'rusak'}, ${asal}`,
      });
    }
  }
}

export type InputRetur = { metode?: unknown; source?: unknown; posOrderId?: unknown; noResi?: unknown; tanggal?: unknown; items?: unknown; keterangan?: unknown };

export async function simpanRetur(body: InputRetur, me: SessionUser) {
  const keterangan = String(body.keterangan ?? '').trim().slice(0, 500) || null;
  const jumlah = bacaJumlah(body.items);
  let data: Pick<Prisma.ReturRtsUncheckedCreateInput, 'kunci' | 'metode' | 'noResi' | 'source' | 'posOrderId' | 'orderCode' | 'customerName' | 'courierName' | 'tanggal'>;
  let barang: Barang[];

  if (body.metode === 'SCAN') {
    const source = String(body.source);
    const id = Number(body.posOrderId);
    if (!isSource(source) || !Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Pesanan tidak valid, scan ulang resinya.');
    // Isi pesanan dibaca ulang dari POS, tidak memakai kiriman browser
    const [o] = await fetchPosOrders(source, { ids: [id] });
    if (!o) throw new HttpError(404, 'Pesanan tidak ditemukan di POS.');
    const tolak = await alasanTolak(o);
    if (tolak) throw new HttpError(409, tolak);
    const p = isiPesanan(o);
    barang = isiJumlah(p.items.map((i) => ({ itemType: i.itemType, productId: i.productId, productSku: (i.sku ?? '-').slice(0, 100), productName: i.productName.slice(0, 150), qty: i.qty })), jumlah, keterangan);
    data = {
      kunci: kunciPesanan(source, id), metode: 'SCAN', noResi: p.noResi, source, posOrderId: id, orderCode: p.orderCode,
      customerName: p.customerName.slice(0, 150), courierName: p.courierName, tanggal: dateOnly(todayInput()),
    };
  } else {
    const noResi = bersihKode(String(body.noResi ?? ''));
    if (!noResi) throw new HttpError(400, 'No. AWB retur wajib diisi.');
    const tanggal = String(body.tanggal ?? '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || Number.isNaN(dateOnly(tanggal).getTime())) throw new HttpError(400, 'Tanggal wajib diisi.');
    if (tanggal > todayInput()) throw new HttpError(400, 'Tanggal retur tidak boleh lebih dari hari ini.');
    const cek = await cekRetur(noResi);
    if (cek.hasil === 'OK') throw new HttpError(409, `Resi ${noResi} ada di POS (pesanan ${cek.order!.orderCode}). Scan resinya, jangan diisi manual.`);
    if (cek.hasil === 'DITOLAK') throw new HttpError(409, cek.pesan);
    barang = [];
    for (const j of jumlah.values()) {
      const item = await getStockItem(j.itemType, j.productId);
      if (!item) throw new HttpError(404, 'Produk / hadiah tidak ditemukan di POS.');
      if (j.good + j.bad <= 0) throw new HttpError(400, `Jumlah ${item.name} minimal 1 pcs.`);
      barang.push({ itemType: j.itemType, productId: j.productId, productSku: (item.sku ?? '-').slice(0, 100), productName: item.name.slice(0, 150), qty: j.good + j.bad, qtyGood: j.good, qtyBad: j.bad });
    }
    data = { kunci: kunciManual(noResi), metode: 'MANUAL', noResi, tanggal: dateOnly(tanggal) };
  }

  const langsung = CAN.approveRts(me.role);
  return transaksi(async (tx) => {
    const r = await tx.returRts.create({
      data: {
        ...data, kode: await nextReturKode(tx), keterangan, createdById: me.id, items: { create: barang },
        ...(langsung ? { status: 'APPROVED' as const, confirmedById: me.id, confirmedAt: new Date() } : {}),
      },
      include: returInclude,
    });
    if (langsung) await terapkan(tx, r, barang, me);
    return r;
  }, DOBEL);
}

/** Leader menyetujui retur dari Packer, boleh sambil mengoreksi good/bad. Jejak koreksinya masuk catatanWh. */
export async function approveRetur(id: number, body: { items?: unknown; catatan?: unknown }, me: SessionUser) {
  const jumlah = bacaJumlah(body.items);
  const catatan = String(body.catatan ?? '').trim().slice(0, 500);
  return transaksi(async (tx) => {
    const r = await tx.returRts.findUnique({ where: { id }, include: { items: true } });
    if (!r) throw new HttpError(404, 'Data retur tidak ditemukan.');
    if (r.status !== 'PENDING') throw new HttpError(409, `Retur ${r.kode} sudah disetujui sebelumnya.`);
    const items = isiJumlah(r.items, jumlah, r.keterangan || catatan || null);
    const koreksi = items.flatMap((b, n) => {
      const a = r.items[n];
      return a.qtyGood === b.qtyGood && a.qtyBad === b.qtyBad ? [] : [`${namaBarang(a)} good ${a.qtyGood} → ${b.qtyGood}, bad ${a.qtyBad} → ${b.qtyBad}`];
    });
    // Kunci: hanya berhasil kalau masih PENDING
    const lock = await tx.returRts.updateMany({
      where: { id, status: 'PENDING' },
      data: {
        status: 'APPROVED', confirmedById: me.id, confirmedAt: new Date(),
        catatanWh: [catatan, koreksi.length && `Dikoreksi: ${koreksi.join('; ')}`].filter(Boolean).join(' | ') || null,
      },
    });
    if (lock.count !== 1) throw new HttpError(409, `Retur ${r.kode} sudah disetujui sebelumnya.`);
    for (const i of items) await tx.returItem.update({ where: { id: i.id }, data: { qtyGood: i.qtyGood, qtyBad: i.qtyBad } });
    await terapkan(tx, r, items, me);
    return tx.returRts.findUniqueOrThrow({ where: { id }, include: returInclude });
  }, DOBEL);
}

/** Hapus retur PENDING (salah input): Leader, atau Packer yang membuatnya. Stok & POS memang belum berubah. */
export async function hapusRetur(id: number, me: SessionUser) {
  const r = await prisma.returRts.findUnique({ where: { id } });
  if (!r) throw new HttpError(404, 'Data retur tidak ditemukan.');
  if (!CAN.approveRts(me.role) && r.createdById !== me.id) throw new HttpError(403, 'Anda hanya bisa menghapus retur yang Anda input sendiri.');
  const { count } = await prisma.returRts.deleteMany({ where: { id, status: 'PENDING' } });
  if (!count) throw new HttpError(409, `Retur ${r.kode} sudah disetujui, tidak bisa dihapus.`);
  return r.kode;
}
