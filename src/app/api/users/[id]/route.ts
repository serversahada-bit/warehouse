import bcrypt from 'bcryptjs';
import prisma from '@/lib/db';
import { fail, handle, ok, requireUser } from '@/lib/auth';

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireUser(['ADMIN_WH']);
  const id = Number((await ctx.params).id);
  const b = (await req.json()) as { name?: string; role?: string; aktif?: boolean; password?: string };

  const data: { name?: string; role?: 'ADMIN_WH' | 'ADMIN_OPS' | 'ADMIN_RESI'; aktif?: boolean; password?: string } = {};
  if (b.name !== undefined) {
    if (!b.name.trim()) return fail('Nama tidak boleh kosong.');
    data.name = b.name.trim();
  }
  if (b.role !== undefined) {
    if (!['ADMIN_WH','ADMIN_OPS','ADMIN_RESI'].includes(b.role ?? '')) return fail('Role tidak valid.');
    data.role = b.role as 'ADMIN_WH' | 'ADMIN_OPS' | 'ADMIN_RESI';
  }
  if (b.aktif !== undefined) data.aktif = Boolean(b.aktif);
  if (b.password) {
    if (b.password.length < 6) return fail('Password minimal 6 karakter.');
    data.password = await bcrypt.hash(b.password, 10);
  }

  if (id === me.id && (data.aktif === false || data.role !== undefined && data.role !== 'ADMIN_WH')) {
    return fail('Tidak bisa menonaktifkan / menurunkan role akun sendiri.');
  }

  const user = await prisma.user.update({
    where: { id },
    data,
    select: { id: true, username: true, name: true, role: true, aktif: true },
  });
  return ok(user, 'User diperbarui.');
});
