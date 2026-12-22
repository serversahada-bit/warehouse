import { createHmac, timingSafeEqual } from 'node:crypto';
import { izinUser, rapikanIzin, type Izin, type Role } from './access';

export const SESSION_COOKIE = 'gw_session';
export const SESSION_MAX_AGE = 60 * 60 * 12; // 12 jam

export type SessionUser = {
  id: number;
  username: string;
  name: string;
  role: Role;
  izin: Izin[]; // salinan di cookie hanya untuk menu & pengecekan halaman; API selalu membaca ulang dari database
};

type Payload = SessionUser & { exp: number };

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s) throw new Error('SESSION_SECRET belum diisi di .env.local');
  return s;
}

function sign(data: string) {
  return createHmac('sha256', secret()).update(data).digest('base64url');
}

/** `exp` dipertahankan saat cookie diperbarui karena izinnya berubah, supaya sesi tetap habis 12 jam setelah login. */
export function encodeSession(user: SessionUser, exp = Math.floor(Date.now() / 1000) + SESSION_MAX_AGE): string {
  const payload: Payload = { id: user.id, username: user.username, name: user.name, role: user.role, izin: user.izin, exp };
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${data}.${sign(data)}`;
}

export function decodeSession(token: string | undefined | null): (SessionUser & { exp: number }) | null {
  if (!token) return null;
  const [data, sig] = token.split('.');
  if (!data || !sig) return null;
  const expected = Buffer.from(sign(data));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, 'base64url').toString()) as Payload;
    if (payload.exp < Math.floor(Date.now() / 1000)) return null;
    const izin = Array.isArray(payload.izin) ? rapikanIzin(payload.izin) : izinUser(payload.role, null); // cookie lama tanpa izin
    return { id: payload.id, username: payload.username, name: payload.name, role: payload.role, izin, exp: payload.exp };
  } catch {
    return null;
  }
}

/** Opsi cookie sesi. Isi COOKIE_SECURE=1 kalau aplikasi dipasang di belakang https; default off supaya akses LAN (http://192.168.x.x) tetap bisa login. */
export const cookieSesi = (maxAge: number) => ({ httpOnly: true, sameSite: 'lax' as const, secure: process.env.COOKIE_SECURE === '1', path: '/', maxAge });
