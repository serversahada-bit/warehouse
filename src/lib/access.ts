// Hak akses per user. Super Admin mencentang menu & aksi tiap user di Management User (kolom User.izin).
// User yang belum pernah diatur memakai izin bawaan role-nya (BAWAAN). Selain SUPER_ADMIN, role hanya label jabatan.
// Super Admin selalu punya semua izin, dan hanya dia yang bisa membuka Management User.
export type Role = 'SUPER_ADMIN' | 'ADMIN_WH' | 'ADMIN_OPS' | 'ADMIN_RESI' | 'PACKER';

export const ROLE_LABEL: Record<Role, string> = {
  SUPER_ADMIN: 'Super Admin',
  ADMIN_WH: 'Leader Warehouse',
  ADMIN_OPS: 'Admin OPS',
  ADMIN_RESI: 'Operator Resi',
  PACKER: 'Packer',
};

/** Menu (halaman) yang bisa dicentang. Urutannya juga urutan pencarian halaman pertama setelah login. */
export const MENU = [
  { key: 'dashboard', path: '/dashboard', label: 'Dashboard' },
  { key: 'rekapharian', path: '/rekapharian', label: 'Rekap Harian' },
  { key: 'product', path: '/product', label: 'Product' },
  { key: 'hadiah', path: '/hadiah', label: 'Hadiah' },
  { key: 'inboundproduct', path: '/inboundproduct', label: 'Inbound Req' },
  { key: 'outboundproduct', path: '/outboundproduct', label: 'Outbound Req' },
  { key: 'inboundrts', path: '/inboundrts', label: 'Inbound RTS' },
  { key: 'pesananbatal', path: '/pesananbatal', label: 'Pesanan Batal' },
  { key: 'stockopname', path: '/stockopname', label: 'Stock Opname' },
  { key: 'generateorder', path: '/generateorder', label: 'Generate Order' },
  { key: 'batchhistory', path: '/batchhistory', label: 'Batch History' },
  { key: 'dataall', path: '/dataall', label: 'Data All' },
  { key: 'dataallold', path: '/dataallold', label: 'Data All Old' },
  { key: 'scanpacking', path: '/scanpacking', label: 'Scan Packing' },
  { key: 'serahterima', path: '/serahterima', label: 'Serah Terima Kurir' },
  { key: 'cetakrekap', path: '/cetakrekap', label: 'Cetak Rekap' },
] as const;

/** Aksi khusus di dalam halaman. Tetap dicek ulang di API. */
export const AKSI = [
  { key: 'request.buat', label: 'Buat request Inbound / Outbound' },
  { key: 'request.approve', label: 'Approve request Inbound / Outbound', ket: 'Juga melihat & menghapus request semua orang' },
  { key: 'produk.kelola', label: 'Kelola Product & Hadiah' },
  { key: 'rts.input', label: 'Input retur RTS' },
  { key: 'rts.approve', label: 'Approve retur RTS', ket: 'Retur yang ia input langsung masuk stok' },
  { key: 'generate', label: 'Generate Order (tarik pesanan dari POS)' },
  { key: 'resi.match', label: 'Upload & matching resi, Label Generator, lewati pesanan' },
  { key: 'batch.operasi', label: 'Export Excel, download & cetak resi' },
  { key: 'pesanan.cancel', label: 'Cancel pesanan di Data All', ket: 'Stok pesanan Soscom Madiun ikut dikembalikan' },
  { key: 'scan.batal', label: 'Batalkan scan & tanda Diambil Kurir' },
  { key: 'opname.approve', label: 'Approve selisih Stock Opname', ket: 'Opname yang ia isi langsung mengoreksi stok' },
] as const;

export type MenuKey = (typeof MENU)[number]['key'];
export type AksiKey = (typeof AKSI)[number]['key'];
export type Izin = MenuKey | AksiKey;

const SEMUA: Izin[] = [...MENU.map((m) => m.key), ...AKSI.map((a) => a.key)];
const isIzin = (v: unknown): v is Izin => typeof v === 'string' && (SEMUA as string[]).includes(v);

/** Izin awal per role: sama persis dengan akses sebelum izin per user ada. Data All Old hanya untuk Super Admin. */
export const BAWAAN: Record<Exclude<Role, 'SUPER_ADMIN'>, Izin[]> = {
  ADMIN_WH: [
    'dashboard', 'rekapharian', 'product', 'hadiah', 'inboundproduct', 'outboundproduct', 'inboundrts', 'pesananbatal', 'stockopname',
    'generateorder', 'batchhistory', 'dataall', 'scanpacking', 'serahterima', 'cetakrekap',
    'request.approve', 'produk.kelola', 'rts.input', 'rts.approve', 'generate', 'resi.match', 'batch.operasi', 'pesanan.cancel', 'scan.batal', 'opname.approve',
  ],
  ADMIN_OPS: ['dashboard', 'product', 'hadiah', 'inboundproduct', 'outboundproduct', 'inboundrts', 'request.buat', 'produk.kelola'],
  ADMIN_RESI: ['dashboard', 'generateorder', 'generate', 'resi.match'],
  PACKER: ['inboundrts', 'stockopname', 'scanpacking', 'serahterima', 'rts.input'],
};

export const izinBawaan = (role: Role): Izin[] => (role === 'SUPER_ADMIN' ? [...SEMUA] : [...BAWAAN[role]]);

/** Izin yang berlaku dari isi kolom User.izin (JSON). Kosong / rusak = bawaan role. */
export function izinUser(role: Role, simpanan: string | null | undefined): Izin[] {
  if (role === 'SUPER_ADMIN' || !simpanan) return izinBawaan(role);
  try {
    const v = JSON.parse(simpanan) as unknown;
    if (Array.isArray(v)) return SEMUA.filter((k) => v.includes(k));
  } catch {
    // jatuh ke bawaan
  }
  return izinBawaan(role);
}

/** Bersihkan daftar izin dari browser; urutannya mengikuti SEMUA. */
export const rapikanIzin = (v: unknown): Izin[] => (Array.isArray(v) ? SEMUA.filter((k) => v.some((x) => isIzin(x) && x === k)) : []);

export type Akses = { role: Role; izin: readonly Izin[] };

export const isSuperAdmin = (u?: Akses | null) => u?.role === 'SUPER_ADMIN';
export const punya = (u: Akses | null | undefined, izin: Izin) => !!u && (u.role === 'SUPER_ADMIN' || u.izin.includes(izin));
export const punyaSalah = (u: Akses | null | undefined, daftar: readonly Izin[]) => daftar.some((i) => punya(u, i));

/** Halaman yang selalu bisa dibuka siapa pun yang login. */
const BEBAS = ['/profil'];

export function canAccess(u: Akses | null | undefined, path: string): boolean {
  if (!u) return false;
  if (path === '/managementuser') return isSuperAdmin(u);
  if (BEBAS.includes(path)) return true;
  const m = MENU.find((x) => x.path === path);
  return m ? punya(u, m.key) : true;
}

/** Halaman pertama setelah login, juga tujuan kalau membuka halaman yang tidak boleh diakses: menu pertama yang dicentang. */
export const homeOf = (u: Akses) => MENU.find((m) => punya(u, m.key))?.path ?? '/profil';

// Aksi spesifik — dipakai di UI dan divalidasi ulang di API
export const CAN = {
  requestStock: (u?: Akses) => punya(u, 'request.buat'),
  approveStock: (u?: Akses) => punya(u, 'request.approve'),
  manageProduct: (u?: Akses) => punya(u, 'produk.kelola'),
  inputRts: (u?: Akses) => punya(u, 'rts.input'), // tanpa Approve: PENDING sampai di-approve
  approveRts: (u?: Akses) => punya(u, 'rts.approve'),
  generateOrder: (u?: Akses) => punya(u, 'generate'),
  matchResi: (u?: Akses) => punya(u, 'resi.match'),
  operateBatch: (u?: Akses) => punya(u, 'batch.operasi'), // export, download & cetak resi
  cancelOrder: (u?: Akses) => punya(u, 'pesanan.cancel'),
  cancelScan: (u?: Akses) => punya(u, 'scan.batal'), // juga membatalkan tanda Diambil Kurir
  approveOpname: (u?: Akses) => punya(u, 'opname.approve'), // tanpa Approve: selisihnya PENDING sampai di-approve
  manageUser: (u?: Akses) => isSuperAdmin(u),
};

/** Kelompok izin untuk API yang dipakai beberapa halaman: cukup punya salah satunya. */
export const AKSES = {
  PESANAN: ['generateorder', 'batchhistory', 'dataall', 'dataallold', 'cetakrekap'] as Izin[], // daftar & detail pesanan, file resi
  BATCH: ['batchhistory', 'dataall', 'dataallold'] as Izin[], // pilihan batch di filter
  PRODUK: ['product', 'inboundproduct', 'outboundproduct', 'dashboard'] as Izin[],
  HADIAH: ['hadiah', 'inboundproduct', 'outboundproduct'] as Izin[],
  REQUEST: ['inboundproduct', 'outboundproduct'] as Izin[],
};
