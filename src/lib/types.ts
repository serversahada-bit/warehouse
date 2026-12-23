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
  stock: number; // Tersedia
  bad_stock: number;
} & StokRinci;

/** Lihat src/lib/stok.ts. total = stock + diproses + batal = yang seharusnya ada di rak. */
export type StokRinci = { diproses: number; batal: number; total: number };

/** Hadiah POS (gifts) + stok gudang ini. Master dikelola di POS. */
export type Gift = {
  id: number;
  gift_name: string;
  linked_product: string | null; // Produk Utama di POS: stok hadiah ini hanya boleh bertambah lewat Alokasi Hadiah di POS
  sku: string | null;
  price: number;
  weight_gram: number;
  status: 'active' | 'inactive';
  image_url: string | null;
  stock: number;
  bad_stock: number;
} & StokRinci;

export type ItemType = 'product' | 'gift';

/** Pilihan barang stok (produk / hadiah) untuk form & filter. value = "product:1" / "gift:30". */
export type StockOption = { itemType: ItemType; id: number; name: string; sku: string | null; stock: number; status: 'active' | 'inactive'; linkedProduct?: string | null };

export function stockOptions(products: Product[], gifts: Gift[]): StockOption[] {
  return [
    ...products.map((p) => ({ itemType: 'product' as const, id: p.id, name: p.product_name, sku: p.sku, stock: p.stock, status: p.status })),
    ...gifts.map((g) => ({ itemType: 'gift' as const, id: g.id, name: g.gift_name, sku: g.sku, stock: g.stock, status: g.status, linkedProduct: g.linked_product })),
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

export type BarangPesanan = { itemType: ItemType; productId: number; productName: string; sku: string | null; qty: number };

export type ReturItem = { id: number; itemType: ItemType; productId: number; productSku: string; productName: string; qty: number; qtyGood: number; qtyBad: number };

/** Satu paket retur. */
export type Rts = {
  id: number;
  kode: string;
  metode: 'SCAN' | 'MANUAL';
  status: ReqStatus;
  noResi: string | null;
  orderCode: string | null;
  customerName: string | null;
  courierName: string | null;
  tanggal: string;
  keterangan: string | null;
  catatanWh: string | null;
  createdAt: string;
  confirmedAt: string | null;
  createdBy: { id: number; name: string };
  confirmedBy: { name: string } | null;
  items: ReturItem[];
};

/** Pesanan POS yang resinya di-scan sebagai retur. */
export type PesananRetur = {
  source: string; posOrderId: number; orderCode: string; noResi: string | null; customerName: string; courierName: string | null; posStatus: string;
  items: BarangPesanan[];
  stokUtuh: boolean; // pesanan marketplace "data saja": stoknya tidak pernah dipotong POS
  tanpaStok: string[]; // barang pesanan yang tidak terdaftar di master POS, stoknya tidak bisa diubah
};
/** OK = boleh diretur; TIDAK_DITEMUKAN = lanjut input manual; DITOLAK = ada di POS / WMS tapi tidak boleh diretur di sini. */
export type HasilCekRetur = { hasil: 'OK' | 'TIDAK_DITEMUKAN' | 'DITOLAK'; kode: string; pesan: string; order?: PesananRetur };

/** Pesanan batal yang barangnya masih di gudang; stoknya menunggu dikembalikan Leader. */
export type PesananBatal = PesananRetur & { dibatalkan: string; scannedAt: string | null };
export type RiwayatBatal = {
  id: number; kode: string | null; status: 'KEMBALI' | 'TIDAK_ADA' | 'AKTIF_LAGI'; orderCode: string; customerName: string | null; items: BarangPesanan[];
  catatan: string | null; oleh: string; createdAt: string; posStatus: string | null;
};

/** denganHadiah = versi hadiahnya (barang yang sama di rak) dihitung bersama. */
export type BarangOpname = { itemType: ItemType; productId: number; nama: string; sku: string | null; denganHadiah: boolean };
export type AngkaOpname = { tersedia: number; diproses: number; batal: number; versiHadiah: number; sistemGood: number; sistemBad: number; fisikGood: number; fisikBad: number };
export type BandingOpname = BarangOpname & AngkaOpname;
export type Opname = {
  id: number; kode: string; status: 'PENDING' | 'APPROVED' | 'REJECTED'; belumScan: number; catatanWh: string | null; createdAt: string; confirmedAt: string | null;
  createdBy: { id: number; name: string }; confirmedBy: { name: string } | null;
  items: (AngkaOpname & { id: number; itemType: ItemType; productId: number; productSku: string; productName: string; keterangan: string | null })[];
};

export type MatchStatus = 'WAITING_AWB' | 'MATCHED' | 'SKIPPED';
export type PrintStatus = 'NOT_PRINTED' | 'PRINTED' | 'REPRINTED';

export type StagedOrder = {
  id: number;
  source: string;
  posOrderId: number;
  orderCode: string;
  tanggal: string;
  customerName: string;
  phone: string | null;
  address: string | null;
  courierName: string | null;
  courierService: string | null;
  posStatus: string;
  posTracking: string | null;
  labelCount: number;
  paymentMethod: string | null;
  totalPayment: number;
  warehouseId: number | null;
  warehouseName?: string | null; // hanya diisi di daftar pesanan (/api/staged)
  awbNumber: string | null;
  activeResiId: number | null;
  matchStatus: MatchStatus;
  matchNote: string | null;
  printStatus: PrintStatus;
  printCount: number;
  firstPrintedAt: string | null;
  firstPrintedBy: string | null;
  lastPrintedAt: string | null;
  marketplace: string | null; // 4 kolom ini hanya untuk pesanan marketplace
  storeName: string | null;
  mpStatus: string | null;
  stokPos: string | null; // none = stoknya tidak dipotong POS
  scannedAt: string | null; scannedBy: string | null;
  diambilAt: string | null; diambilBy: string | null;
  dibatalkanAt: string | null; dibatalkanBy: string | null; alasanBatal: string | null; batalKode: string | null; // Cancel dari Data All
  items: OrderItem[];
  batches: { batch: { id: number; kode: string; sumber: string } }[]; // terbaru dulu
};

export type OrderItem = { id: number; sku: string | null; productCode: string | null; productName: string; qty: number; isGift: boolean };

/** Nama hadiah dengan awalan "Hadiah"; sebagian nama di POS sudah memakainya. */
export const namaHadiah = (nama: string) => (/^hadiah\b/i.test(nama) ? nama : `Hadiah ${nama}`);

/** Teks ringkas item untuk tabel/cetak: produk pakai SKU, hadiah pakai nama (SKU hadiah POS panjang). */
export const itemRingkas = (i: { qty: number; sku: string | null; productName: string; isGift?: boolean }) =>
  `${i.qty}× ${i.isGift ? namaHadiah(i.productName) : i.sku ?? i.productName}`;

export type StagedDetail = StagedOrder & {
  resiFiles: { id: number; awbNumber: string; isActive: boolean; createdAt: string; replacedAt: string | null; createdBy: { username: string } }[];
  uploadItems: { id: number; pageNo: number; status: string; reason: string | null; awbNumber: string | null; createdAt: string; upload: { namaFile: string; uploadedBy: { username: string } } }[];
  printEvents: { id: number; username: string; type: 'FIRST_PRINT' | 'REPRINT'; awbNumber: string; createdAt: string; batchId: number | null }[];
  scanEvents: { id: number; aksi: 'SCAN' | 'PERBARUI' | 'BATAL' | 'AMBIL' | 'BTL_AMBIL'; kode: string | null; username: string; catatan: string | null; createdAt: string }[];
};

/** Paket di Scan Packing (tanpa alamat & nomor HP, karena dilihat semua packer). */
export type PaketScan = {
  id: number; orderCode: string; awbNumber: string | null; customerName: string; courierName: string | null; posStatus: string; mpStatus: string | null; source: string;
  warehouseId: number | null; warehouseName: string | null; items: { id: number; sku: string | null; productName: string; qty: number; isGift: boolean }[];
  batches: { kode: string; createdAt: string }[]; // terbaru dulu
  scannedAt: string | null; scannedBy: string | null;
  diambilAt: string | null; diambilBy: string | null; // Serah Terima Kurir
  dibatalkanAt: string | null; dibatalkanBy: string | null; alasanBatal: string | null; // Cancel dari Data All
};

/** Di POS sudah dikirim, tapi tidak pernah di-scan. */
export type LupaScan = { source: string; orderCode: string; posStatus: string; noResi: string | null; courierName: string | null; waktu: string };
/** OK = tercatat; DOBEL = sudah di-scan sebelumnya; DIPERBARUI = waktu & packer-nya diganti dengan yang sekarang; JANGAN_KIRIM = dibatalkan / RTS / resi lama; GAGAL = tidak dikenal atau belum diproses. */
export type HasilScan = { hasil: 'OK' | 'DOBEL' | 'DIPERBARUI' | 'JANGAN_KIRIM' | 'GAGAL'; kode: string; pesan: string; catatan?: string; order?: PaketScan };
/** Panjang alasan memperbarui waktu scan; muat di ScanEvent.catatan (200) bersama "Sebelumnya <packer>, <waktu>. Alasan: ". */
export const ALASAN_MAKS = 120;
/** Status marketplace yang berarti sudah batal / retur; istilahnya berbeda tiap marketplace. Sama dengan isCancelledInMarketplace di POS. */
export const batalDiMarketplace = (status: string | null | undefined) => /batal|cancel|retur|refund|\brts\b|failed|gagal/i.test(status ?? '');
/** Paketnya tidak boleh dikirim: batal / RTS di POS, atau sudah batal di marketplace walaupun status POS-nya belum diubah. */
export const janganKirim = (o: { posStatus: string; mpStatus?: string | null; dibatalkanAt?: string | Date | null }) =>
  !!o.dibatalkanAt || ['cancelled', 'rts'].includes(o.posStatus) || batalDiMarketplace(o.mpStatus);

/**
 * Isi kolom resi di POS. Pesanan yang tidak punya PDF resi diisi Order ID-nya sendiri (ORDER_ID) sampai resi aslinya ada.
 * KELIRU = bentuknya Order ID (6 angka tanggal + huruf) tapi bukan Order ID pesanan ini, jadi pasti salah isi.
 */
export function jenisResiPos(resi: string | null, orderCode: string): 'KOSONG' | 'ORDER_ID' | 'KELIRU' | 'KURIR' {
  const rapi = (v: string | null) => (v ?? '').replace(/\s+/g, '').toUpperCase();
  const r = rapi(resi);
  if (!r) return 'KOSONG';
  if (r === rapi(orderCode)) return 'ORDER_ID';
  return /^\d{6}[A-Z]{4}/.test(r) ? 'KELIRU' : 'KURIR';
}

/** Pesanan Ready To Ship di Label Generator: resinya = Order ID, atau resinya bermasalah (dibaca langsung dari POS). */
export type LabelOrder = {
  id: number; orderCode: string; source: string; warehouseName: string; customerName: string; phone: string | null; address: string | null;
  courierName: string | null; items: { sku: string | null; productName: string; qty: number; isGift: boolean }[];
  resiPos: string | null;
  resiSalah: boolean; // resinya kosong / keliru di POS
  kurang: string | null; // alasan belum bisa dibuatkan label
  labelCount: number; labelLastAt: string | null; labelLastBy: string | null;
};

/** Gudang POS (warehouses). */
export type Warehouse = { id: number; name: string };

export type StagedSummary = {
  waiting: number; matched: number; skipped: number; notPrinted: number; printed: number; reprinted: number;
  belum: number; sudah: number; belumResi: number; // tidak tergantung filter `proses`
  matchedBelumCetak: number;
  wms?: { belumScan: number; sudahScan: number; diambil: number; dibatalkan: number }; // hanya dengan ?ringkasan=wms
};

export type Batch = {
  id: number; kode: string; sumber: 'RESI' | 'LABEL'; createdAt: string; createdBy: string;
  total: number; printed: number; unprinted: number; // hanya gudang yang dicentang
  sebagian: boolean; // batch ini juga berisi pesanan gudang lain yang tidak dicentang
  gudang: { nama: string; jumlah: number }[];
  jenis: Jenis[];
  lastPrintAt: string | null; lastPrintBy: string | null; // hanya dari tombol Print baris batch di Batch History
  keterangan: string | null; keteranganAt: string | null; keteranganBy: string | null;
};

export const KETERANGAN_BATCH_MAKS = 500;

export const SUMBER_BATCH_LABEL: Record<Batch['sumber'], string> = { RESI: 'Upload Resi', LABEL: 'Label Generator' };
/** Kode semua batch sebuah pesanan, "-" kalau belum pernah diproses. */
export const kodeBatch = (o: { batches: { batch: { kode: string } }[] }) => o.batches.map((b) => b.batch.kode).join(', ') || '-';

export type UploadItem = {
  pageNo: number; status: 'MATCHED' | 'UNMATCHED' | 'UPLOAD_FAILED'; awbNumber: string | null; orderIdFound: string | null;
  reason: string | null; stagedOrderId: number | null; orderCode?: string; order?: { orderCode: string } | null;
};

export type ResiUploadRow = {
  id: number; namaFile: string; status: string; errorMessage: string | null; totalPages: number;
  matched: number; unmatched: number; failed: number; createdAt: string; uploadedBy: { username: string }; items: UploadItem[];
};

/** Nilai StagedOrder.source untuk pesanan Data Marketplace POS; sumber lainnya disebut Soscom. */
export const MARKETPLACE = 'MP';
export type Jenis = 'SOSCOM' | 'MARKETPLACE';
export const isJenis = (v: unknown): v is Jenis => v === 'SOSCOM' || v === 'MARKETPLACE';
export const SOURCE_LABEL: Record<string, string> = { CSO: 'CSO Akuisisi', CSO_AUTO: 'CSO', CRM: 'CRM', [MARKETPLACE]: 'Marketplace' };
/** "CRM", atau nama marketplace + toko ("Shopee · Herbiyon Official"). */
export const labelSumber = (o: { source: string; marketplace?: string | null; storeName?: string | null }) =>
  [o.marketplace || (SOURCE_LABEL[o.source] ?? o.source), o.storeName].filter(Boolean).join(' · ');
export const MATCH_LABEL: Record<MatchStatus, string> = { WAITING_AWB: 'Waiting AWB', MATCHED: 'Matched', SKIPPED: 'Skipped' };
export const PRINT_LABEL: Record<PrintStatus, string> = { NOT_PRINTED: 'Not Printed', PRINTED: 'Printed', REPRINTED: 'Reprinted' };

/** Status paket di WMS (Data All): dari Scan Packing, Serah Terima Kurir, dan Cancel. Tidak membaca POS. */
export const statusWms = (o: { scannedAt: string | Date | null; diambilAt: string | Date | null; dibatalkanAt: string | Date | null }) =>
  o.dibatalkanAt ? 'Di-cancel' : o.diambilAt ? 'Diambil kurir' : o.scannedAt ? 'Sudah scan' : 'Belum scan';
