// Hak akses per peran (RBAC). Selalu dipakai dari role akun login — tidak ada nama user yang di-hardcode.
// Ubah di sini kalau ada menu/aksi yang mau dibuka/ditutup untuk peran tertentu.
export type Role = 'ADMIN_WH' | 'ADMIN_OPS' | 'ADMIN_RESI' | 'PACKER';

export const ROLE_LABEL: Record<Role, string> = {
  ADMIN_WH: 'Leader Warehouse',
  ADMIN_OPS: 'Admin OPS',
  ADMIN_RESI: 'Operator Resi',
  PACKER: 'Packer',
};

export const ROLE_DESC: Record<Role, string> = {
  ADMIN_WH: 'Approval request & retur, scan retur, Generate Order, Batch History, Data All, export/download/cetak resi, Label Generator, Scan Packing (termasuk membatalkan scan), Serah Terima Kurir, Stock Opname, Pesanan Batal, user',
  ADMIN_OPS: 'Membuat Inbound/Outbound Request dan melihat riwayat pengajuan miliknya',
  ADMIN_RESI: 'Generate Order, Data Rekap, upload & matching resi, upload ulang, lewati pesanan, Label Generator',
  PACKER: 'Scan Packing, Serah Terima Kurir, scan retur, dan Stock Opname (retur & selisih opname perlu disetujui Leader)',
};

const KANTOR: Role[] = ['ADMIN_WH', 'ADMIN_OPS', 'ADMIN_RESI']; // semua peran selain Packer
const SCAN: Role[] = ['PACKER', 'ADMIN_WH'];
const RTS: Role[] = ['ADMIN_WH', 'ADMIN_OPS', 'PACKER']; // Admin OPS hanya melihat

export const PAGE_ACCESS: Record<string, Role[]> = {
  '/dashboard': KANTOR,
  '/rekapharian': ['ADMIN_WH'],
  '/product': ['ADMIN_WH', 'ADMIN_OPS'],
  '/hadiah': ['ADMIN_WH', 'ADMIN_OPS'],
  '/inboundproduct': ['ADMIN_WH', 'ADMIN_OPS'],
  '/outboundproduct': ['ADMIN_WH', 'ADMIN_OPS'],
  '/inboundrts': RTS,
  '/pesananbatal': ['ADMIN_WH'],
  '/stockopname': SCAN,
  '/generateorder': ['ADMIN_WH', 'ADMIN_RESI'],
  '/batchhistory': ['ADMIN_WH'],
  '/dataall': ['ADMIN_WH'],
  '/scanpacking': SCAN,
  '/serahterima': SCAN,
  '/cetakrekap': ['ADMIN_WH'],
  '/managementuser': ['ADMIN_WH'],
  '/profil': [...KANTOR, 'PACKER'],
};

/** Halaman pertama setelah login, juga tujuan kalau membuka halaman yang tidak boleh diakses. */
export const homeOf = (role: Role) => (role === 'PACKER' ? '/scanpacking' : '/dashboard');

export function canAccess(role: Role | undefined, path: string): boolean {
  if (!role) return false;
  const allowed = PAGE_ACCESS[path];
  return allowed ? allowed.includes(role) : true;
}

// Aksi spesifik — dipakai di UI dan divalidasi ulang di API
export const CAN = {
  requestStock: (r?: Role) => r === 'ADMIN_OPS',
  approveStock: (r?: Role) => r === 'ADMIN_WH',
  manageProduct: (r?: Role) => r === 'ADMIN_OPS' || r === 'ADMIN_WH',
  inputRts: (r?: Role) => r === 'ADMIN_WH' || r === 'PACKER', // Packer: PENDING sampai Leader approve
  approveRts: (r?: Role) => r === 'ADMIN_WH',
  generateOrder: (r?: Role) => r === 'ADMIN_RESI' || r === 'ADMIN_WH',
  matchResi: (r?: Role) => r === 'ADMIN_RESI' || r === 'ADMIN_WH',
  operateBatch: (r?: Role) => r === 'ADMIN_WH', // Batch History, Data All, export, download & cetak resi
  cancelScan: (r?: Role) => r === 'ADMIN_WH', // juga membatalkan tanda Diambil Kurir
  approveOpname: (r?: Role) => r === 'ADMIN_WH', // Packer: selisihnya PENDING sampai Leader approve
  manageUser: (r?: Role) => r === 'ADMIN_WH',
};

export const ROLES = {
  WH: ['ADMIN_WH'] as Role[],
  OPS: ['ADMIN_OPS'] as Role[],
  RESI_WH: ['ADMIN_RESI', 'ADMIN_WH'] as Role[],
  STOCK: ['ADMIN_WH', 'ADMIN_OPS'] as Role[],
  KANTOR,
  SCAN,
  RTS,
};
