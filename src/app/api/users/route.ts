import bcrypt from 'bcryptjs';
import prisma from '@/lib/db';
import { fail, handle, ok, requireUser } from '@/lib/auth';

const select = { id: true, username: true, name: true, role: true, aktif: true, createdAt: true } as const;

export const GET = handle(async () => {
  await requireUser(['ADMIN_WH']);
  return ok(await prisma.user.findMany({ orderBy: { id: 'asc' }, select }));
});

export const POST = handle(async (req: Request) => {
  await requireUser(['ADMIN_WH']);
  const b = (await req.json()) as { username?: string; name?: string; password?: string; role?: string };
  const username = b.username?.trim().toLowerCase();
  if (!username || !/^[a-z0-9._]{3,30}$/.test(username)) return fail('Username 3-30 karakter: huruf kecil, angka, titik, underscore.');
  if (!b.name?.trim()) return fail('Nama wajib diisi.');
  if (!b.password || b.password.length < 6) return fail('Password minimal 6 karakter.');
  if (!['ADMIN_WH','ADMIN_OPS','ADMIN_RESI'].includes(b.role ?? '')) return fail('Role wajib dipilih.');
  if (await prisma.user.findUnique({ where: { username } })) return fail('Username sudah dipakai.');

  const user = await prisma.user.create({
    data: { username, name: b.name.trim(), role: b.role as 'ADMIN_WH' | 'ADMIN_OPS' | 'ADMIN_RESI', password: await bcrypt.hash(b.password, 10) },
    select,
  });
  return ok(user, `User ${user.name} ditambahkan.`);
});
