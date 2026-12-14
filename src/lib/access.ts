// Hak akses per peran (RBAC). Selalu dipakai dari role akun login — tidak ada nama user yang di-hardcode.
// Ubah di sini kalau ada menu/aksi yang mau dibuka/ditutup untuk peran tertentu.
export type Role = 'ADMIN_WH' | 'ADMIN_OPS' | 'ADMIN_RESI';

export const ROLE_LABEL: Record<Role, string> = {
  ADMIN_WH: 'Leader Warehouse',
  ADMIN_OPS: 'Admin OPS',
  ADMIN_RESI: 'Operator Resi',
};

export const ROLE_DESC: Record<Role, string> = {
  ADMIN_WH: 'Approval request, RTS, Generate Order, Batch History, Data All, export/download/cetak resi, user',
  ADMIN_OPS: 'Membuat Inbound/Outbound Request dan melihat riwayat pengajuan miliknya',
  ADMIN_RESI: 'Generate Order, Data Rekap, upload & matching resi, upload ulang, lewati pesanan',
};

const ALL: Role[] = ['ADMIN_WH', 'ADMIN_OPS', 'ADMIN_RESI'];

export const PAGE_ACCESS: Record<string, Role[]> = {
  '/dashboard': ALL,
  '/rekapharian': ['ADMIN_WH'],
  '/product': ['ADMIN_WH', 'ADMIN_OPS'],
  '/hadiah': ['ADMIN_WH', 'ADMIN_OPS'],
  '/inboundproduct': ['ADMIN_WH', 'ADMIN_OPS'],
  '/outboundproduct': ['ADMIN_WH', 'ADMIN_OPS'],
  '/inboundrts': ['ADMIN_WH', 'ADMIN_OPS'],
  '/generateorder': ['ADMIN_WH', 'ADMIN_RESI'],
  '/batchhistory': ['ADMIN_WH'],
  '/dataall': ['ADMIN_WH'],
  '/cetakrekap': ['ADMIN_WH'],
  '/managementuser': ['ADMIN_WH'],
  '/profil': ALL,
};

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
  inputRts: (r?: Role) => r === 'ADMIN_WH',
  approveRts: (r?: Role) => r === 'ADMIN_WH',
  generateOrder: (r?: Role) => r === 'ADMIN_RESI' || r === 'ADMIN_WH',
  matchResi: (r?: Role) => r === 'ADMIN_RESI' || r === 'ADMIN_WH',
  operateBatch: (r?: Role) => r === 'ADMIN_WH', // Batch History, Data All, export, download & cetak resi
  manageUser: (r?: Role) => r === 'ADMIN_WH',
};

export const ROLES = {
  WH: ['ADMIN_WH'] as Role[],
  OPS: ['ADMIN_OPS'] as Role[],
  RESI_WH: ['ADMIN_RESI', 'ADMIN_WH'] as Role[],
  STOCK: ['ADMIN_WH', 'ADMIN_OPS'] as Role[],
  ALL,
};
