'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  type LucideIcon,
  Home,
  FileText,
  Package,
  Boxes,
  Gift,
  ArrowDownToLine,
  ArrowUpFromLine,
  LogIn,
  ShoppingCart,
  ListChecks,
  Layers,
  PackageX,
  ClipboardCheck,
  Truck,
  Database,
  Archive,
  ScanLine,
  Users,
  ChevronDown,
  ChevronRight,
  X,
  LogOut,
} from 'lucide-react';
import { useUser } from './UserContext';
import { canAccess, punya, ROLE_LABEL, type Izin } from '@/lib/access';

type Counts = { pendingInbound: number; pendingOutbound: number; pendingRts: number; pesananBatal: number; pendingOpname: number; matchedUnprinted: number; menungguKurir: number };
type Child = { href: string; label: string; icon: LucideIcon; countKey?: keyof Counts; izin?: Izin }; // izin = syarat angkanya tampil
type Group = { key: string; label: string; icon: LucideIcon; href?: string; children: Child[] };

export default function Sidebar({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const pathname = usePathname();
  const user = useUser();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [counts, setCounts] = useState<Counts | null>(null);

  useEffect(() => {
    onClose();
    let alive = true;
    fetch('/api/dashboard?ringkas=1', { cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => alive && j.ok && setCounts(j.data))
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const groups: Group[] = [
    { key: 'dashboard', label: 'Dashboard', icon: Home, href: '/dashboard', children: [{ href: '/rekapharian', label: 'Rekap Harian', icon: FileText }] },
    {
      key: 'inventory', label: 'Inventory', icon: Package,
      children: [
        { href: '/product', label: 'Product', icon: Boxes },
        { href: '/hadiah', label: 'Hadiah', icon: Gift },
        { href: '/inboundproduct', label: 'Inbound Req', icon: ArrowDownToLine, countKey: 'pendingInbound', izin: 'request.approve' },
        { href: '/outboundproduct', label: 'Outbound Req', icon: ArrowUpFromLine, countKey: 'pendingOutbound', izin: 'request.approve' },
        { href: '/inboundrts', label: 'Inbound RTS', icon: LogIn, countKey: 'pendingRts', izin: 'rts.approve' },
        { href: '/pesananbatal', label: 'Pesanan Batal', icon: PackageX, countKey: 'pesananBatal' },
        { href: '/stockopname', label: 'Stock Opname', icon: ClipboardCheck, countKey: 'pendingOpname', izin: 'opname.approve' },
      ],
    },
    {
      key: 'order', label: 'Order', icon: ShoppingCart,
      children: [
        { href: '/generateorder', label: 'Generate Order', icon: ListChecks },
        { href: '/batchhistory', label: 'Batch History', icon: Layers },
        { href: '/dataall', label: 'Data All', icon: Database, countKey: 'matchedUnprinted', izin: 'batch.operasi' },
        { href: '/dataallold', label: 'Data All Old', icon: Archive },
        { href: '/scanpacking', label: 'Scan Packing', icon: ScanLine },
        { href: '/serahterima', label: 'Serah Terima Kurir', icon: Truck, countKey: 'menungguKurir' },
      ],
    },
    { key: 'user', label: 'Management User', icon: Users, href: '/managementuser', children: [] },
  ];

  const aktif = (href: string) => pathname === href || pathname.startsWith(`${href}/`); // /dataall bukan /dataallold

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.href = '/login';
  };

  return (
    <>
      <div className={`sidebar__overlay ${isOpen ? 'sidebar__overlay--open' : ''}`} onClick={onClose} aria-hidden="true" />
      <aside className={`sidebar ${isOpen ? 'sidebar--open' : ''}`}>
        <div className="sidebar__header">
          <div className="sidebar__brand">
            <div className="sidebar__brand-mark">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/app-logo.png" alt="Great Warehouse logo" className="w-full h-full object-contain" />
            </div>
            <div>
              <h2 className="sidebar__brand-title">Great Warehouse</h2>
              <p className="m-0 mt-0.5 text-[11px] leading-tight text-[var(--text-muted)]">Sahada Laku Utama -<br />Warehouse management system</p>
            </div>
          </div>
          <button onClick={onClose} className="sidebar__close" aria-label="Tutup menu">
            <X size={20} />
          </button>
        </div>

        <nav className="sidebar__nav grid gap-2.5 content-start">
          {groups.map((g) => {
            const kids = g.children.filter((c) => canAccess(user, c.href));
            const selfOk = g.href ? canAccess(user, g.href) : kids.length > 0;
            if (!selfOk) return null;
            const Icon = g.icon;
            const childActive = kids.some((c) => aktif(c.href)) || (g.key === 'order' && pathname.startsWith('/cetakrekap'));
            const expanded = open[g.key] ?? childActive;

            if (!kids.length) {
              return (
                <Link key={g.key} href={g.href!} className={`nav-item ${pathname === g.href ? 'nav-item--current' : ''}`}>
                  <span className="nav-item__label"><Icon size={18} strokeWidth={2.2} /> {g.label}</span>
                  {g.key === 'user' && <ChevronRight size={16} />}
                </Link>
              );
            }

            return (
              <div key={g.key}>
                {g.href ? (
                  <div className={`nav-item ${pathname === g.href ? 'nav-item--current' : ''}`} style={{ padding: 0 }}>
                    <Link href={g.href} className="nav-item__label flex-1" style={{ padding: '10px 0 10px 12px' }}>
                      <Icon size={18} strokeWidth={2.2} /> {g.label}
                    </Link>
                    <button className="px-3 py-2.5 cursor-pointer" onClick={() => setOpen((s) => ({ ...s, [g.key]: !expanded }))} aria-label={`Buka ${g.label}`}>
                      {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                    </button>
                  </div>
                ) : (
                  <button className="nav-item" onClick={() => setOpen((s) => ({ ...s, [g.key]: !expanded }))}>
                    <span className="nav-item__label"><Icon size={18} strokeWidth={2.2} /> {g.label}</span>
                    {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                  </button>
                )}
                <div className={`nav-children ${expanded ? '' : 'nav-children--closed'}`}>
                  {kids.map((c) => {
                    const CIcon = c.icon;
                    const n = c.countKey && counts && (!c.izin || punya(user, c.izin)) ? counts[c.countKey] : 0;
                    return (
                      <Link key={c.href} href={c.href} className={`nav-sub ${aktif(c.href) ? 'nav-sub--active' : ''}`}>
                        <span className="flex items-center gap-2.5"><CIcon size={17} strokeWidth={2.1} /> {c.label}</span>
                        {n ? <span className="sidebar__count">{n}</span> : null}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="sidebar__footer">
          <div className="sidebar__user">
            <Link href="/profil" className="flex items-center gap-3 flex-1 min-w-0" title="Profil saya">
              <div className="sidebar__avatar">{user.name.charAt(0).toUpperCase()}</div>
              <div className="sidebar__user-body">
                <p className="sidebar__user-name">{user.name}</p>
                <p className="sidebar__user-role">{ROLE_LABEL[user.role]}</p>
              </div>
            </Link>
            <button onClick={logout} className="sidebar__logout" title="Logout">
              <LogOut size={16} strokeWidth={2.5} />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
