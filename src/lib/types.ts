// Tipe data yang dikirim API ke halaman (tanggal berupa string ISO)

export type Product = {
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

/** Hadiah POS (gifts) + stok gudang ini. Master dikelola di POS. */
export type Gift = {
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

export type ItemType = 'product' | 'gift';

/** Pilihan barang stok (produk / hadiah) untuk form & filter. value = "product:1" / "gift:30". */
export type StockOption = { itemType: ItemType; id: number; name: string; sku: string | null; stock: number; status: 'active' | 'inactive' };

export function stockOptions(products: Product[], gifts: Gift[]): StockOption[] {
  return [
    ...products.map((p) => ({ itemType: 'product' as const, id: p.id, name: p.product_name, sku: p.sku, stock: p.stock, status: p.status })),
    ...gifts.map((g) => ({ itemType: 'gift' as const, id: g.id, name: g.gift_name, sku: g.sku, stock: g.stock, status: g.status })),
  ];
}

export const optionKey = (o: { itemType: string; id: number }) => `${o.itemType}:${o.id}`;

export type ReqStatus = 'PENDING' | 'APPROVED' | 'PARTIALLY_APPROVED' | 'REJECTED';

export type StockRequest = {
  id: number;
  kode: string;
  tipe: 'INBOUND' | 'OUTBOUND';
  itemType: ItemType;
  productId: number;
  productSku: string;
  productName: string;
  qtyRequest: number;
  qtyApproved: number | null;
  stockBefore: number | null;
  stockAfter: number | null;
  resiNopol: string | null;
  catatan: string | null;
  catatanWh: string | null;
  rejectReason: string | null;
  status: ReqStatus;
  requestedAt: string;
  confirmedAt: string | null;
  requestedBy: { id: number; name: string; username: string };
  confirmedBy: { name: string; username: string } | null;
};

export type Rts = {
  id: number;
  kode: string;
  itemType: ItemType;
  productId: number;
  productSku: string;
  productName: string;
  qty: number;
  qtyApproved: number | null;
  kondisi: 'GOOD' | 'BAD' | null;
  status: ReqStatus;
  noResi: string | null;
  stockBefore: number | null;
  stockAfter: number | null;
  tanggal: string;
  keterangan: string | null;
  catatanWh: string | null;
  createdAt: string;
  confirmedAt: string | null;
  createdBy: { name: string };
  confirmedBy: { name: string } | null;
  stagedOrder: { orderCode: string; customerName: string; courierName: string | null } | null;
};

export type MatchStatus = 'WAITING_AWB' | 'MATCHED' | 'SKIPPED';
export type PrintStatus = 'NOT_PRINTED' | 'PRINTED' | 'REPRINTED';

export type StagedOrder = {
  id: number;
  source: string;
  posOrderId: number;
  orderCode: string;
  batchId: number;
  tanggal: string;
  customerName: string;
  phone: string | null;
  address: string | null;
  courierName: string | null;
  courierService: string | null;
  posStatus: string;
  posTracking: string | null;
  paymentMethod: string | null;
  totalPayment: number;
  awbNumber: string | null;
  activeResiId: number | null;
  matchStatus: MatchStatus;
  matchNote: string | null;
  printStatus: PrintStatus;
  printCount: number;
  firstPrintedAt: string | null;
  firstPrintedBy: string | null;
  lastPrintedAt: string | null;
  syncStatus: 'NONE' | 'SYNCED' | 'FAILED';
  syncError: string | null;
  syncedAt: string | null;
  items: OrderItem[];
  batch: { id: number; kode: string };
};

export type OrderItem = { id: number; sku: string | null; productCode: string | null; productName: string; qty: number; isGift: boolean };

/** Teks ringkas item untuk tabel/cetak: produk pakai SKU, hadiah pakai nama (SKU hadiah POS panjang). */
export const itemRingkas = (i: { qty: number; sku: string | null; productName: string; isGift?: boolean }) =>
  i.isGift ? `${i.qty}× Hadiah ${i.productName}` : `${i.qty}× ${i.sku ?? i.productName}`;

export type StagedDetail = StagedOrder & {
  resiFiles: { id: number; awbNumber: string; isActive: boolean; createdAt: string; replacedAt: string | null; createdBy: { username: string } }[];
  uploadItems: { id: number; pageNo: number; status: string; reason: string | null; awbNumber: string | null; createdAt: string; upload: { namaFile: string; uploadedBy: { username: string } } }[];
  printEvents: { id: number; username: string; type: 'FIRST_PRINT' | 'REPRINT'; awbNumber: string; createdAt: string; batchId: number }[];
};

export type StagedSummary = {
  waiting: number; matched: number; skipped: number; notPrinted: number; printed: number; reprinted: number; syncFailed: number;
};

export type Batch = {
  id: number; kode: string; sumber: string; createdAt: string; createdBy: string;
  total: number; matched: number; unmatched: number; skipped: number; printed: number; unprinted: number;
};

export type UploadItem = {
  pageNo: number; status: 'MATCHED' | 'UNMATCHED' | 'UPLOAD_FAILED'; awbNumber: string | null; orderIdFound: string | null;
  reason: string | null; stagedOrderId: number | null; orderCode?: string; order?: { orderCode: string } | null;
};

export type ResiUploadRow = {
  id: number; namaFile: string; status: string; errorMessage: string | null; totalPages: number;
  matched: number; unmatched: number; failed: number; createdAt: string; uploadedBy: { username: string }; items: UploadItem[];
};

export const SOURCE_LABEL: Record<string, string> = { CSO: 'CSO Akuisisi', CSO_AUTO: 'CSO', CRM: 'CRM' };
export const MATCH_LABEL: Record<MatchStatus, string> = { WAITING_AWB: 'Waiting AWB', MATCHED: 'Matched', SKIPPED: 'Skipped' };
export const PRINT_LABEL: Record<PrintStatus, string> = { NOT_PRINTED: 'Not Printed', PRINTED: 'Printed', REPRINTED: 'Reprinted' };
