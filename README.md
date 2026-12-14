# Great Warehouse

Warehouse Management System PT Sahada Laku Utama, **terintegrasi dengan POS GreatSales** (`D:\Coding\Oktober\pos`).
Tema, logo, dan favicon sama dengan POS. Stack: Next.js 16.2 · React 19 · Prisma 5 · MySQL (XAMPP) · Tailwind 4 · pdf-lib · unpdf · exceljs · jszip.

## Arsitektur singkat

- **Master produk & stok ada di POS**: tabel `products`, `warehouse_stock` (good/bad per gudang), `inventory_adjustments` (riwayat).
  WMS membaca/menulis langsung ke database POS (lintas database di server MySQL yang sama). Perubahan stok POS dan catatan
  WMS berjalan dalam **satu transaksi atomik**.
- **Database WMS** (`greatwarehouse`) hanya menyimpan data milik WMS: request, RTS, Data Rekap (staging order), batch, resi, histori cetak, user.
- WMS **tidak** mengubah status pesanan POS. Yang ditulis ke POS hanya: stok gudang (+ riwayat), produk (Edit Produk saja; Tambah Produk dimatikan 2026-12-05, produk baru dibuat di POS),
  dan `tracking_number` + referensi file resi di tabel `shipments*`.
- POS sudah memotong stok saat order dibuat, jadi WMS **tidak** memotong stok lagi untuk order.

## Menjalankan

1. Nyalakan MySQL (XAMPP) atau dobel-klik `Jalankan.bat`.
2. Pertama kali: `npm install`, lalu `npm run db:setup`.
3. `npm run build` → `npm start` (port 3100). Dari WiFi yang sama: `http://<IP-laptop>:3100`.

### Konfigurasi `.env.local`

| Variabel | Isi |
|---|---|
| `DATABASE_URL` | database WMS (`greatwarehouse`) |
| `POS_DB_NAME` | database POS. **Saat pengembangan: `posphp_wms` (salinan sandbox, bukan data asli)** |
| `POS_WAREHOUSE_ID` | gudang POS yang dikelola (1 = HERBIYON MADIUN) |
| `POS_UPLOAD_ROOT` | folder upload POS (gambar produk) |
| `POS_SYNC_ENABLED` | `1` aktif / `0` mati (mode uji: resi tidak ditulis ke POS) |
| `WMS_SYNC_KEY` | kunci bersama untuk tombol Download Resi di POS |
| `AUTO_GENERATE_MINUTES` | Generate Order otomatis tiap N menit (0 = mati) |

### Akun awal (password `admin123`, ganti di menu Profil)

| Username | Peran | Akses |
|---|---|---|
| danu | Leader Warehouse | approval request & RTS, Generate Order, Batch History, Data All, export/download/cetak resi, user |
| erma | Admin OPS (requester) | Inbound/Outbound Request + riwayat pengajuan miliknya |
| intan | Operator Resi | Generate Order, Data Rekap, upload & matching resi, upload ulang, lewati |

Hak akses diatur per peran di `src/lib/access.ts` dan divalidasi ulang di setiap API (bukan berdasarkan nama user).

## Alur

**Stok**: Requester membuat request (PENDING, stok tetap) → Leader approve sesuai barang aktual:
qty = request → APPROVED, qty < request → PARTIALLY_APPROVED (request ditutup), Reject → wajib alasan, stok tetap.
Validasi `0 < approved ≤ request`, stok tidak boleh minus, approval ganda/serentak ditolak. Stok sebelum/sesudah tersimpan.

**Inbound RTS**: input → PENDING → Approval: Approved = produk bagus (good stock), Reject = produk rusak (bad stock).

**Hadiah** (menu Inventory → Hadiah): stok hadiah POS (`gifts` + `warehouse_gift_stock`) memakai alur yang sama —
Inbound/Outbound Request, Inbound RTS, History Stock — dengan `itemType = gift` (kode dokumen `…HDH<id>-NN`).
Perubahan stok tercatat di `inventory_adjustments` dengan `item_type = 'gift'`. Master hadiah (nama/SKU/status) tetap dikelola di POS.
Di pesanan, item `is_gift = 1` dibaca sebagai hadiah: CRM menyimpan `gifts.id` di `product_id`, CSO menyimpan `product_id` NULL
sehingga dicocokkan lewat nama hadiah. Hadiah tampil berlabel HADIAH dan dihitung terpisah di Rekap Harian (tidak masuk kolom produk).
**Bundle** tidak punya stok sendiri: POS sudah memecahnya menjadi item produk saat pesanan dibuat.

**Order & resi**:
1. Generate Order (otomatis + tombol + notifikasi POS) menarik pesanan POS `processing` dan `ready_to_ship` di gudang ini (sumber orders / orders_cso / orders_crm) ke Data Rekap. Kunci unik = sumber + ID pesanan, jadi generate ulang tidak menduplikasi.
2. Operator Resi upload PDF resi **J&T** atau **Ninja** (boleh banyak label). Kunci = **nomor resi di bawah barcode**, dicocokkan persis dengan resi yang tercatat di POS (semua gudang; milik pesanan lain/dobel → ditolak). Resi belum ada di POS → cadangan Order ID dari **Notes** (J&T) / **Keterangan** (Ninja), hanya untuk pesanan yang belum punya resi di POS. Resi di POS tidak pernah ditimpa.
   Status: Matched / Unmatched (ID tidak ada, ambigu, kosong, resi duplikat, beda ekspedisi) / Upload Failed (tak terbaca). Pesanan: Waiting AWB / Matched / Skipped.
3. Resi matched → file per halaman disimpan, ditautkan, lalu disinkron ke POS (`shipments*.tracking_number`, `wms_awb_file_id`). Gagal sinkron → status "gagal sinkron" + Retry.
   Resi matched + tersinkron → status pesanan POS **processing → ready_to_ship** (dan status WMS ikut).
   Status WMS selalu mengikuti POS: POS memberi tahu WMS tiap status berubah (`/api/integration/pos-status`, kunci `WMS_SYNC_KEY`; di POS `src/lib/wmsNotify.ts`), plus sinkron otomatis sebagai cadangan. Kalau di POS dikembalikan ke **processing**, resi dilepas (WMS kembali Waiting AWB, resi di POS dikosongkan, file lama tetap di histori).
4. Leader: **Batch History** & **Data All** (data sumber sama) → Export Excel, Download Resi (ZIP: hanya resi valid + RINGKASAN.txt), Print Resi, Cetak Rekap Data.
5. Cetak: Not Printed → Printed (First Print) → Reprinted (konfirmasi + username/waktu cetak sebelumnya). Histori tidak ditimpa; klik ganda tidak mencatat dua kali.
   Download/Export tidak mengubah status cetak.

## Sisi POS (branch git `wms-integration` di `D:\Coding\Oktober\pos`)

- `prisma/manual-migrations/20261202_add_wms_awb_columns.sql` — hanya **menambah** kolom `wms_awb_file_id`, `wms_awb_synced_at` ke `shipments`, `shipments_cso`, `shipments_crm`.
- `src/app/api/olahan/route.ts` — Data Pesanan ikut membaca `wms_awb_file_id` (dicek dulu kolomnya ada, jadi aman di database lama).
- `src/app/olahan/page.tsx` — tombol **Download Resi** di bawah nomor resi.
- `src/app/api/olahan/resi/route.ts` — unduhan attachment (cek login POS → ambil file dari WMS pakai `WMS_SYNC_KEY`).
- POS butuh env tambahan: `WMS_URL` (mis. `http://127.0.0.1:3100`) dan `WMS_SYNC_KEY` (sama dengan WMS).

## Go-live ke data asli (urutan aman)

1. Backup database POS produksi.
2. Jalankan migrasi `20261202_add_wms_awb_columns.sql` di database POS produksi (hanya menambah kolom).
3. WMS: `POS_DB_NAME=<db produksi>`, `POS_SYNC_ENABLED=0` dulu → uji Generate Order (hanya membaca).
4. Merge & deploy branch `wms-integration` POS, isi `WMS_URL` + `WMS_SYNC_KEY`.
5. Nyalakan `POS_SYNC_ENABLED=1`. Terakhir baru pakai approval stok.

Syarat: database WMS dan POS harus berada di server MySQL yang sama (dipakai untuk transaksi atomik lintas database).

## Keterbatasan yang masih ada

- **Format resi Ninja asli belum diuji**: pembaca diuji dengan PDF label buatan (teks "Keterangan: <Order ID>" + resi `NV…`). Perlu contoh PDF resi Ninja asli untuk memastikan.
- **OCR belum ada**: PDF hasil scan/gambar tercatat Upload Failed (minta file asli dari dashboard Ninja).
- **Buat Resi** butuh API resmi Ninja (akun + API key); tombolnya menjelaskan dependensi ini dan tidak membuat nomor fiktif.
- Status cetak = perintah cetak yang dijalankan user; browser tidak bisa memastikan kertas benar-benar tercetak.
