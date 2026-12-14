// Data awal Great Warehouse: akun demo per peran.
// Produk, stok, ekspedisi, dan order TIDAK di-seed — semuanya dibaca dari database POS.
// Aman dijalankan berulang (upsert, tidak menimpa password yang sudah diganti).
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const users = [
  { username: 'danu', name: 'Danu', role: 'ADMIN_WH' }, // Leader Warehouse
  { username: 'erma', name: 'Erma', role: 'ADMIN_OPS' }, // Requester
  { username: 'intan', name: 'Intan', role: 'ADMIN_RESI' }, // Operator resi
];

async function main() {
  const password = await bcrypt.hash('admin123', 10);
  for (const u of users) {
    await prisma.user.upsert({ where: { username: u.username }, update: {}, create: { ...u, password } });
  }
  console.log(`Seed selesai: ${users.length} user.`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
