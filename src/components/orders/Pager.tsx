'use client';

export default function Pager({ page, size, total, onPage }: { page: number; size: number; total: number; onPage: (p: number) => void }) {
  const last = Math.max(1, Math.ceil(total / size));
  if (total <= size) return <p className="mt-3 text-xs text-[var(--text-muted)]">{total} pesanan</p>;
  return (
    <div className="flex items-center justify-between gap-3 mt-3 text-sm">
      <span className="text-xs text-[var(--text-muted)]">
        {(page - 1) * size + 1}–{Math.min(page * size, total)} dari {total} pesanan
      </span>
      <div className="flex gap-2">
        <button className="btn btn--secondary btn--sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Sebelumnya</button>
        <span className="px-2 py-1 font-bold">{page} / {last}</span>
        <button className="btn btn--secondary btn--sm" disabled={page >= last} onClick={() => onPage(page + 1)}>Berikutnya</button>
      </div>
    </div>
  );
}
