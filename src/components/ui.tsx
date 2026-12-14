'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Loader2, X, Inbox, Filter, MoreVertical, Hourglass, Check, XCircle, Truck, PackageCheck, RotateCcw, Ban, Printer, Boxes,
} from 'lucide-react';

export function PageHeader({ eyebrow, title, desc, actions }: { eyebrow?: string; title: string; desc?: string; actions?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1 className="m-0 mt-2 text-[26px] leading-tight font-extrabold tracking-tight">{title}</h1>
        {desc && <p className="m-0 mt-2 text-sm text-[var(--text-soft)]">{desc}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 no-print">{actions}</div>}
    </div>
  );
}

/** Baris tombol atas halaman: tombol aksi di kiri, "Filter Halaman" di kanan (seperti mockup). */
export function ActionBar({ left, right }: { left?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 mb-5 no-print">
      <div className="flex flex-wrap items-center gap-2">{left}</div>
      <div className="flex flex-wrap items-center gap-2">{right}</div>
    </div>
  );
}

/** Tombol "Filter Halaman" + popover isi filter */
export function FilterButton({ active, onReset, children }: { active: number; onReset: () => void; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button className="btn btn--secondary" onClick={() => setOpen((v) => !v)} style={{ boxShadow: '0 3px 0 rgba(168,85,247,.12)' }}>
        <Filter size={16} fill="currentColor" /> Filter Halaman
        {active > 0 && <span className="sidebar__count">{active}</span>}
      </button>
      {open && (
        <div className="filter-pop">
          {children}
          <div className="flex justify-between gap-2 pt-1">
            <button className="btn btn--cancel btn--sm" onClick={onReset}>Reset</button>
            <button className="btn btn--primary btn--sm" onClick={() => setOpen(false)}>Tutup</button>
          </div>
        </div>
      )}
    </div>
  );
}

export type KebabItem = { label: string; icon?: React.ReactNode; onClick: () => void; danger?: boolean };

/** Tombol bulat ⋮ dengan menu aksi (Approval / Hapus / Inbound Stock / ...) */
export function Kebab({ items }: { items: KebabItem[] }) {
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!pos) return;
    const close = (e: Event) => {
      if (e.type === 'mousedown' && (ref.current?.contains(e.target as Node) || menuRef.current?.contains(e.target as Node))) return;
      setPos(null);
    };
    document.addEventListener('mousedown', close);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', close);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [pos]);
  if (!items.length) return <span className="inline-block w-[34px]" />;
  const toggle = () => {
    if (pos) return setPos(null);
    const r = ref.current!.getBoundingClientRect();
    const estH = items.length * 40 + 12;
    const top = r.bottom + 6 + estH > window.innerHeight ? Math.max(8, r.top - estH - 6) : r.bottom + 6;
    setPos({ top, right: Math.max(8, window.innerWidth - r.right) });
  };
  return (
    <div className="relative" ref={ref}>
      <button className={`kebab ${pos ? 'kebab--open' : ''}`} onClick={toggle} aria-label="Menu aksi">
        <MoreVertical size={18} />
      </button>
      {pos && (
        <div className="menu" ref={menuRef} style={{ position: 'fixed', top: pos.top, right: pos.right, left: 'auto' }}>
          {items.map((it) => (
            <button
              key={it.label}
              className={`menu__item ${it.danger ? '!text-red-600' : ''}`}
              onClick={() => { setPos(null); it.onClick(); }}
            >
              {it.icon} {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Baris sel bergaris: SKU | Nama Produk | Harga | ... */
export function Cells({ cells }: { cells: { label: string; value: React.ReactNode }[] }) {
  return (
    <div className="cells" style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}>
      {cells.map((c) => (
        <div key={c.label} className="cells__cell">
          <p className="cells__label">{c.label}</p>
          <div className="cells__value">{c.value ?? '-'}</div>
        </div>
      ))}
    </div>
  );
}

const CHIP: Record<string, [string, string, React.ReactNode]> = {
  PENDING: ['chip--pending', 'PENDING', <Hourglass key="i" size={14} />],
  APPROVED: ['chip--approved', 'APPROVED', <Check key="i" size={14} strokeWidth={3} />],
  REJECTED: ['chip--rejected', 'REJECT', <XCircle key="i" size={14} />],
  SHIPPING: ['chip--shipping', 'SHIPPING', <Truck key="i" size={14} />],
  DELIVERED: ['chip--delivered', 'DELIVERED', <PackageCheck key="i" size={14} />],
  RTS: ['chip--rts', 'RTS', <RotateCcw key="i" size={14} />],
  CANCEL: ['chip--cancel', 'CANCEL', <Ban key="i" size={14} />],
  CETAK: ['chip--cetak', 'RESI DICETAK', <Printer key="i" size={14} />],
  PARTIALLY_APPROVED: ['chip--partial', 'PARTIALLY APPROVED', <Check key="i" size={14} strokeWidth={3} />],
  WAITING_AWB: ['chip--pending', 'WAITING AWB', <Hourglass key="i" size={14} />],
  MATCHED: ['chip--approved', 'MATCHED', <Check key="i" size={14} strokeWidth={3} />],
  SKIPPED: ['chip--cancel', 'SKIPPED', <Ban key="i" size={14} />],
  UNMATCHED: ['chip--rejected', 'UNMATCHED', <XCircle key="i" size={14} />],
  UPLOAD_FAILED: ['chip--rejected', 'UPLOAD FAILED', <XCircle key="i" size={14} />],
  NOT_PRINTED: ['chip--cancel', 'NOT PRINTED', <Printer key="i" size={14} />],
  PRINTED: ['chip--cetak', 'PRINTED', <Printer key="i" size={14} />],
  REPRINTED: ['chip--reprint', 'REPRINTED', <Printer key="i" size={14} />],
  SYNC_FAILED: ['chip--rejected', 'GAGAL SINKRON POS', <XCircle key="i" size={14} />],
  SYNCED: ['chip--approved', 'SINKRON POS', <Check key="i" size={14} strokeWidth={3} />],
};

/** Status pesanan POS — label & warna sama dengan Data Pesanan POS. */
export const POS_STATUS_BADGE: Record<string, { label: string; className: string }> = {
  pending: { label: 'Pending', className: 'bg-amber-50 text-amber-600 border-amber-200' },
  processing: { label: 'Processing', className: 'bg-blue-50 text-blue-600 border-blue-200' },
  ready_to_ship: { label: 'Ready To Ship', className: 'bg-teal-50 text-teal-600 border-teal-200' },
  shipped: { label: 'Shipped', className: 'bg-purple-50 text-purple-600 border-purple-200' },
  completed: { label: 'Completed', className: 'bg-emerald-50 text-emerald-600 border-emerald-200' },
  rts: { label: 'RTS', className: 'bg-orange-50 text-orange-600 border-orange-200' },
  problem: { label: 'Problem', className: 'bg-red-50 text-red-600 border-red-200' },
  cancelled: { label: 'Cancelled', className: 'bg-slate-100 text-slate-500 border-slate-200' },
};

export function PosStatusBadge({ status, prefix }: { status: string; prefix?: string }) {
  const s = POS_STATUS_BADGE[status] ?? { label: status, className: 'bg-slate-50 text-slate-600 border-slate-200' };
  return <span className={`inline-block px-2.5 py-1 rounded border text-xs font-bold whitespace-nowrap ${s.className}`}>{prefix}{s.label}</span>;
}

export function Chip({ status }: { status: string }) {
  const [cls, label, icon] = CHIP[status] ?? ['chip--stock', status, null];
  return <span className={`chip ${cls}`}>{icon}{label}</span>;
}

export function StockChip({ qty }: { qty: number }) {
  return <span className="chip chip--stock"><Boxes size={14} /> {qty.toLocaleString('id-ID')} Pcs</span>;
}

export function TabLabel({ children }: { children: React.ReactNode }) {
  return <span className="tab-label">{children}</span>;
}

export function Modal({
  open, title, onClose, children, footer, size,
}: {
  open: boolean; title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; size?: 'lg';
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${size === 'lg' ? 'modal--lg' : ''}`} role="dialog" aria-modal="true">
        <div className="modal__header">
          <h3 className="modal__title">{title}</h3>
          <button className="sidebar__logout" onClick={onClose} aria-label="Tutup">
            <X size={18} />
          </button>
        </div>
        <div className="modal__body">{children}</div>
        {footer && <div className="modal__footer">{footer}</div>}
      </div>
    </div>
  );
}

/** Footer modal standar mockup: Batal (merah muda) + tombol simpan */
export function ModalButtons({ onCancel, onOk, okLabel = 'Simpan', busy, disabled }: {
  onCancel: () => void; onOk: () => void; okLabel?: string; busy?: boolean; disabled?: boolean;
}) {
  return (
    <>
      <button className="btn btn--cancel" style={{ minWidth: 110 }} onClick={onCancel}>Batal</button>
      <button className="btn btn--primary" style={{ minWidth: 110 }} onClick={onOk} disabled={busy || disabled}>
        {busy ? 'Memproses...' : okLabel}
      </button>
    </>
  );
}

export function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="form-label">{label}</span>
      {children}
      {hint && <span className="block mt-1 text-xs text-[var(--text-muted)]">{hint}</span>}
    </label>
  );
}

/** Input angka dengan akhiran "pcs" seperti mockup */
export function PcsInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="suffix-input">
      <input type="number" min={1} className="form-input" {...props} />
      <span>pcs</span>
    </div>
  );
}

const BADGE: Record<string, [string, string]> = {
  PENDING: ['badge--pending', 'PENDING'],
  APPROVED: ['badge--approved', 'APPROVED'],
  REJECTED: ['badge--rejected', 'REJECT'],
  SHIPPING: ['badge--shipping', 'SHIPPING'],
  DELIVERED: ['badge--delivered', 'DELIVERED'],
  RTS: ['badge--rts', 'RTS'],
  CANCEL: ['badge--cancel', 'CANCEL'],
};

export function StatusBadge({ status }: { status: string }) {
  const [cls, label] = BADGE[status] ?? ['badge--purple', status];
  return <span className={`badge ${cls}`}>{label}</span>;
}

export function Loading({ text = 'Memuat data...' }: { text?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-sm text-[var(--text-muted)]">
      <Loader2 size={18} className="animate-spin" /> {text}
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-14 text-sm text-[var(--text-muted)] border border-dashed border-purple-300 rounded-2xl bg-[var(--surface-soft)]">
      <Inbox size={22} /> {text}
    </div>
  );
}

export function ProductLogo({ src, nama, size = 56 }: { src: string | null; nama: string; size?: number }) {
  return (
    <div
      className="shrink-0 rounded-full border-2 border-purple-900/70 bg-white flex items-center justify-center overflow-hidden"
      style={{ width: size, height: size }}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt={nama} className="w-full h-full object-contain" />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src="/app-logo.png" alt="logo" className="w-3/4 h-3/4 object-contain" />
      )}
    </div>
  );
}
