import bcrypt from 'bcryptjs';
import prisma from '@/lib/db';
import { fail, handle, ok, requireSuperAdmin } from '@/lib/auth';
import { ROLE_LABEL } from '@/lib/access';
import { isRole, simpanIzin, userJson, userSelect } from '@/lib/users';

export const GET = handle(async () => {
  await requireSuperAdmin();
  return ok((await prisma.user.findMany({ orderBy: { id: 'asc' }, select: userSelect })).map(userJson));
});

// { username, name, password, role, izin: [...] } — izin dicentang Super Admin (awalnya terisi bawaan role)
export const POST = handle(async (req: Request) => {
  const me = await requireSuperAdmin();
  const b = (await req.json()) as { username?: string; name?: string; password?: string; role?: string; izin?: unknown };
  const username = b.username?.trim().toLowerCase();
  if (!username || !/^[a-z0-9._]{3,30}$/.test(username)) return fail('Username 3-30 karakter: huruf kecil, angka, titik, underscore.');
  if (!b.name?.trim()) return fail('Nama wajib diisi.');
  if (!b.password || b.password.length < 6) return fail('Password minimal 6 karakter.');
  if (!isRole(b.role)) return fail('Role wajib dipilih.');
  if (await prisma.user.findUnique({ where: { username } })) return fail('Username sudah dipakai.');

  const user = await prisma.user.create({
    data: {
      username, name: b.name.trim(), role: b.role, izin: simpanIzin(b.role, b.izin), password: await bcrypt.hash(b.password, 10),
      logDiubah: { create: { oleh: me.username, perubahan: `Akun dibuat sebagai ${ROLE_LABEL[b.role]}` } },
    },
    select: userSelect,
  });
  return ok(userJson(user), `User ${user.name} ditambahkan.`);
});
