'use client';

import { optionKey, type StockOption } from '@/lib/types';

/** Dropdown barang stok, dikelompokkan Produk / Hadiah. value = "product:1" / "gift:30". */
export default function ItemSelect({
  options, value, onChange, emptyLabel, showSku = false, activeOnly = false, untukInbound = false,
}: {
  options: StockOption[];
  value: string;
  onChange: (v: string) => void;
  emptyLabel: string;
  showSku?: boolean;
  activeOnly?: boolean;
  untukInbound?: boolean; // hadiah yang stoknya dari Produk Utama tidak bisa dipilih
}) {
  const list = activeOnly ? options.filter((o) => o.status === 'active' || optionKey(o) === value) : options;
  const label = (o: StockOption) => `${o.name}${showSku && o.itemType === 'product' && o.sku ? ` [${o.sku}]` : ''}${o.status === 'inactive' ? ' (tidak aktif)' : ''}`;
  const dikunci = (o: StockOption) => untukInbound && !!o.linkedProduct;
  return (
    <select className="form-input" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{emptyLabel}</option>
      <optgroup label="Produk">
        {list.filter((o) => o.itemType === 'product').map((o) => <option key={optionKey(o)} value={optionKey(o)}>{label(o)}</option>)}
      </optgroup>
      <optgroup label="Hadiah">
        {list.filter((o) => o.itemType === 'gift').map((o) => <option key={optionKey(o)} value={optionKey(o)} disabled={dikunci(o)}>{label(o)}{dikunci(o) ? ` (stok dari produk ${o.linkedProduct})` : ''}</option>)}
      </optgroup>
    </select>
  );
}
