import type { Metadata } from 'next';
import './globals.css';
import AppShell from '@/components/AppShell';
import { getSession } from '@/lib/auth';

export const metadata: Metadata = {
  title: 'Great Warehouse',
  description: 'Warehouse Management System Sahada Laku Utama — stok, request inbound/outbound, retur, dan order.',
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const user = await getSession();
  return (
    <html lang="id" suppressHydrationWarning>
      <body className="antialiased">{user ? <AppShell user={user}>{children}</AppShell> : children}</body>
    </html>
  );
}
