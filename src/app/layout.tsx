import type { Metadata } from 'next';
import './globals.css';
import AppShell from '@/components/AppShell';
import { getFreshUser } from '@/lib/auth';

export const metadata: Metadata = {
  title: 'Great Warehouse',
  description: 'Warehouse Management System Sahada Laku Utama — stok, request inbound/outbound, retur, dan order.',
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const fresh = await getFreshUser(); // izin terbaru dari database, bukan salinan di cookie
  const user = fresh && { id: fresh.id, username: fresh.username, name: fresh.name, role: fresh.role, izin: fresh.izin };
  return (
    <html lang="id" suppressHydrationWarning>
      <body className="antialiased">{user ? <AppShell user={user}>{children}</AppShell> : children}</body>
    </html>
  );
}
