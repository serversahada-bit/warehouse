// Lapisan akses database POS (master produk, stok, pesanan, resi).
//
// WMS dan POS berada di server MySQL yang sama, jadi tabel POS diakses lintas-database
// (`posdb`.`tabel`) lewat koneksi Prisma WMS. Hasilnya: perubahan stok POS + catatan WMS
// bisa berjalan dalam SATU transaksi yang atomik (semua tabel InnoDB).
//
// Prinsip aman: WMS hanya MENGUBAH stok (warehouse_stock / warehouse_gift_stock: stock & bad_stock) dan menambah
// baris inventory_adjustments. Resi dan status pesanan tidak pernah ditulis WMS: Admin mengisi resi dan mengubah
// status (Ready To Ship, Shipped, RTS) di POS; WMS hanya menarik pesanan yang sudah Ready To Ship.
// Tidak ada kolom/data lama POS yang dihapus.
//
// Barang stok ada dua jenis (sama seperti POS): produk (products + warehouse_stock) dan
// hadiah (gifts + warehouse_gift_stock). Bundle tidak punya stok sendiri: POS memecahnya
// menjadi item produk saat pesanan dibuat, jadi gudang cukup membaca item produknya.

import type { Prisma, PrismaClient } from '@prisma/client';
import prisma from './db';
import { HttpError } from './auth';
import { MARKETPLACE } from './types';

type Db = PrismaClient | Prisma.TransactionClient;

export function posDbName(): string {
  const n = process.env.POS_DB_NAME?.trim() ?? '';
  if (!/^[A-Za-z0-9_]+$/.test(n)) throw new Error('POS_DB_NAME belum diisi / tidak valid di .env.local');
  return n;
}

/** Nama tabel POS lengkap: `posdb`.`tabel` (tabel hanya dari daftar internal, bukan input user). */
export function t(table: string): string {
  if (!/^[a-z_]+$/.test(table)) throw new Error(`Nama tabel tidak valid: ${table}`);
  return `\`${posDbName()}\`.\`${table}\``;
}

export function warehouseId(): number {
  return Number(process.env.POS_WAREHOUSE_ID) || 1;
}

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v));

/**
 * Semua query mentah lewat sini. MySQL 8/9 (server) mengirim BIGINT untuk banyak ekspresi (CASE, COALESCE, IF, COUNT,
 * UNIX_TIMESTAMP) yang di MariaDB (laptop) masih INT, dan Prisma meneruskannya sebagai BigInt. Akibatnya ID tidak cocok
 * lagi (2n !== 2) dan Prisma menolak BigInt untuk kolom Int. Nilainya ID / jumlah, jauh di bawah batas aman Number.
 */
export async function rawRows<T = unknown>(db: Db, sql: string, ...params: unknown[]): Promise<T> {
  const rows = await db.$queryRawUnsafe<Record<string, unknown>[]>(sql, ...params);
  for (const r of rows) for (const k of Object.keys(r)) if (typeof r[k] === 'bigint') r[k] = Number(r[k]);
  return rows as T;
}

// ---------------------------------------------------------------- Produk

export type PosProduct = {
  id: number;
  product_name: string;
  product_code: string | null;
  sku: string | null;
  price: number;
  weight_gram: number;
  status: 'active' | 'inactive';
  image_url: string | null;
  stock: number;
  bad_stock: number;
};

type ProductRow = Omit<PosProduct, 'price' | 'weight_gram' | 'stock' | 'bad_stock'> & {
  price: bigint | number | null; weight_gram: number | null; stock: bigint | number | null; bad_stock: bigint | number | null;
};

function mapProduct(r: ProductRow): PosProduct {
  return { ...r, price: num(r.price), weight_gram: num(r.weight_gram), stock: num(r.stock), bad_stock: num(r.bad_stock) };
}

const PRODUCT_SELECT = (whereSql: string) => `
  SELECT p.id, p.product_name, p.product_code, p.sku, p.price, p.weight_gram, p.status, p.image_url,
         COALESCE(ws.stock, 0) AS stock, COALESCE(ws.bad_stock, 0) AS bad_stock
  FROM ${t('products')} p
  LEFT JOIN ${t('warehouse_stock')} ws ON ws.product_id = p.id AND ws.warehouse_id = ?
  ${whereSql}`;

export async function listProducts(opts: { q?: string; status?: 'active' | 'inactive' | 'all' } = {}, db: Db = prisma) {
  const params: unknown[] = [warehouseId()];
  const where: string[] = [];
  const status = opts.status ?? 'active';
  if (status !== 'all') {
    where.push('p.status = ?');
    params.push(status);
  }
  if (opts.q) {
    where.push('(p.product_name LIKE ? OR p.sku LIKE ? OR p.product_code LIKE ?)');
    const like = `%${opts.q}%`;
    params.push(like, like, like);
  }
  const rows = await rawRows<ProductRow[]>(db,
    PRODUCT_SELECT(where.length ? `WHERE ${where.join(' AND ')}` : '') + ' ORDER BY p.id ASC',
    ...params,
  );
  return rows.map(mapProduct);
}

export async function getProduct(id: number, db: Db = prisma): Promise<PosProduct | null> {
  const rows = await rawRows<ProductRow[]>(db, PRODUCT_SELECT('WHERE p.id = ?'), warehouseId(), id);
  return rows[0] ? mapProduct(rows[0]) : null;
}

export type ProductInput = {
  product_name: string;
  product_code: string | null;
  sku: string;
  price: number;
  weight_gram: number;
  status: 'active' | 'inactive';
  image_url: string | null;
};

/** Validasi sama dengan POS (/api/products): Nama Produk & SKU wajib, SKU unik. */
export async function assertSkuFree(sku: string, exceptId?: number, db: Db = prisma) {
  const rows = await rawRows<{ n: bigint }[]>(db,
    `SELECT COUNT(*) AS n FROM ${t('products')} WHERE sku = ?${exceptId ? ' AND id <> ?' : ''}`,
    ...(exceptId ? [sku, exceptId] : [sku]),
  );
  if (num(rows[0]?.n) > 0) throw new HttpError(400, 'SKU sudah terdaftar untuk produk lain.');
}

export async function createProduct(p: ProductInput, db: Db = prisma): Promise<number> {
  await assertSkuFree(p.sku, undefined, db);
  await db.$executeRawUnsafe(
    `INSERT INTO ${t('products')} (product_name, product_code, sku, price, weight_gram, status, image_url, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NOW(), NOW())`,
    p.product_name, p.product_code, p.sku, p.price, p.weight_gram, p.status, p.image_url,
  );
  const rows = await rawRows<{ id: bigint }[]>(db, `SELECT id FROM ${t('products')} WHERE sku = ? LIMIT 1`, p.sku);
  return num(rows[0]?.id);
}

export async function updateProduct(id: number, p: ProductInput, db: Db = prisma) {
  await assertSkuFree(p.sku, id, db);
  const n = await db.$executeRawUnsafe(
    `UPDATE ${t('products')} SET product_name = ?, product_code = ?, sku = ?, price = ?, weight_gram = ?, status = ?, image_url = ?, updated_at = NOW()
     WHERE id = ?`,
    p.product_name, p.product_code, p.sku, p.price, p.weight_gram, p.status, p.image_url, id,
  );
  if (!n) throw new HttpError(404, 'Produk tidak ditemukan di POS.');
}

// ---------------------------------------------------------------- Hadiah (gifts)

export type PosGift = {
  id: number;
  gift_name: string;
  linked_product: string | null; // Produk Utama (gifts.product_id)
  linked_product_id: number | null;
  sku: string | null;
  price: number;
  weight_gram: number;
  status: 'active' | 'inactive';
  image_url: string | null;
  stock: number;
  bad_stock: number;
};

type GiftRow = Omit<PosGift, 'price' | 'weight_gram' | 'stock' | 'bad_stock'> & {
  price: bigint | number | null; weight_gram: number | null; stock: bigint | number | null; bad_stock: bigint | number | null;
};

function mapGift(r: GiftRow): PosGift {
  return { ...r, price: num(r.price), weight_gram: num(r.weight_gram), stock: num(r.stock), bad_stock: num(r.bad_stock) };
}

/** gifts.product_id = Produk Utama: stok hadiah diambil dari stok produk itu lewat Alokasi Hadiah di POS. Versi POS lama belum punya kolomnya. */
const giftSelect = async (whereSql: string) => `
  SELECT g.id, g.gift_name, ${(await hasColumn('gifts', 'product_id')) ? `g.product_id AS linked_product_id, (SELECT lp.product_name FROM ${t('products')} lp WHERE lp.id = g.product_id)` : 'NULL AS linked_product_id, NULL'} AS linked_product, g.sku, g.price, g.weight_gram, g.status, g.image_url,
         COALESCE(ws.stock, 0) AS stock, COALESCE(ws.bad_stock, 0) AS bad_stock
  FROM ${t('gifts')} g
  LEFT JOIN ${t('warehouse_gift_stock')} ws ON ws.gift_id = g.id AND ws.warehouse_id = ?
  ${whereSql}`;

/** Master hadiah POS + stok gudang ini. Master hadiah dikelola di POS (WMS hanya membaca & mengubah stok). */
export async function listGifts(opts: { q?: string; status?: 'active' | 'inactive' | 'all' } = {}, db: Db = prisma) {
  const params: unknown[] = [warehouseId()];
  const where: string[] = [];
  const status = opts.status ?? 'active';
  if (status !== 'all') {
    where.push('g.status = ?');
    params.push(status);
  }
  if (opts.q) {
    where.push('(g.gift_name LIKE ? OR g.sku LIKE ?)');
    const like = `%${opts.q}%`;
    params.push(like, like);
  }
  const rows = await rawRows<GiftRow[]>(db,
    (await giftSelect(where.length ? `WHERE ${where.join(' AND ')}` : '')) + ' ORDER BY g.gift_name ASC',
    ...params,
  );
  return rows.map(mapGift);
}

export async function getGift(id: number, db: Db = prisma): Promise<PosGift | null> {
  const rows = await rawRows<GiftRow[]>(db, await giftSelect('WHERE g.id = ?'), warehouseId(), id);
  return rows[0] ? mapGift(rows[0]) : null;
}

// ---------------------------------------------------------------- Barang stok (produk / hadiah)

export type ItemType = 'product' | 'gift';

export function isItemType(v: unknown): v is ItemType {
  return v === 'product' || v === 'gift';
}

/** Bentuk seragam produk/hadiah untuk request, RTS, dan movement. */
export type StockItem = {
  itemType: ItemType;
  id: number;
  name: string;
  sku: string | null;
  code: string | null; // product_code (hadiah tidak punya)
  status: 'active' | 'inactive';
  stock: number;
  bad_stock: number;
  linkedProduct: string | null; // hanya hadiah, lihat giftSelect
};

/** Hadiah yang stoknya diambil dari Produk Utama tidak boleh ditambah lewat inbound (aturan yang sama dengan POS). */
export function assertBolehInbound(item: StockItem) {
  if (item.linkedProduct) {
    throw new HttpError(400, `Stok hadiah ${item.name} diambil dari produk "${item.linkedProduct}". Ajukan inbound untuk produknya, lalu pindahkan lewat Alokasi Hadiah di POS.`);
  }
}

export async function getStockItem(itemType: ItemType, id: number, db: Db = prisma): Promise<StockItem | null> {
  if (itemType === 'gift') {
    const g = await getGift(id, db);
    return g && { itemType, id: g.id, name: g.gift_name, sku: g.sku, code: null, status: g.status, stock: g.stock, bad_stock: g.bad_stock, linkedProduct: g.linked_product };
  }
  const p = await getProduct(id, db);
  return p && { itemType, id: p.id, name: p.product_name, sku: p.sku, code: p.product_code, status: p.status, stock: p.stock, bad_stock: p.bad_stock, linkedProduct: null };
}

const STOCK_TABLE: Record<ItemType, { table: string; idCol: string; touch: string }> = {
  product: { table: 'warehouse_stock', idCol: 'product_id', touch: ', updated_at = NOW()' },
  gift: { table: 'warehouse_gift_stock', idCol: 'gift_id', touch: '' }, // tabel hadiah POS tidak punya updated_at
};

// ---------------------------------------------------------------- Stok

export type StockChange = {
  itemType: ItemType;
  itemId: number; // products.id atau gifts.id
  stockType: 'good' | 'bad';
  delta: number; // + masuk, - keluar
  refKode: string; // ID dokumen WMS (kode request / RTS)
  jenis: 'INBOUND' | 'OUTBOUND' | 'RTS_GOOD' | 'RTS_BAD' | 'BATAL' | 'OPNAME';
  keterangan?: string | null;
  userId: number;
  username: string;
};

/**
 * Ubah stok gudang di POS secara atomik (HARUS dipanggil di dalam prisma.$transaction):
 *  1. kunci baris warehouse_stock / warehouse_gift_stock (SELECT ... FOR UPDATE)
 *  2. tolak kalau stok jadi minus
 *  3. update stok + catat inventory_adjustments (riwayat stok POS, item_type product/gift)
 *  4. catat StockMovement WMS (unik per refKode+barang+jenis stok -> tidak bisa dieksekusi dua kali)
 */
export async function applyPosStock(tx: Prisma.TransactionClient, c: StockChange) {
  const item = await getStockItem(c.itemType, c.itemId, tx);
  if (!item) throw new HttpError(404, `${c.itemType === 'gift' ? 'Hadiah' : 'Produk'} tidak ditemukan di POS.`);
  const wh = warehouseId();
  const col = c.stockType === 'good' ? 'stock' : 'bad_stock';
  const st = STOCK_TABLE[c.itemType];

  await tx.$executeRawUnsafe(`INSERT IGNORE INTO ${t(st.table)} (${st.idCol}, warehouse_id) VALUES (?, ?)`, c.itemId, wh);
  const rows = await rawRows<{ stock: number; bad_stock: number }[]>(tx,
    `SELECT stock, bad_stock FROM ${t(st.table)} WHERE ${st.idCol} = ? AND warehouse_id = ? FOR UPDATE`,
    c.itemId, wh,
  );
  const before = num(rows[0]?.[col]);
  const after = before + c.delta;
  if (after < 0) {
    throw new HttpError(409, `Stok ${c.stockType === 'good' ? 'good' : 'bad'} ${item.name} tidak cukup (tersedia ${before}, butuh ${-c.delta}).`);
  }

  await tx.$executeRawUnsafe(
    `UPDATE ${t(st.table)} SET ${col} = ?${st.touch} WHERE ${st.idCol} = ? AND warehouse_id = ?`,
    after, c.itemId, wh,
  );
  const reason = `[WMS ${c.refKode}] ${c.keterangan ?? c.jenis} (oleh ${c.username})`.slice(0, 255);
  await tx.$executeRawUnsafe(
    `INSERT INTO ${t('inventory_adjustments')}
       (item_type, item_id, stock_type, warehouse_id, quantity_before, quantity_change, quantity_after, reason, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NOW())`,
    c.itemType, c.itemId, c.stockType, wh, before, c.delta, after, reason,
  );
  const idRow = await rawRows<{ id: bigint }[]>(tx, 'SELECT LAST_INSERT_ID() AS id');
  const adjustmentId = num(idRow[0]?.id);

  await tx.stockMovement.create({
    data: {
      itemType: c.itemType,
      productId: c.itemId,
      productSku: (item.sku ?? '-').slice(0, 100),
      productName: item.name.slice(0, 150),
      warehouseId: wh,
      jenis: c.jenis,
      stockType: c.stockType,
      qtyChange: c.delta,
      qtyBefore: before,
      qtyAfter: after,
      refKode: c.refKode,
      keterangan: c.keterangan ?? null,
      userId: c.userId,
      posAdjustmentId: adjustmentId,
    },
  });
  return { before, after, adjustmentId, item };
}

/** Riwayat stok produk/hadiah di gudang ini, langsung dari POS (termasuk penyesuaian dari POS sendiri). */
export async function stockHistory(itemType: ItemType, itemId: number) {
  const rows = await rawRows<
    { id: number; stock_type: string; quantity_before: number; quantity_change: number; quantity_after: number; reason: string | null; created_ts: number | string; created_by_name: string | null }[]
  >(prisma,
    // UNIX_TIMESTAMP -> waktu absolut (kolom POS menyimpan jam WIB); dibaca mentah, jam WIB dikira UTC (+7 jam saat ditampilkan).
    `SELECT ia.id, ia.stock_type, ia.quantity_before, ia.quantity_change, ia.quantity_after, ia.reason,
            UNIX_TIMESTAMP(ia.created_at) AS created_ts, u.name AS created_by_name
     FROM ${t('inventory_adjustments')} ia
     LEFT JOIN ${t('users')} u ON u.id = ia.created_by
     WHERE ia.item_type = ? AND ia.item_id = ? AND ia.warehouse_id = ?
     ORDER BY ia.created_at ASC, ia.id ASC`,
    itemType, itemId, warehouseId(),
  );
  return rows.map(({ created_ts, ...r }) => ({ ...r, created_at: new Date(Number(created_ts) * 1000) }));
}

export type StockOut = { order_code: string; order_status: string; sumber: string; qty: number; tracking_number: string | null; created_at: Date };

/**
 * Stok keluar karena pesanan POS di gudang ini. POS memotong stok saat pesanan dibuat tanpa mencatatnya di
 * inventory_adjustments, jadi dibaca dari item pesanan. Pesanan batal tetap ikut: POS tidak mengembalikan stoknya.
 * Pesanan marketplace hanya yang stoknya sedang terpotong; yang batal sudah dikembalikan POS.
 */
export async function stockOutByOrders(itemType: ItemType, itemId: number): Promise<StockOut[]> {
  const out: StockOut[] = [];
  for (const s of Object.values(SOURCES)) {
    for (const items of s.items) {
      const rows = await rawRows<(Omit<StockOut, 'created_at' | 'qty' | 'sumber'> & { qty: unknown; created_ts: number | string })[]>(prisma,
        `SELECT o.order_code, o.order_status, SUM(oi.qty) AS qty, UNIX_TIMESTAMP(o.created_at) AS created_ts,
                (SELECT MAX(NULLIF(sh.tracking_number, '')) FROM ${t(s.ship)} sh WHERE sh.order_id = o.id) AS tracking_number
         FROM ${t(items)} oi JOIN ${t(s.orders)} o ON o.id = oi.order_id
         WHERE o.warehouse_id = ? AND oi.qty > 0 AND ${itemType === 'product' ? 'COALESCE(oi.is_gift, 0) = 0 AND oi.product_id = ?' : `oi.is_gift = 1 AND ${giftIdOf('oi')} = ?`}
         GROUP BY o.id, o.order_code, o.order_status, o.created_at`,
        warehouseId(), itemId,
      );
      const sumber = items.endsWith('_resend') ? `${s.label} (kirim ulang)` : s.label;
      for (const { created_ts, qty, ...r } of rows) out.push({ ...r, sumber, qty: num(qty), created_at: new Date(Number(created_ts) * 1000) });
    }
  }
  if (itemType === 'product' && (await sumberAktif()).includes(MARKETPLACE)) {
    const rows = await rawRows<(Omit<StockOut, 'created_at' | 'qty'> & { qty: unknown; created_ts: number | bigint })[]>(prisma,
      `SELECT o.order_code, o.order_status, o.marketplace AS sumber, SUM(oi.qty) AS qty, ${epochUtc('o.created_at')} AS created_ts, NULLIF(o.tracking_number, '') AS tracking_number
       FROM ${t(MP_ITEMS)} oi JOIN ${t(MP_ORDERS)} o ON o.id = oi.order_id
       WHERE o.warehouse_id = ? AND o.stock_state = 'deducted' AND oi.qty > 0 AND oi.product_id = ?
       GROUP BY o.id, o.order_code, o.order_status, o.marketplace, o.created_at, o.tracking_number`,
      warehouseId(), itemId,
    );
    for (const { created_ts, qty, ...r } of rows) out.push({ ...r, qty: num(qty), created_at: new Date(Number(created_ts) * 1000) });
  }
  return out;
}

// ---------------------------------------------------------------- Pesanan

export type SumberSoscom = 'CSO' | 'CSO_AUTO' | 'CRM';
export type Source = SumberSoscom | typeof MARKETPLACE;

export const SOURCES: Record<SumberSoscom, { orders: string; items: string[]; ship: string; pay: string; label: string }> = {
  CSO: { orders: 'orders', items: ['order_items', 'order_items_resend'], ship: 'shipments', pay: 'payments', label: 'CSO Akuisisi' },
  CSO_AUTO: { orders: 'orders_cso', items: ['order_items_cso'], ship: 'shipments_cso', pay: 'payments_cso', label: 'CSO' },
  CRM: { orders: 'orders_crm', items: ['order_items_crm'], ship: 'shipments_crm', pay: 'payments_crm', label: 'CRM' },
};

export const isSoscom = (s: string): s is SumberSoscom => s in SOURCES;
export const isSource = (s: string): s is Source => s === MARKETPLACE || isSoscom(s);

// Data Marketplace POS berbeda susunannya: pembeli, kurir, dan resi ada di tabel pesanannya, tidak ada hadiah, dan jamnya
// disimpan sebagai UTC di kolom DATETIME (tabel lain memakai jam server). Stoknya juga lain: hanya dipotong kalau stock_state
// = deducted, dan POS mengembalikannya sendiri saat pesanan dibatalkan sebelum dikirim.
const MP_ORDERS = 'marketplace_orders';
const MP_ITEMS = 'marketplace_order_items';
/** Batal di POS dari status ini mengembalikan stok, jadi barangnya dianggap masih di gudang (BEFORE_SHIPPED_STATUSES di POS). */
const MP_DI_GUDANG = "'pending', 'processing', 'ready_to_ship'";
const epochUtc = (kolom: string) => `TIMESTAMPDIFF(SECOND, '1970-01-01', ${kolom})`;

const tabelPesanan = (s: Source) => (s === MARKETPLACE ? MP_ORDERS : SOURCES[s].orders);

let adaMarketplace = false;
/** Semua sumber pesanan yang tabelnya ada: database POS versi lama belum punya Data Marketplace. */
export async function sumberAktif(db: Db = prisma): Promise<Source[]> {
  if (!adaMarketplace) {
    const rows = await rawRows<{ n: bigint }[]>(db, 'SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME IN (?, ?)', posDbName(), MP_ORDERS, MP_ITEMS);
    adaMarketplace = num(rows[0]?.n) === 2;
  }
  const soscom = Object.keys(SOURCES) as SumberSoscom[];
  return adaMarketplace ? [...soscom, MARKETPLACE] : soscom;
}

export type PosOrder = {
  source: Source;
  id: number;
  order_code: string;
  order_status: string;
  tanggal: Date;
  customer_name: string;
  phone: string | null;
  address: string | null;
  courier_name: string | null;
  courier_service: string | null;
  tracking_number: string | null;
  payment_method: string | null;
  total_payment: number;
  shipping_cost: number;
  notes: string | null;
  warehouse_id: number | null;
  items: PosOrderItem[];
  mp: { marketplace: string; toko: string | null; status: string | null; stok: string } | null; // hanya pesanan marketplace
};

export type PosOrderItem = {
  product_id: number | null; // products.id (null untuk hadiah)
  is_gift: boolean;
  gift_id: number | null; // gifts.id untuk hadiah
  product_name: string;
  qty: number;
  sku: string | null;
  product_code: string | null;
};

type ItemRow = {
  order_id: number; product_id: number | null; is_gift: number | bigint; gift_id: number | null;
  product_name: string; qty: number; sku: string | null; gift_sku: string | null; product_code: string | null;
};

type OrderRow = Omit<PosOrder, 'items' | 'source' | 'mp' | 'total_payment' | 'shipping_cost' | 'tanggal'> & { total_payment: bigint | number | null; shipping_cost: bigint | number | null; tanggal: number | string };

/**
 * ID hadiah dari item pesanan (is_gift = 1), yang merujuk ke tabel gifts, BUKAN products:
 *  - CRM menyimpan gifts.id di kolom product_id
 *  - CSO/CSO Auto menyimpan product_id NULL -> dicocokkan lewat nama hadiah (aktif & terbaru didahulukan)
 */
export const giftIdOf = (a: string) => `COALESCE(${a}.product_id,
  (SELECT g2.id FROM ${t('gifts')} g2 WHERE g2.gift_name = ${a}.product_name ORDER BY g2.status = 'active' DESC, g2.id DESC LIMIT 1))`;

/** Ambil pesanan POS. `status` + `warehouseIds` untuk Generate Order, atau `ids` untuk menyegarkan status pesanan yang sudah di-staging. */
export async function fetchPosOrders(source: Source, filter: { status: string; warehouseIds: number[] } | { ids: number[] }, db: Db = prisma): Promise<PosOrder[]> {
  const params: unknown[] = [];
  let where: string;
  if ('ids' in filter) {
    if (!filter.ids.length) return [];
    where = `o.id IN (${filter.ids.map(() => '?').join(',')})`;
    params.push(...filter.ids);
  } else {
    if (!filter.warehouseIds.length) return [];
    where = `o.order_status = ? AND o.warehouse_id IN (${filter.warehouseIds.map(() => '?').join(',')})`;
    params.push(filter.status, ...filter.warehouseIds);
  }
  if (source === MARKETPLACE) return pesananMarketplace(where, params, db);
  const s = SOURCES[source];
  const rows = await rawRows<OrderRow[]>(db,
    `SELECT o.id, o.order_code, o.order_status, UNIX_TIMESTAMP(COALESCE(o.processing_at, o.created_at)) AS tanggal,
            COALESCE(NULLIF(ca.receiver_name, ''), c.name, '-') AS customer_name,
            COALESCE(NULLIF(ca.whatsapp_number, ''), c.whatsapp_number) AS phone,
            NULLIF(CONCAT_WS(', ', NULLIF(ca.address, ''), NULLIF(ca.district, ''), NULLIF(ca.city, ''), NULLIF(ca.province, '')), '') AS address,
            sh.courier_name, sh.courier_service, sh.tracking_number,
            py.payment_method, o.total_payment, COALESCE(sh.shipping_cost, o.shipping_cost) AS shipping_cost, o.notes, o.warehouse_id
     FROM ${t(s.orders)} o
     LEFT JOIN ${t('customers')} c ON c.id = o.customer_id
     LEFT JOIN ${t('customer_addresses')} ca ON ca.id = o.customer_address_id
     LEFT JOIN ${t(s.ship)} sh ON sh.order_id = o.id
     LEFT JOIN ${t(s.pay)} py ON py.order_id = o.id
     WHERE ${where}
     ORDER BY o.id ASC`,
    ...params,
  );
  if (!rows.length) return [];

  const ids = rows.map((r) => r.id);
  const marks = ids.map(() => '?').join(',');
  const itemSql = s.items
    .map((it) => `SELECT x.order_id, x.product_id, x.is_gift, x.gift_id, x.product_name, x.qty,
                         p.sku, p.product_code, g.sku AS gift_sku
                  FROM (
                    SELECT oi.order_id, oi.product_name, oi.qty, COALESCE(oi.is_gift, 0) AS is_gift,
                           CASE WHEN COALESCE(oi.is_gift, 0) = 0 THEN oi.product_id END AS product_id,
                           CASE WHEN oi.is_gift = 1 THEN ${giftIdOf('oi')} END AS gift_id
                    FROM ${t(it)} oi WHERE oi.order_id IN (${marks})
                  ) x
                  LEFT JOIN ${t('products')} p ON p.id = x.product_id
                  LEFT JOIN ${t('gifts')} g ON g.id = x.gift_id`)
    .join(' UNION ALL ');
  const items = await rawRows<ItemRow[]>(db, itemSql, ...s.items.flatMap(() => ids));

  return rows.map((r) => ({
    ...r,
    source,
    mp: null,
    total_payment: num(r.total_payment),
    shipping_cost: num(r.shipping_cost),
    // UNIX_TIMESTAMP -> waktu absolut, tidak terpengaruh zona waktu server MySQL (POS menyimpan jam WIB)
    tanggal: new Date(Number(r.tanggal) * 1000),
    items: items
      .filter((i) => i.order_id === r.id)
      .map((i): PosOrderItem => {
        const isGift = num(i.is_gift) === 1;
        return {
          product_id: isGift ? null : i.product_id,
          is_gift: isGift,
          gift_id: isGift ? i.gift_id : null,
          product_name: i.product_name,
          qty: num(i.qty),
          sku: isGift ? i.gift_sku : i.sku,
          product_code: isGift ? null : i.product_code,
        };
      }),
  }));
}

type MpRow = {
  id: number; order_code: string; order_status: string; tanggal: number | bigint; customer_name: string | null; whatsapp_number: string | null; address: string | null;
  courier_name: string | null; tracking_number: string | null; payment_method: string | null; total_product_price: bigint | number | null; keterangan: string | null;
  warehouse_id: number | null; marketplace: string; store_name: string | null; marketplace_status: string | null; stock_state: string;
};

/** `where` memakai alias `o`. */
async function pesananMarketplace(where: string, params: unknown[], db: Db): Promise<PosOrder[]> {
  const rows = await rawRows<MpRow[]>(db,
    `SELECT o.id, o.order_code, o.order_status, ${epochUtc('o.processing_at')} AS tanggal, o.customer_name, o.whatsapp_number,
            NULLIF(CONCAT_WS(', ', NULLIF(o.address, ''), NULLIF(o.district, ''), NULLIF(o.city, ''), NULLIF(o.province, '')), '') AS address,
            o.courier_name, o.tracking_number, o.payment_method, o.total_product_price, o.keterangan, o.warehouse_id,
            o.marketplace, o.store_name, o.marketplace_status, o.stock_state
     FROM ${t(MP_ORDERS)} o WHERE ${where} ORDER BY o.id ASC`,
    ...params,
  );
  if (!rows.length) return [];
  const items = await rawRows<{ order_id: number; product_id: number | null; product_name: string; qty: number; sku: string | null; product_code: string | null }[]>(db,
    `SELECT oi.order_id, oi.product_id, oi.product_name, oi.qty, p.sku, p.product_code
     FROM ${t(MP_ITEMS)} oi LEFT JOIN ${t('products')} p ON p.id = oi.product_id
     WHERE oi.order_id IN (${rows.map(() => '?').join(',')}) ORDER BY oi.id`,
    ...rows.map((r) => r.id),
  );
  return rows.map((r) => ({
    source: MARKETPLACE, id: Number(r.id), order_code: r.order_code, order_status: r.order_status, tanggal: new Date(Number(r.tanggal) * 1000),
    customer_name: r.customer_name?.trim() || '-', phone: r.whatsapp_number, address: r.address, courier_name: r.courier_name, courier_service: null,
    tracking_number: r.tracking_number?.trim() || null, payment_method: r.payment_method, total_payment: num(r.total_product_price), shipping_cost: 0,
    notes: r.keterangan, warehouse_id: r.warehouse_id === null ? null : Number(r.warehouse_id),
    mp: { marketplace: r.marketplace, toko: r.store_name?.trim() || null, status: r.marketplace_status?.trim() || null, stok: r.stock_state },
    items: items.filter((i) => Number(i.order_id) === Number(r.id)).map((i) => ({
      product_id: i.product_id, is_gift: false, gift_id: null, product_name: i.product_name, qty: num(i.qty), sku: i.sku, product_code: i.product_code,
    })),
  }));
}

/** Pesanan marketplace yang Order ID atau nomor resinya ada di daftar ini (semua gudang, status apa pun). */
export async function marketplaceByKode(kode: string[]): Promise<PosOrder[]> {
  if (!kode.length || !(await sumberAktif()).includes(MARKETPLACE)) return [];
  const marks = kode.map(() => '?').join(',');
  return pesananMarketplace(`o.order_code IN (${marks}) OR o.tracking_number IN (${marks})`, [...kode, ...kode], prisma);
}

/** pcs per produk di pesanan marketplace gudang ini yang stoknya sudah dipotong POS tapi paketnya belum di-scan. */
export async function diprosesMarketplace(db: Db): Promise<{ productId: number; qty: number }[]> {
  if (!(await sumberAktif(db)).includes(MARKETPLACE)) return [];
  const rows = await rawRows<{ id: number; qty: unknown }[]>(db,
    `SELECT oi.product_id AS id, SUM(oi.qty) AS qty
     FROM ${t(MP_ITEMS)} oi JOIN ${t(MP_ORDERS)} o ON o.id = oi.order_id
     LEFT JOIN StagedOrder w ON w.source = '${MARKETPLACE}' AND w.posOrderId = o.id
     WHERE o.warehouse_id = ? AND o.stock_state = 'deducted' AND o.order_status IN (${MP_DI_GUDANG})
       AND oi.product_id IS NOT NULL AND oi.qty > 0 AND w.scannedAt IS NULL
     GROUP BY oi.product_id`,
    warehouseId(),
  );
  return rows.map((r) => ({ productId: Number(r.id), qty: num(r.qty) }));
}

/** Pesanan marketplace yang stoknya dipotong, di POS sudah dikirim, tapi tidak pernah di-scan. */
export async function lupaScanMarketplace(hari: number): Promise<{ order_code: string; order_status: string; resi: string | null; kurir: string | null; ts: number | bigint }[]> {
  if (!(await sumberAktif()).includes(MARKETPLACE)) return [];
  return rawRows(prisma,
    `SELECT o.order_code, o.order_status, ${epochUtc('o.last_update')} AS ts, NULLIF(o.tracking_number, '') AS resi, o.courier_name AS kurir
     FROM ${t(MP_ORDERS)} o LEFT JOIN StagedOrder w ON w.source = '${MARKETPLACE}' AND w.posOrderId = o.id
     WHERE o.warehouse_id = ? AND o.stock_state = 'deducted' AND o.order_status IN ('shipped', 'completed') AND w.scannedAt IS NULL
       AND o.last_update >= UTC_TIMESTAMP() - INTERVAL ? DAY
     ORDER BY o.last_update DESC LIMIT 300`,
    warehouseId(), hari,
  );
}

// ---------------------------------------------------------------- Resi & status (WMS hanya membaca, tidak menulis ke POS)

const columnCache = new Map<string, boolean>();

async function hasColumn(table: string, column: string): Promise<boolean> {
  const key = `${table}.${column}`;
  if (columnCache.has(key)) return columnCache.get(key)!;
  const rows = await rawRows<{ n: bigint }[]>(prisma,
    'SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    posDbName(), table, column,
  );
  const ok = num(rows[0]?.n) > 0;
  columnCache.set(key, ok);
  return ok;
}

/** Status pesanan POS yang ditarik ke WMS: resinya sudah diisi Admin di POS. */
export const READY_STATUS = 'ready_to_ship';

export type PosAwbOwner = { source: Source; id: number; order_code: string; order_status: string; warehouse_id: number | null; warehouse_name: string | null };

/** Pesanan POS (semua gudang & sumber) yang nomor resinya = awb. Acuan utama matching resi. */
export async function posOrdersByAwb(awb: string): Promise<PosAwbOwner[]> {
  const out: PosAwbOwner[] = [];
  for (const source of await sumberAktif()) {
    const [dari, resi] = source === MARKETPLACE
      ? [`${t(MP_ORDERS)} o`, 'o.tracking_number']
      : [`${t(SOURCES[source].ship)} sh JOIN ${t(SOURCES[source].orders)} o ON o.id = sh.order_id`, 'sh.tracking_number'];
    const rows = await rawRows<Omit<PosAwbOwner, 'source'>[]>(prisma,
      `SELECT o.id, o.order_code, o.order_status, o.warehouse_id, w.warehouse_name
       FROM ${dari}
       LEFT JOIN ${t('warehouses')} w ON w.id = o.warehouse_id
       WHERE ${resi} = ?`,
      awb,
    );
    for (const r of rows) out.push({ ...r, id: Number(r.id), source });
  }
  return out;
}

/** Kunci baris pesanan POS selama transaksi berjalan. Pesanan yang sudah dihapus / milik gudang lain ditolak. */
export async function kunciPesananPos(tx: Prisma.TransactionClient, source: Source, posOrderId: number): Promise<{ order_code: string; order_status: string }> {
  const [o] = await rawRows<{ order_code: string; order_status: string; warehouse_id: number | null }[]>(tx,
    `SELECT order_code, order_status, warehouse_id FROM ${t(tabelPesanan(source))} WHERE id = ? FOR UPDATE`, posOrderId,
  );
  if (!o) throw new HttpError(404, 'Pesanan ini sudah tidak ada di POS.');
  if (num(o.warehouse_id) !== warehouseId()) throw new HttpError(409, `Pesanan ${o.order_code} sekarang milik gudang lain di POS, tidak bisa diproses di sini.`);
  return o;
}

/**
 * Retur diterima: pesanan di POS harus berstatus Shipped atau sudah RTS. Status POS TIDAK diubah WMS; Admin
 * mengubahnya sendiri di POS, sebelum atau sesudah barangnya diterima gudang. Baris pesanan dikunci dulu.
 */
export async function pastikanBisaRetur(tx: Prisma.TransactionClient, source: Source, posOrderId: number) {
  const o = await kunciPesananPos(tx, source, posOrderId);
  if (o.order_status !== 'shipped' && o.order_status !== 'rts') {
    throw new HttpError(409, `Status pesanan ${o.order_code} di POS sekarang ${o.order_status}, bukan Shipped / RTS. Retur tidak bisa diproses.`);
  }
}

/** Status terbaru di POS untuk beberapa pesanan. Kunci "CRM:123". */
export async function posStatusOf(list: { source: string; posOrderId: number }[]): Promise<Map<string, { posStatus: string; mpStatus: string | null }>> {
  const out = new Map<string, { posStatus: string; mpStatus: string | null }>();
  for (const source of await sumberAktif()) {
    const ids = list.filter((o) => o.source === source).map((o) => o.posOrderId);
    for (let i = 0; i < ids.length; i += 500) {
      const bagian = ids.slice(i, i + 500);
      const rows = await rawRows<{ id: number; order_status: string; mp: string | null }[]>(prisma,
        `SELECT id, order_status, ${source === MARKETPLACE ? 'marketplace_status' : 'NULL'} AS mp FROM ${t(tabelPesanan(source))} WHERE id IN (${bagian.map(() => '?').join(',')})`, ...bagian,
      );
      for (const r of rows) out.set(`${source}:${Number(r.id)}`, { posStatus: r.order_status, mpStatus: r.mp });
    }
  }
  return out;
}

/** ID pesanan POS dari kode pesanan (untuk notifikasi POS yang hanya membawa order_code). */
export async function posOrderIdsByCode(source: Source, codes: string[]): Promise<Map<string, number>> {
  if (!codes.length) return new Map();
  const rows = await rawRows<{ id: number; order_code: string }[]>(prisma,
    `SELECT id, order_code FROM ${t(tabelPesanan(source))} WHERE order_code IN (${codes.map(() => '?').join(',')})`,
    ...codes,
  );
  return new Map(rows.map((r) => [r.order_code, Number(r.id)]));
}

/** Semua gudang di POS (Setting Gudang), untuk pilihan gudang di Generate Order. */
export async function listWarehouses(): Promise<{ id: number; name: string }[]> {
  const rows = await rawRows<{ id: number; warehouse_name: string }[]>(prisma, `SELECT id, warehouse_name FROM ${t('warehouses')} ORDER BY id`);
  return rows.map((r) => ({ id: Number(r.id), name: r.warehouse_name }));
}

/**
 * Gudang yang paketnya dikemas di sini: gudang utama dan semua gudang yang namanya diawali nama gudang utama
 * ("HERBIYON MADIUN ENDORSE", "HERBIYON MADIUN - ENDORSE", ...). Hanya ini yang lanjut ke Scan Packing & Serah Terima Kurir;
 * gudang lain berhenti di Batch History karena resinya diserahkan ke tim di sana.
 */
export async function gudangDiSini(): Promise<{ id: number; name: string }[]> {
  const semua = await listWarehouses();
  const rapi = (v: string) => v.replace(/\s+/g, ' ').trim().toUpperCase();
  const utama = semua.find((w) => w.id === warehouseId());
  const awalan = utama ? rapi(utama.name) : '';
  return semua.filter((w) => w === utama || (awalan && rapi(w.name).startsWith(awalan)));
}

/** Alamat lengkap tiap gudang POS (pengirim di label tanpa resi). */
export async function warehouseAddresses(): Promise<Map<number, string | null>> {
  const rows = await rawRows<{ id: number; alamat: string | null }[]>(prisma,
    `SELECT id, NULLIF(CONCAT_WS(', ', NULLIF(address, ''), NULLIF(district, ''), NULLIF(city, ''), NULLIF(province, '')), '') AS alamat FROM ${t('warehouses')}`,
  );
  return new Map(rows.map((r) => [Number(r.id), r.alamat]));
}

export async function warehouseInfo(): Promise<{ id: number; name: string }> {
  const rows = await rawRows<{ warehouse_name: string }[]>(prisma, `SELECT warehouse_name FROM ${t('warehouses')} WHERE id = ?`, warehouseId());
  return { id: warehouseId(), name: rows[0]?.warehouse_name ?? `Gudang #${warehouseId()}` };
}
