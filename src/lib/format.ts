// Helper format yang aman dipakai di client maupun server.

export function rupiah(n: number | null | undefined): string {
  return `Rp. ${(n ?? 0).toLocaleString('id-ID')}`;
}

export function angka(n: number | null | undefined): string {
  return (n ?? 0).toLocaleString('id-ID');
}

const pad = (n: number) => String(n).padStart(2, '0');

// Semua jam di aplikasi ditampilkan dalam WIB (UTC+7, tanpa DST), tidak tergantung zona waktu
// laptop/HP yang membuka atau server tempat aplikasi berjalan.
export const WIB_MS = 7 * 3600000;

/** Komponen tanggal-jam WIB dari sebuah waktu. */
export function wibParts(v: string | Date | number = new Date()) {
  const d = new Date(new Date(v).getTime() + WIB_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() };
}

/** 25-11-2026 15:07:12 (WIB) */
export function tglJam(v: string | Date | null | undefined): string {
  if (!v) return '-';
  const p = wibParts(v);
  return `${pad(p.d)}-${pad(p.m)}-${p.y} ${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}`;
}

/** 25-11-2026 (untuk kolom @db.Date, dibaca sebagai UTC) */
export function tgl(v: string | Date | null | undefined): string {
  if (!v) return '-';
  const d = new Date(v);
  return `${pad(d.getUTCDate())}-${pad(d.getUTCMonth() + 1)}-${d.getUTCFullYear()}`;
}

/** YYYY-MM-DD hari ini (WIB) untuk default input date */
export function todayInput(): string {
  const p = wibParts();
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

/** YYYYMMDDHHmm (WIB) untuk nama file */
export function stampWib(v: string | Date | number = new Date()): string {
  const p = wibParts(v);
  return `${p.y}${pad(p.m)}${pad(p.d)}${pad(p.h)}${pad(p.mi)}`;
}

/** Ubah "YYYY-MM-DD" jadi Date UTC tengah malam (cocok untuk kolom @db.Date). */
export function dateOnly(s: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error(`Format tanggal tidak valid: ${s}`);
  return new Date(`${s}T00:00:00.000Z`);
}
