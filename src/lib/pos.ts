// Lapisan akses database POS (master produk, stok, pesanan, resi).
//
// WMS dan POS berada di server MySQL yang sama, jadi tabel POS diakses lintas-database
// (`posdb`.`tabel`) lewat koneksi Prisma WMS. Hasilnya: perubahan stok POS + catatan WMS
// bisa berjalan dalam SATU transaksi yang atomik (semua tabel InnoDB).
//
// Prinsip aman: WMS hanya MENGUBAH warehouse_stock / warehouse_gift_stock (stock/bad_stock), menambah
// baris inventory_adjustments, dan mengisi tracking_number + kolom wms_awb_* di shipments.
// Tidak ada kolom/data lama POS yang dihapus.
//
// Barang stok ada dua jenis (sama seperti POS): produk (products + warehouse_stock) dan
// hadiah (gifts + warehouse_gift_stock). Bundle tidak punya stok sendiri: POS memecahnya
// menjadi item produk saat pesanan dibuat, jadi gudang cukup membaca item produknya.

import type { Prisma, PrismaClient } from '@prisma/client';
import prisma from './db';
import { HttpError } from './auth';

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
  const rows = await db.$queryRawUnsafe<ProductRow[]>(
    PRODUCT_SELECT(where.length ? `WHERE ${where.join(' AND ')}` : '') + ' ORDER BY p.id ASC',
    ...params,
  );
  return rows.map(mapProduct);
}

export async function getProduct(id: number, db: Db = prisma): Promise<PosProduct | null> {
  const rows = await db.$queryRawUnsafe<ProductRow[]>(PRODUCT_SELECT('WHERE p.id = ?'), warehouseId(), id);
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
  const rows = await db.$queryRawUnsafe<{ n: bigint }[]>(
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
  const rows = await db.$queryRawUnsafe<{ id: bigint }[]>(`SELECT id FROM ${t('products')} WHERE sku = ? LIMIT 1`, p.sku);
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

const GIFT_SELECT = (whereSql: string) => `
  SELECT g.id, g.gift_name, g.sku, g.price, g.weight_gram, g.status, g.image_url,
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
  const rows = await db.$queryRawUnsafe<GiftRow[]>(
    GIFT_SELECT(where.length ? `WHERE ${where.join(' AND ')}` : '') + ' ORDER BY g.gift_name ASC',
    ...params,
  );
  return rows.map(mapGift);
}

export async function getGift(id: number, db: Db = prisma): Promise<PosGift | null> {
  const rows = await db.$queryRawUnsafe<GiftRow[]>(GIFT_SELECT('WHERE g.id = ?'), warehouseId(), id);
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
};

export async function getStockItem(itemType: ItemType, id: number, db: Db = prisma): Promise<StockItem | null> {
  if (itemType === 'gift') {
    const g = await getGift(id, db);
    return g && { itemType, id: g.id, name: g.gift_name, sku: g.sku, code: null, status: g.status, stock: g.stock, bad_stock: g.bad_stock };
  }
  const p = await getProduct(id, db);
  return p && { itemType, id: p.id, name: p.product_name, sku: p.sku, code: p.product_code, status: p.status, stock: p.stock, bad_stock: p.bad_stock };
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
  jenis: 'INBOUND' | 'OUTBOUND' | 'RTS_GOOD' | 'RTS_BAD';
  keterangan?: string | null;
  userId: number;
  username: string;
};

/**
 * Ubah stok gudang di POS secara atomik (HARUS dipanggil di dalam prisma.$transaction):
 *  1. kunci baris warehouse_stock / warehouse_gift_stock (SELECT ... FOR UPDATE)
 *  2. tolak kalau stok jadi minus
 *  3. update stok + catat inventory_adjustments (riwayat stok POS, item_type product/gift)
 *  4. catat StockMovement WMS (unik per refKode+jenis stok -> tidak bisa dieksekusi dua kali)
 */
export async function applyPosStock(tx: Prisma.TransactionClient, c: StockChange) {
  const item = await getStockItem(c.itemType, c.itemId, tx);
  if (!item) throw new HttpError(404, `${c.itemType === 'gift' ? 'Hadiah' : 'Produk'} tidak ditemukan di POS.`);
  const wh = warehouseId();
  const col = c.stockType === 'good' ? 'stock' : 'bad_stock';
  const st = STOCK_TABLE[c.itemType];

  await tx.$executeRawUnsafe(`INSERT IGNORE INTO ${t(st.table)} (${st.idCol}, warehouse_id) VALUES (?, ?)`, c.itemId, wh);
  const rows = await tx.$queryRawUnsafe<{ stock: number; bad_stock: number }[]>(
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
  const idRow = await tx.$queryRawUnsafe<{ id: bigint }[]>('SELECT LAST_INSERT_ID() AS id');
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
  const rows = await prisma.$queryRawUnsafe<
    { id: number; stock_type: string; quantity_before: number; quantity_change: number; quantity_after: number; reason: string | null; created_ts: number | string; created_by_name: string | null }[]
  >(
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

// ---------------------------------------------------------------- Pesanan

export type Source = 'CSO' | 'CSO_AUTO' | 'CRM';

export const SOURCES: Record<Source, { orders: string; items: string[]; ship: string; pay: string; label: string }> = {
  CSO: { orders: 'orders', items: ['order_items', 'order_items_resend'], ship: 'shipments', pay: 'payments', label: 'CSO Akuisisi' },
  CSO_AUTO: { orders: 'orders_cso', items: ['order_items_cso'], ship: 'shipments_cso', pay: 'payments_cso', label: 'CSO' },
  CRM: { orders: 'orders_crm', items: ['order_items_crm'], ship: 'shipments_crm', pay: 'payments_crm', label: 'CRM' },
};

export function isSource(s: string): s is Source {
  return s in SOURCES;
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
  warehouse_id: number | null;
  items: PosOrderItem[];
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

type OrderRow = Omit<PosOrder, 'items' | 'source' | 'total_payment' | 'tanggal'> & { total_payment: bigint | number | null; tanggal: number | string };

/** Ambil pesanan POS. `status` untuk Generate Order, atau `ids` untuk menyegarkan status pesanan yang sudah di-staging. */
export async function fetchPosOrders(source: Source, filter: { status: string } | { ids: number[] }): Promise<PosOrder[]> {
  const s = SOURCES[source];
  const params: unknown[] = [];
  let where: string;
  if ('ids' in filter) {
    if (!filter.ids.length) return [];
    where = `o.id IN (${filter.ids.map(() => '?').join(',')})`;
    params.push(...filter.ids);
  } else {
    where = 'o.order_status = ? AND o.warehouse_id = ?';
    params.push(filter.status, warehouseId());
  }
  const rows = await prisma.$queryRawUnsafe<OrderRow[]>(
    `SELECT o.id, o.order_code, o.order_status, UNIX_TIMESTAMP(COALESCE(o.processing_at, o.created_at)) AS tanggal,
            COALESCE(NULLIF(ca.receiver_name, ''), c.name, '-') AS customer_name,
            COALESCE(NULLIF(ca.whatsapp_number, ''), c.whatsapp_number) AS phone,
            NULLIF(CONCAT_WS(', ', NULLIF(ca.address, ''), NULLIF(ca.district, ''), NULLIF(ca.city, ''), NULLIF(ca.province, '')), '') AS address,
            sh.courier_name, sh.courier_service, sh.tracking_number,
            py.payment_method, o.total_payment, o.warehouse_id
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
  // Item hadiah (is_gift = 1) merujuk ke tabel gifts, BUKAN products:
  //  - CRM menyimpan gifts.id di kolom product_id
  //  - CSO/CSO Auto menyimpan product_id NULL -> dicocokkan lewat nama hadiah (aktif & terbaru didahulukan)
  const itemSql = s.items
    .map((it) => `SELECT x.order_id, x.product_id, x.is_gift, x.gift_id, x.product_name, x.qty,
                         p.sku, p.product_code, g.sku AS gift_sku
                  FROM (
                    SELECT oi.order_id, oi.product_name, oi.qty, COALESCE(oi.is_gift, 0) AS is_gift,
                           CASE WHEN COALESCE(oi.is_gift, 0) = 0 THEN oi.product_id END AS product_id,
                           CASE WHEN oi.is_gift = 1 THEN COALESCE(oi.product_id,
                             (SELECT g2.id FROM ${t('gifts')} g2 WHERE g2.gift_name = oi.product_name
                              ORDER BY g2.status = 'active' DESC, g2.id DESC LIMIT 1)) END AS gift_id
                    FROM ${t(it)} oi WHERE oi.order_id IN (${marks})
                  ) x
                  LEFT JOIN ${t('products')} p ON p.id = x.product_id
                  LEFT JOIN ${t('gifts')} g ON g.id = x.gift_id`)
    .join(' UNION ALL ');
  const items = await prisma.$queryRawUnsafe<ItemRow[]>(itemSql, ...s.items.flatMap(() => ids));

  return rows.map((r) => ({
    ...r,
    source,
    total_payment: num(r.total_payment),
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

// ---------------------------------------------------------------- Sinkron resi

const columnCache = new Map<string, boolean>();

async function hasColumn(table: string, column: string): Promise<boolean> {
  const key = `${table}.${column}`;
  if (columnCache.has(key)) return columnCache.get(key)!;
  const rows = await prisma.$queryRawUnsafe<{ n: bigint }[]>(
    'SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?',
    posDbName(), table, column,
  );
  const ok = num(rows[0]?.n) > 0;
  columnCache.set(key, ok);
  return ok;
}

export function syncEnabled(): boolean {
  return process.env.POS_SYNC_ENABLED !== '0';
}

/**
 * Tulis nomor resi + referensi file resi ke Data Pesanan POS (tabel shipments* berdasarkan order).
 * Tidak mengubah status pesanan POS. Melempar Error kalau gagal (dipakai untuk status "gagal sinkron").
 */
export async function syncAwbToPos(source: Source, posOrderId: number, awb: string, fileId: number): Promise<{ posStatus: string | null }> {
  if (!syncEnabled()) throw new Error('Sinkron ke POS sedang dimatikan (POS_SYNC_ENABLED=0).');
  const { ship, orders } = SOURCES[source];
  if (!(await hasColumn(ship, 'wms_awb_file_id'))) {
    throw new Error(`Kolom ${ship}.wms_awb_file_id belum ada di database POS. Jalankan migrasi 20261202_add_wms_awb_columns.sql.`);
  }
  const [hasProcessingAt, hasLastUpdate] = await Promise.all([hasColumn(orders, 'processing_at'), hasColumn(orders, 'last_update')]);

  return prisma.$transaction(async (tx) => {
    const n = await tx.$executeRawUnsafe(
      `UPDATE ${t(ship)} SET tracking_number = ?, wms_awb_file_id = ?, wms_awb_synced_at = NOW() WHERE order_id = ?`,
      awb, fileId, posOrderId,
    );
    if (!n) throw new Error('Data pengiriman (shipments) pesanan ini tidak ditemukan di POS.');

    // Resi sudah terpasang -> pesanan siap kirim. Sama seperti ubah status di POS (olahan/action):
    // order_status + updated_at + kolom waktu. Hanya dari "processing" (status lain tidak ditimpa).
    // Jam pakai NOW() MySQL: kolom POS bertipe timestamp dengan zona waktu server (WIB); parameter Date dari Prisma
    // dikirim sebagai UTC sehingga jamnya mundur 7 jam.
    const sets = ['order_status = ?', 'updated_at = NOW()'];
    if (hasProcessingAt) sets.push('processing_at = COALESCE(processing_at, NOW())');
    if (hasLastUpdate) sets.push('last_update = NOW()');
    await tx.$executeRawUnsafe(`UPDATE ${t(orders)} SET ${sets.join(', ')} WHERE id = ? AND order_status = 'processing'`, READY_STATUS, posOrderId);

    const rows = await tx.$queryRawUnsafe<{ order_status: string }[]>(`SELECT order_status FROM ${t(orders)} WHERE id = ?`, posOrderId);
    return { posStatus: rows[0]?.order_status ?? null };
  });
}

/** Status pesanan POS setelah resi matched & tersinkron. */
export const READY_STATUS = 'ready_to_ship';

/**
 * Lepas resi dari Data Pesanan POS (dipakai saat POS mengembalikan pesanan ke processing).
 * Hanya menghapus kalau nomor resi di POS memang resi yang ditulis WMS ini.
 */
export async function releaseAwbInPos(source: Source, posOrderId: number, awb: string): Promise<number> {
  if (!syncEnabled()) return 0;
  const ship = SOURCES[source].ship;
  if (!(await hasColumn(ship, 'wms_awb_file_id'))) return 0;
  return prisma.$executeRawUnsafe(
    `UPDATE ${t(ship)} SET tracking_number = NULL, wms_awb_file_id = NULL, wms_awb_synced_at = NULL
     WHERE order_id = ? AND tracking_number = ? AND wms_awb_file_id IS NOT NULL`,
    posOrderId, awb,
  );
}

export type PosAwbOwner = { source: Source; id: number; order_code: string; order_status: string; warehouse_id: number | null; warehouse_name: string | null };

/** Pesanan POS (semua gudang & sumber) yang nomor resinya = awb. Acuan utama matching resi. */
export async function posOrdersByAwb(awb: string): Promise<PosAwbOwner[]> {
  const out: PosAwbOwner[] = [];
  for (const source of Object.keys(SOURCES) as Source[]) {
    const s = SOURCES[source];
    const rows = await prisma.$queryRawUnsafe<Omit<PosAwbOwner, 'source'>[]>(
      `SELECT o.id, o.order_code, o.order_status, o.warehouse_id, w.warehouse_name
       FROM ${t(s.ship)} sh JOIN ${t(s.orders)} o ON o.id = sh.order_id
       LEFT JOIN ${t('warehouses')} w ON w.id = o.warehouse_id
       WHERE sh.tracking_number = ?`,
      awb,
    );
    for (const r of rows) out.push({ ...r, id: Number(r.id), source });
  }
  return out;
}

/** Nomor resi yang tercatat di POS untuk satu pesanan (null kalau kosong). */
export async function posAwbOf(source: Source, posOrderId: number): Promise<string | null> {
  const rows = await prisma.$queryRawUnsafe<{ tracking_number: string | null }[]>(
    `SELECT tracking_number FROM ${t(SOURCES[source].ship)} WHERE order_id = ? LIMIT 1`,
    posOrderId,
  );
  const v = rows[0]?.tracking_number?.trim();
  return v ? v : null;
}

/** ID pesanan POS dari kode pesanan (untuk notifikasi POS yang hanya membawa order_code). */
export async function posOrderIdsByCode(source: Source, codes: string[]): Promise<Map<string, number>> {
  if (!codes.length) return new Map();
  const rows = await prisma.$queryRawUnsafe<{ id: number; order_code: string }[]>(
    `SELECT id, order_code FROM ${t(SOURCES[source].orders)} WHERE order_code IN (${codes.map(() => '?').join(',')})`,
    ...codes,
  );
  return new Map(rows.map((r) => [r.order_code, Number(r.id)]));
}

export async function warehouseInfo(): Promise<{ id: number; name: string }> {
  const rows = await prisma.$queryRawUnsafe<{ warehouse_name: string }[]>(`SELECT warehouse_name FROM ${t('warehouses')} WHERE id = ?`, warehouseId());
  return { id: warehouseId(), name: rows[0]?.warehouse_name ?? `Gudang #${warehouseId()}` };
}
