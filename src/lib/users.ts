// Management User (hanya Super Admin): validasi role & izin, pengaman Super Admin terakhir, dan riwayat perubahan.

import type { Prisma } from '@prisma/client';
import { AKSI, izinUser, MENU, rapikanIzin, ROLE_LABEL, type Izin, type Role } from './access';

export const userSelect = { id: true, username: true, name: true, role: true, izin: true, aktif: true, createdAt: true } as const;
type Baris = Prisma.UserGetPayload<{ select: typeof userSelect }>;

/** izin = yang berlaku; custom = sudah diatur Super Admin (bukan bawaan role). */
export const userJson = (u: Baris) => ({ ...u, izin: izinUser(u.role, u.izin), custom: u.role !== 'SUPER_ADMIN' && !!u.izin });

export const isRole = (v: unknown): v is Role => typeof v === 'string' && Object.hasOwn(ROLE_LABEL, v);

/** Isi kolom User.izin: Super Admin selalu semua izin, jadi tidak disimpan. */
export const simpanIzin = (role: Role, izin: unknown) => (role === 'SUPER_ADMIN' ? null : JSON.stringify(rapikanIzin(izin)));

const NAMA = new Map<string, string>([...MENU.map((m) => [m.key, m.label] as const), ...AKSI.map((a) => [a.key, a.label] as const)]);

/** Teks riwayat: apa saja yang berubah. Kosong = tidak ada yang berubah. */
export function bedanya(lama: { name: string; role: Role; izin: string | null; aktif: boolean }, baru: { name: string; role: Role; izin: string | null; aktif: boolean }, password: boolean): string {
  const out: string[] = [];
  if (lama.name !== baru.name) out.push(`Nama: ${lama.name} → ${baru.name}`);
  if (lama.role !== baru.role) out.push(`Role: ${ROLE_LABEL[lama.role]} → ${ROLE_LABEL[baru.role]}`);
  const a = new Set<Izin>(izinUser(lama.role, lama.izin));
  const b = new Set<Izin>(izinUser(baru.role, baru.izin));
  const tambah = [...b].filter((k) => !a.has(k)).map((k) => NAMA.get(k) ?? k);
  const kurang = [...a].filter((k) => !b.has(k)).map((k) => NAMA.get(k) ?? k);
  if (tambah.length) out.push(`Izin ditambah: ${tambah.join(', ')}`);
  if (kurang.length) out.push(`Izin dicabut: ${kurang.join(', ')}`);
  if (lama.aktif !== baru.aktif) out.push(baru.aktif ? 'Diaktifkan' : 'Dinonaktifkan');
  if (password) out.push('Password diganti');
  return out.join('\n');
}
