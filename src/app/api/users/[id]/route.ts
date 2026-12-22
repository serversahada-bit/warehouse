import bcrypt from 'bcryptjs';
import prisma from '@/lib/db';
import { fail, handle, HttpError, ok, requireSuperAdmin } from '@/lib/auth';
import { bedanya, isRole, simpanIzin, userJson, userSelect } from '@/lib/users';

type Ctx = { params: Promise<{ id: string }> };

// Riwayat perubahan akun ini
export const GET = handle(async (_req: Request, ctx: Ctx) => {
  await requireSuperAdmin();
  const id = Number((await ctx.params).id);
  return ok(await prisma.userLog.findMany({ where: { userId: id }, orderBy: { id: 'desc' }, take: 50, select: { id: true, oleh: true, perubahan: true, createdAt: true } }));
});

// { name?, role?, izin?, aktif?, password? }. Akun sendiri tidak bisa dinonaktifkan / diturunkan, dan harus selalu ada Super Admin aktif.
export const PATCH = handle(async (req: Request, ctx: Ctx) => {
  const me = await requireSuperAdmin();
  const id = Number((await ctx.params).id);
  const b = (await req.json()) as { name?: string; role?: string; izin?: unknown; aktif?: boolean; password?: string };

  if (b.password && b.password.length < 6) return fail('Password minimal 6 karakter.');
  const hash = b.password ? await bcrypt.hash(b.password, 10) : null;

  const pesan = await prisma.$transaction(async (tx) => {
    const lama = await tx.user.findUnique({ where: { id }, select: userSelect });
    if (!lama) throw new HttpError(404, 'User tidak ditemukan.');
    const baru = { name: lama.name, role: lama.role, izin: lama.izin, aktif: lama.aktif };
    if (b.name !== undefined) {
      if (!b.name.trim()) throw new HttpError(400, 'Nama tidak boleh kosong.');
      baru.name = b.name.trim();
    }
    if (b.role !== undefined) {
      if (!isRole(b.role)) throw new HttpError(400, 'Role tidak valid.');
      baru.role = b.role;
    }
    if (b.izin !== undefined || baru.role !== lama.role) baru.izin = simpanIzin(baru.role, b.izin ?? userJson(lama).izin);
    if (b.aktif !== undefined) baru.aktif = Boolean(b.aktif);

    if (id === me.id && (!baru.aktif || baru.role !== 'SUPER_ADMIN')) throw new HttpError(400, 'Tidak bisa menonaktifkan / menurunkan role akun sendiri.');
    if (lama.role === 'SUPER_ADMIN' && lama.aktif && (!baru.aktif || baru.role !== 'SUPER_ADMIN')) {
      const lain = await tx.user.count({ where: { role: 'SUPER_ADMIN', aktif: true, id: { not: id } } });
      if (!lain) throw new HttpError(400, 'Harus selalu ada minimal satu Super Admin aktif.');
    }

    const perubahan = bedanya(lama, baru, !!hash);
    if (!perubahan) return 'Tidak ada yang berubah.';
    await tx.user.update({
      where: { id },
      data: { ...baru, ...(hash ? { password: hash } : {}), logDiubah: { create: { oleh: me.username, perubahan } } },
    });
    return `User ${baru.name} diperbarui.`;
  });
  const user = await prisma.user.findUnique({ where: { id }, select: userSelect });
  return ok(user && userJson(user), pesan);
});
