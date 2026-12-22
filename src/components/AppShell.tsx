'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Menu } from 'lucide-react';
import Sidebar from './Sidebar';
import { UserProvider } from './UserContext';
import { ROLE_LABEL } from '@/lib/access';
import type { SessionUser } from '@/lib/session';

export default function AppShell({ user: awal, children }: { user: SessionUser; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [user, setUser] = useState(awal);
  const pathname = usePathname();

  // Izin bisa diubah Super Admin kapan saja: menu & tombol ikut berubah saat pindah halaman, tanpa login ulang
  useEffect(() => {
    let alive = true;
    fetch('/api/auth/me', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j: { ok: boolean; data?: SessionUser }) => {
        if (!alive || !j.ok || !j.data) return;
        const u = j.data;
        setUser((lama) => (lama.role === u.role && lama.name === u.name && lama.izin.join() === u.izin.join() ? lama : u));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pathname]);

  return (
    <UserProvider user={user}>
      <div className="app-shell">
        <Sidebar isOpen={open} onClose={() => setOpen(false)} />
        <div className="app-shell__content">
          <div className="app-shell__column">
            {/* Header band seperti mockup: label role di kanan */}
            <header className="topbar no-print">
              <div className="topbar__left">
                <button
                  onClick={() => setOpen(true)}
                  className="topbar__menu w-10 h-10 items-center justify-center rounded-xl border border-purple-200 bg-white text-purple-700"
                  aria-label="Buka menu"
                >
                  <Menu size={20} />
                </button>
                <p className="topbar__title">Great Warehouse</p>
              </div>
              <div className="topbar__role">
                <div>
                  <b>{ROLE_LABEL[user.role]}</b>
                  <span>{user.name}</span>
                </div>
              </div>
            </header>
            <main className="app-shell__main">{children}</main>
          </div>
        </div>
      </div>
    </UserProvider>
  );
}
