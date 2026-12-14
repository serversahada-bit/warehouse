import bcrypt from 'bcryptjs';
import prisma from '@/lib/db';
import { fail, handle, ok, requireUser } from '@/lib/auth';

// Ganti password akun sendiri
export const POST = handle(async (req: Request) => {
  const me = await requireUser();
  const { lama, baru } = (await req.json()) as { lama?: string; baru?: string };
  if (!lama || !baru) return fail('Password lama dan baru harus diisi.');
  if (baru.length < 6) return fail('Password baru minimal 6 karakter.');

  const user = await prisma.user.findUnique({ where: { id: me.id } });
  if (!user || !(await bcrypt.compare(lama, user.password))) return fail('Password lama salah.');

  await prisma.user.update({ where: { id: me.id }, data: { password: await bcrypt.hash(baru, 10) } });
  return ok(null, 'Password berhasil diganti.');
});
