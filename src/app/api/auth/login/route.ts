import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { fail, handle } from '@/lib/auth';
import { izinUser } from '@/lib/access';
import { cookieSesi, encodeSession, SESSION_COOKIE, SESSION_MAX_AGE } from '@/lib/session';

export const POST = handle(async (req: Request) => {
  const { username, password } = (await req.json()) as { username?: string; password?: string };
  if (!username || !password) return fail('Username dan password harus diisi.');

  const user = await prisma.user.findUnique({ where: { username: username.trim().toLowerCase() } });
  if (!user || !(await bcrypt.compare(password, user.password))) {
    return fail('Username atau password salah.', 401);
  }
  if (!user.aktif) return fail('Akun ini dinonaktifkan. Hubungi Super Admin.', 403);

  const sessionUser = { id: user.id, username: user.username, name: user.name, role: user.role, izin: izinUser(user.role, user.izin) };
  const res = NextResponse.json({ ok: true, data: sessionUser });
  res.cookies.set(SESSION_COOKIE, encodeSession(sessionUser), cookieSesi(SESSION_MAX_AGE));
  return res;
});
