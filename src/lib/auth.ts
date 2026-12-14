import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { decodeSession, SESSION_COOKIE, type SessionUser } from './session';
import type { Role } from './access';
import prisma from './db';

export async function getSession(): Promise<SessionUser | null> {
  const store = await cookies();
  return decodeSession(store.get(SESSION_COOKIE)?.value);
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Ambil user login; lempar 401/403 kalau tidak login atau role tidak diizinkan. */
export async function requireUser(roles?: Role[]): Promise<SessionUser> {
  const session = await getSession();
  if (!session) throw new HttpError(401, 'Sesi habis, silakan login ulang.');
  // Cek ulang ke database supaya user yang dinonaktifkan / diganti role langsung berlaku.
  const db = await prisma.user.findUnique({ where: { id: session.id }, select: { aktif: true, role: true, name: true } });
  if (!db || !db.aktif) throw new HttpError(401, 'Akun tidak aktif, silakan login ulang.');
  const user: SessionUser = { ...session, role: db.role, name: db.name };
  if (roles && !roles.includes(user.role)) throw new HttpError(403, 'Anda tidak punya akses untuk aksi ini.');
  return user;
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
