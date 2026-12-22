// Buat akun Super Admin pertama. Password TIDAK ditulis di kode: isi lewat environment variable.
//   SUPERADMIN_PASSWORD='rahasia-anda' npm run db:superadmin
//   (opsional) SUPERADMIN_USERNAME=superadmin  SUPERADMIN_NAME='Super Admin'
// Aman dijalankan berulang: kalau username-nya sudah ada, tidak ada yang diubah.
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const username = (process.env.SUPERADMIN_USERNAME ?? 'superadmin').trim().toLowerCase();
  const name = (process.env.SUPERADMIN_NAME ?? 'Super Admin').trim();
  const password = process.env.SUPERADMIN_PASSWORD ?? '';
  if (!/^[a-z0-9._]{3,30}$/.test(username)) throw new Error('SUPERADMIN_USERNAME 3-30 karakter: huruf kecil, angka, titik, underscore.');
  if (password.length < 8) throw new Error('Isi SUPERADMIN_PASSWORD minimal 8 karakter.');

  const ada = await prisma.user.findUnique({ where: { username } });
  if (ada) {
    console.log(`User "${username}" sudah ada (${ada.role}${ada.aktif ? '' : ', nonaktif'}). Tidak ada yang diubah.`);
    return;
  }
  await prisma.user.create({
    data: {
      username, name, role: 'SUPER_ADMIN', password: await bcrypt.hash(password, 10),
      logDiubah: { create: { oleh: 'sistem', perubahan: 'Akun dibuat sebagai Super Admin (prisma/superadmin.mjs)' } },
    },
  });
  console.log(`Super Admin "${username}" dibuat. Login lalu ganti password-nya di halaman Profil kalau perlu.`);
}

main()
  .catch((e) => { console.error(e.message ?? e); process.exit(1); })
  .finally(() => prisma.$disconnect());
