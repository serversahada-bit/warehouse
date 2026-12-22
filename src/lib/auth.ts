import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { cookieSesi, decodeSession, encodeSession, SESSION_COOKIE, type SessionUser } from './session';
import { izinUser, punyaSalah, type Izin } from './access';
import prisma from './db';

export async function getSession() {
  const store = await cookies();
  return decodeSession(store.get(SESSION_COOKIE)?.value);
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** User login dengan role & izin terbaru dari database (bukan dari cookie). Null kalau tidak login / dinonaktifkan. */
export async function getFreshUser(): Promise<(SessionUser & { exp: number }) | null> {
  const session = await getSession();
  if (!session) return null;
  const db = await prisma.user.findUnique({ where: { id: session.id }, select: { aktif: true, role: true, name: true, izin: true } });
  if (!db || !db.aktif) return null;
  return { ...session, role: db.role, name: db.name, izin: izinUser(db.role, db.izin) };
}

/**
 * Ambil user login; lempar 401/403 kalau tidak login atau tidak punya izinnya. `izin` = cukup punya salah satu.
 * Role & izin dibaca ulang dari database supaya perubahan dari Super Admin langsung berlaku; cookie-nya ikut diperbarui
 * supaya menu & pengecekan halaman menyusul.
 */
export async function requireUser(izin?: Izin | readonly Izin[]): Promise<SessionUser> {
  const session = await getSession();
  if (!session) throw new HttpError(401, 'Sesi habis, silakan login ulang.');
  const user = await getFreshUser();
  if (!user) {
    try {
      (await cookies()).set(SESSION_COOKIE, '', { path: '/', maxAge: 0 }); // supaya halaman login tidak mengalihkan balik
    } catch {
      // bukan di Route Handler
    }
    throw new HttpError(401, 'Akun tidak aktif, silakan login ulang.');
  }
  if (user.role !== session.role || user.name !== session.name || user.izin.join() !== session.izin.join()) {
    try {
      (await cookies()).set(SESSION_COOKIE, encodeSession(user, session.exp), cookieSesi(Math.max(0, session.exp - Math.floor(Date.now() / 1000))));
    } catch {
      // bukan di Route Handler: cookie-nya diperbarui di permintaan API berikutnya
    }
  }
  const me: SessionUser = { id: user.id, username: user.username, name: user.name, role: user.role, izin: user.izin };
  if (izin !== undefined && !punyaSalah(me, typeof izin === 'string' ? [izin] : izin)) throw new HttpError(403, 'Anda tidak punya akses untuk aksi ini.');
  return me;
}

/** Hanya Super Admin (Management User). */
export async function requireSuperAdmin(): Promise<SessionUser> {
  const me = await requireUser();
  if (me.role !== 'SUPER_ADMIN') throw new HttpError(403, 'Hanya Super Admin yang bisa mengelola user.');
  return me;
}

export function ok(data: unknown = null, message?: string) {
  return NextResponse.json({ ok: true, data, message });
}

export function fail(message: string, status = 400) {
  return NextResponse.json({ ok: false, message }, { status });
}

/** Bungkus handler API supaya error (HttpError / validasi) jadi JSON rapi. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (err) {
      if (err instanceof HttpError) return fail(err.message, err.status);
      console.error(err);
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
      return fail(msg, 500);
    }
  };
}
