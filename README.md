# Great Warehouse

Warehouse Management System PT Sahada Laku Utama, **terintegrasi dengan POS GreatSales** (`D:\Coding\Oktober\pos`).
Tema, logo, dan favicon sama dengan POS. Stack: Next.js 16.2 · React 19 · Prisma 5 · MySQL (XAMPP) · Tailwind 4 · pdf-lib · unpdf · exceljs · jszip.

## Arsitektur singkat

- **Master produk & stok ada di POS**: tabel `products`, `warehouse_stock` (good/bad per gudang), `inventory_adjustments` (riwayat).
  WMS membaca/menulis langsung ke database POS (lintas database di server MySQL yang sama). Perubahan stok POS dan catatan
  WMS berjalan dalam **satu transaksi atomik**.
- **Database WMS** (`greatwarehouse`) hanya menyimpan data milik WMS: request, RTS, Data Rekap (staging order), batch, resi, histori cetak, user.
- WMS **tidak pernah menulis resi atau status pesanan ke POS** (sejak 2026-12-18). Admin mengisi resi dan mengubah status (Ready To Ship, Shipped, RTS) di POS, untuk Soscom maupun Marketplace. Yang ditulis WMS ke POS hanya: stok gudang (+ riwayat) dan produk (Edit Produk saja; Tambah Produk dimatikan 2026-12-05, produk baru dibuat di POS).
  Kolom `wms_awb_*` di `shipments*` tetap ada tapi tidak diisi lagi.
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
| `WMS_SYNC_KEY` | kunci bersama untuk tombol Download Resi di POS |
| `AUTO_GENERATE_MINUTES` | Generate Order otomatis tiap N menit (0 = mati) |

### Akun & hak akses

**Super Admin** dibuat sekali lewat Terminal (password tidak ditulis di kode, minimal 8 karakter):

```bash
SUPERADMIN_PASSWORD='password-anda' npm run db:superadmin   # opsional: SUPERADMIN_USERNAME (default superadmin), SUPERADMIN_NAME
```

Akun lain (`npm run db:seed`: danu, erma, intan dengan password `admin123`, ganti di menu Profil) dan akun baru dibuat Super Admin di **Management User**.

- **Super Admin**: semua menu & aksi. Hanya Super Admin yang bisa membuka Management User; harus selalu ada minimal satu yang aktif, dan akun sendiri tidak bisa dinonaktifkan / diturunkan.
- Role lain (Leader Warehouse, Admin OPS, Operator Resi, Packer) hanya **label jabatan**. Aksesnya dicentang per user: **menu** yang muncul dan **aksi khusus** (buat / approve request, kelola produk, input / approve retur, Generate Order, upload & matching resi, export / download / cetak resi, Cancel pesanan di Data All, batalkan scan & Diambil Kurir, approve selisih opname). Daftarnya di `src/lib/access.ts` (`MENU`, `AKSI`), disimpan di `User.izin` (JSON).
- User yang belum pernah diatur memakai izin **bawaan role** (`BAWAAN`), sama dengan akses sebelum izin per user ada. Data All Old bawaannya hanya untuk Super Admin. User baru: centangan awal ikut role yang dipilih.
- Tanpa izin Approve request: hanya melihat & menghapus request sendiri. Request buatan sendiri tidak bisa di-approve sendiri (kecuali Super Admin). Retur / opname dari user tanpa izin Approve menunggu approval.
- Setiap perubahan akun (role, izin, aktif, password) tercatat di `UserLog` dan tampil di form Edit User.
- API membaca izin dari database setiap kali dipanggil, jadi perubahan langsung berlaku; menu ikut berubah saat user pindah halaman (cookie sesinya diperbarui otomatis). Halaman pertama setelah login = menu pertama yang dicentang.

## Alur

**Stok**: Requester membuat request dari tombol di halaman Inbound/Outbound Req, atau menu ⋮ di Produk/Hadiah (PENDING, stok tetap) → Leader approve sesuai barang aktual (Quantity Kedatangan):
qty = request → APPROVED, qty < request → PARTIALLY_APPROVED (request ditutup), Reject → wajib alasan, stok tetap.
Barang datang lebih dari request: approve sebatas request, kelebihannya dibuatkan request baru. Validasi `0 < approved ≤ request`, stok tidak boleh minus, approval ganda/serentak ditolak. Stok sebelum/sesudah tersimpan.

**Inbound RTS** (`/inboundrts`, `src/lib/retur.ts`, `/api/rts`): satu data = satu paket. Resi (atau Order ID) di-scan, isi pesanan dibaca langsung dari POS, lalu tiap barang diisi jumlah good & bad.
Leader yang input → langsung APPROVED: stok bertambah. Packer → PENDING sampai Leader approve (good/bad boleh dikoreksi, tercatat di catatan).
Status POS **tidak** diubah WMS: Admin mengubahnya ke RTS sendiri di POS. Pesanan harus `shipped` atau sudah `rts` di POS (dicek lagi saat disimpan / di-approve). Pesanan yang sudah `rts` tetap bisa dicatat sekali, karena **Input Retur di POS tidak menambah stok**. Status lain, gudang lain, dan resi yang sudah pernah diretur (`ReturRts.kunci`) ditolak.
Jumlah kurang dari isi paket wajib ada keterangan. Resi yang tidak ada di POS → Tambah Retur Manual (hanya menambah stok). Retur yang sudah APPROVED tidak bisa dibatalkan; koreksinya lewat Outbound Request atau penyesuaian di POS.

**Tersedia, Diproses, Total (fisik)** (`src/lib/stok.ts`, hanya `POS_WAREHOUSE_ID`): dihitung saat halaman dibuka, tidak disimpan.
- **Tersedia** = stok POS. POS memotongnya saat pesanan dibuat.
- **Diproses** = isi pesanan pending / paid / processing / ready_to_ship / problem yang paketnya belum di-scan di Scan Packing. Pesanan marketplace hanya dihitung kalau stoknya dipotong POS (`stock_state = deducted`) dan statusnya pending / processing / ready_to_ship.
- **Batal** = isi pesanan cancelled yang belum di-scan dan belum dikembalikan ke stok.
- **Total (fisik)** = Tersedia + Diproses + Batal, yaitu yang seharusnya ada di rak. Berkurang saat paket di-scan, bukan saat pesanan dibuat. Pesanan shipped / completed / rts dianggap sudah keluar walau tidak di-scan; daftarnya di Serah Terima Kurir, tab Lupa di-scan (14 hari terakhir).

Titik awal: saat pertama dijalankan, semua pesanan lama yang sudah shipped / completed / rts / cancelled dicatat sekali di `StokPesanan` supaya tidak ikut dihitung. Selisih lama dibereskan lewat opname pertama.

**Pesanan Batal** (`/pesananbatal`, Leader; `src/lib/batal.ts`): pembatalan di POS tidak mengembalikan stok, jadi Leader mengecek barangnya lalu Kembalikan ke stok, atau Barang tidak ada (wajib keterangan). Tiap pesanan hanya bisa diproses sekali (`StokPesanan.kunci`). Kalau pesanannya diaktifkan lagi di POS setelah dikembalikan, muncul peringatan dengan tombol Potong lagi. Pesanan marketplace tidak masuk ke sini: POS mengembalikan stoknya sendiri saat dibatalkan sebelum dikirim.

**Stock Opname** (`/stockopname`, `src/lib/opname.ts`): Packer atau Leader mengisi hitungan fisik good & bad; angka sistem baru tampil setelah hitungan diisi. Good dibandingkan dengan Total (fisik). Barang yang dikosongkan tidak ikut diopname, dan tiap selisih wajib ada keterangan.
Yang dihitung: barang di rak dan paket yang belum di-scan. Paket yang sudah di-scan tidak dihitung walau belum diambil kurir. Selama menghitung sampai hasilnya disimpan, tahan dulu scan, approval, dan retur.
Hanya Leader yang menyetujui selisih (hitungan Leader langsung berlaku). Yang diterapkan ke stok POS adalah **selisihnya**, bukan angka hitungannya, jadi pesanan yang masuk sesudahnya tidak tertimpa. Hanya boleh ada satu opname PENDING. Hadiah yang dihubungkan ke produk dihitung jadi satu dengan produknya dan selisihnya masuk ke produk.

**History Stock** (Excel, menu ⋮ Produk/Hadiah): `inventory_adjustments` + stok keluar karena pesanan (dibaca dari item pesanan, karena POS memotong stok saat pesanan dibuat tanpa mencatatnya). Perubahan langsung di menu Stok POS tidak punya riwayat.

**Hadiah** (menu Inventory → Hadiah): stok hadiah POS (`gifts` + `warehouse_gift_stock`) memakai alur yang sama —
Inbound/Outbound Request, Inbound RTS, History Stock — dengan `itemType = gift` (kode dokumen `…HDH<id>-NN`).
Hadiah yang dihubungkan ke Produk Utama di POS (`gifts.product_id`) tidak bisa di-inbound, sama seperti di POS: stoknya ditambah lewat Alokasi Hadiah di POS.
Perubahan stok tercatat di `inventory_adjustments` dengan `item_type = 'gift'`. Master hadiah (nama/SKU/status) tetap dikelola di POS.
Di pesanan, item `is_gift = 1` dibaca sebagai hadiah: CRM menyimpan `gifts.id` di `product_id`, CSO menyimpan `product_id` NULL
sehingga dicocokkan lewat nama hadiah. Hadiah tampil berlabel HADIAH dan dihitung terpisah di Rekap Harian (tidak masuk kolom produk).
**Bundle** tidak punya stok sendiri: POS sudah memecahnya menjadi item produk saat pesanan dibuat.

**Order & resi**:
1. Generate Order (otomatis + tombol + notifikasi POS) menarik pesanan POS **`ready_to_ship` saja** (sumber orders / orders_cso / orders_crm, dan marketplace) ke Data Rekap. Ready To Ship = Admin sudah mengisi resinya di POS; pesanan processing belum ditarik. Kunci unik = sumber + ID pesanan, jadi generate ulang tidak menduplikasi.
   Tombol Generate Order menarik gudang yang **dicentang** di halaman itu (daftar dari tabel `warehouses` POS, pilihan disimpan per user di browser). Generate otomatis & notifikasi POS hanya menarik pesanan baru dari `POS_WAREHOUSE_ID`.
   Halaman Generate Order punya dua jenis pesanan yang terpisah: **Soscom** (tiga sumber di atas) dan **Marketplace** (filter `jenis`). Masing-masing punya Belum / Sudah diproses, Upload Resi, dan PDF Gabungan sendiri; Label Generator hanya di Soscom.
   **Marketplace** (`source = MP`): pesanan Shopee / TikTok / Lazada dari `marketplace_orders` POS. Semua akses tabelnya di `src/lib/pos.ts` karena susunannya berbeda (kurir & resi di tabel pesanan, tanpa hadiah, jam UTC). Resi dicocokkan lewat Order ID / nomor resi yang tercetak di halaman, dan nomor resi yang tercatat di POS wajib ada di halaman itu, jadi tidak tergantung format tiap ekspedisi. Admin mengubah statusnya ke Ready To Ship di POS sebelum ditarik; WMS tidak mengubah status maupun nomor resinya. Pesanan dikenali dari Order ID: dihapus lalu di-import ulang di POS tetap pesanan yang sama; yang dihapus dan tidak di-import lagi menjadi cancelled di WMS. Tanda **stok belum dipotong** = di-upload ke POS sebagai data saja.
   Stok, request, dan RTS tetap hanya untuk `POS_WAREHOUSE_ID`; RTS dengan resi milik pesanan gudang lain ditolak.
   Halaman Generate Order dibagi dua: **Belum diproses** dan **Sudah diproses** (resinya matched **atau** label internalnya sudah dibuat; filter `proses` di `src/lib/staged.ts`). **PDF Gabungan** ada di Sudah diproses dan memberi pilihan "yang belum dicetak saja" kalau ada resi yang sudah tercatat dicetak. Yang tercatat hanya Print Resi, bukan PDF yang diunduh lalu dicetak sendiri.
2. Operator Resi upload PDF resi **J&T**, **Ninja**, **ID Express**, atau **JNE** (boleh beberapa file sekaligus, boleh banyak label per file). Begitu matched, resi langsung dibuatkan **satu PDF label A6** berisi resi + daftar produk & jumlah + pita peringatan, urut nomor resi (`src/lib/label.ts`, menggantikan Resi Matcher A6 di `ff-backend-main`). Dipakai juga oleh Print Resi. File resi asli tetap disimpan apa adanya; download PDF tidak mengubah status cetak. Kunci = **nomor resi di bawah barcode**, dicocokkan persis dengan resi yang tercatat di POS (semua gudang; milik pesanan lain/dobel → ditolak). Resi belum ada di POS → ditolak (isi resinya di POS, ubah ke Ready To Ship, Generate, lalu upload lagi); tidak ada cadangan lewat Order ID, Order ID di **Notes** / **Keterangan** hanya dicatat sebagai info. Pesanan yang di POS belum Ready To Ship (pending / processing / problem) juga ditolak.
   Status: Matched / Unmatched (ID tidak ada, ambigu, kosong, resi duplikat, beda ekspedisi) / Upload Failed (tak terbaca). Pesanan: Waiting AWB / Matched / Skipped.
   **Label Generator** (tombol di halaman Generate Order, menggantikan Label Generator di `ff-backend-main`): label internal 105 × 148 mm untuk pesanan **Ready To Ship yang nomor resinya di POS diisi Order ID** (tanda tidak punya PDF resi) di gudang yang dicentang (`src/lib/labelGenerator.ts`, `/api/label`). Beda huruf besar/kecil dan spasi diabaikan (`jenisResiPos` di `src/lib/types.ts`). Resi yang kosong, atau yang bentuknya Order ID tapi bukan milik pesanan itu, hanya tampil sebagai peringatan dan tidak bisa dibuatkan label. Resi kurir diproses lewat Upload Resi. Setelah dikirim, Admin mengganti Order ID dengan resi asli di POS dan statusnya jadi Shipped, jadi label harus dibuat sebelum itu. Di Import Status POS, resi tanpa status otomatis menjadi Shipped. Daftarnya dipisah Belum berlabel / Sudah berlabel; pesanan dipilih lewat centang lalu jadi satu PDF. Status, resi, alamat, ongkir, catatan, dan barang dibaca langsung dari POS; alamat kosong tidak bisa dibuatkan label. Barcode & QR hanya berisi Order ID, jadi label bertuliskan "LABEL INTERNAL - BUKAN RESI KURIR". Status POS, status cetak, dan Rekap Harian tidak berubah; yang dicatat hanya batch `L…` dan `labelCount`, `labelLastAt`, `labelLastBy` di `StagedOrder`. Membuat label lagi untuk pesanan yang sama perlu konfirmasi. PDF tiap batch disimpan di `storage/label/` dan bisa diunduh ulang atau langsung dicetak dari Batch History tanpa membuat batch baru (tidak dihitung sebagai cetak resi).
3. Resi matched → file per halaman disimpan dan ditautkan ke pesanan. Tidak ada yang ditulis ke POS.
   Status WMS selalu mengikuti POS: lewat Generate Order (tombol & otomatis), dan notifikasi POS (`/api/integration/pos-status`, kunci `WMS_SYNC_KEY`) kalau POS-nya mengirim. Kalau di POS dikembalikan ke **processing**, resi dilepas **di WMS saja** (kembali Waiting AWB dan keluar dari daftar sampai Ready To Ship lagi; data POS tidak disentuh, file lama tetap di histori).
   Isi pesanan ikut disegarkan dari POS selama paketnya belum di-scan packing.
4. **Batch History** & **Data All Old** (data sumber sama) → Export Excel, Download Resi (ZIP: hanya resi valid + RINGKASAN.txt), Print Resi, Cetak Rekap Data. Batch History punya centang gudang (disimpan per user): jumlah, Export, Download PDF Gabungan (resi + SKU & qty), ZIP, dan Print hanya untuk gudang yang dicentang, dipakai untuk menyerahkan resi ke tim gudang lain.
   **Data All** (`/dataall`): hanya pesanan yang sudah diproses (resi matched atau label internal dibuat), tanpa status POS. Statusnya dari WMS: Belum scan, Sudah scan, Diambil kurir, Di-cancel. Export Excel (ditambah kolom rincian `SKU Produk n | Qty Produk n` setelah Alasan Cancel; SKU sama digabung, hadiah ikut dengan nama hadiah) & **Export Data Stok** (total Qty per SKU, hadiah terpisah, tanpa yang di-cancel) mengikuti pilihan / filter.
   **Cancel** (izin Cancel pesanan, alasan wajib; `cancelPesanan` di `src/lib/batal.ts`): hanya di WMS, status POS tidak diubah. Scan-nya dibatalkan, Scan Packing menolaknya (JANGAN DIKIRIM), tidak bisa ditandai Diambil Kurir, dan tidak bisa untuk paket yang sudah dibawa kurir. Stok pesanan Soscom gudang ini dikembalikan seperti Pesanan Batal (kode BTL, jadi tidak muncul lagi di Pesanan Batal kalau nanti dibatalkan di POS); pesanan marketplace dan gudang lain stoknya tidak berubah. **Batalkan Cancel** memotong stoknya lagi.
   **Batch** = satu klik Upload Resi (kode `R…`, semua file dalam satu klik) atau satu klik Generate Label (kode `L…`), berisi pesanan yang berhasil diproses (`src/lib/batch.ts`, tabel `BatchOrder`). Nomor urutnya satu deret per hari untuk kedua jenis (`R261215-001`, `L261215-002`, `R261215-003`). Upload tanpa resi matched tidak membuat batch. Generate Order tidak membuat batch; batch lamanya (`B…`) tetap di database tapi tidak ditampilkan. Batch History bisa disaring per tanggal batch (WIB).
   Kolom **Last Print** (`OrderBatch.lastPrintAt/By`) hanya terisi dari tombol Print di baris batch itu (Print Resi atau Print Label); cetak dari Data All, dari pilihan pesanan di dalam Detail batch, dan semua Download tidak dihitung. Kolom **Keterangan** (`OrderBatch.keterangan`, maks. 500 karakter) bisa diubah semua user yang bisa membuka Batch History; hanya isi terakhir beserta pengubah dan waktunya yang disimpan.
   Pesanan yang sudah punya resi ditolak di Upload Resi; koreksi lewat **Upload Ulang Resi** di menu pesanan (jadi batch baru). Pesanan berlabel internal tetap boleh menerima resi asli.
5. Cetak: Not Printed → Printed (First Print) → Reprinted (konfirmasi + username/waktu cetak sebelumnya). Histori tidak ditimpa; klik ganda tidak mencatat dua kali.
   Download/Export tidak mengubah status cetak.
6. **Scan Packing** (`/scanpacking`, peran Packer & Leader; `src/lib/scan.ts`, `/api/scan`): daftar paket dari batch (`R…` dan `L…`) pada tanggal terpilih, dibagi Belum scan / Sudah scan. Alat scan USB/Bluetooth dipakai sebagai keyboard (kode + Enter). Barcode dicocokkan dengan nomor resi, lalu Order ID. Hanya untuk paket yang dikemas di sini (`gudangDiSini`: `POS_WAREHOUSE_ID` dan semua gudang yang namanya diawali nama gudang itu, mis. HERBIYON MADIUN ENDORSE); gudang lain berhenti di Batch History. Paket yang di-scan lagi tidak dihitung dua kali; tombol **Perbarui** mengganti waktu scan dan nama packer-nya (bukan untuk paket yang sudah diambil kurir) dan wajib diberi alasan; data sebelumnya dan alasannya tersimpan di `ScanEvent` (`PERBARUI`). Pesanan yang sudah batal / retur di marketplace juga ditolak walaupun status POS-nya belum diubah.
   Dicatat per pesanan (`StagedOrder.scannedAt`, `scannedBy`), jadi pesanan di beberapa batch cukup di-scan sekali. Scan kedua hanya memberi peringatan. Pesanan cancelled / RTS (dicek langsung ke POS) dan resi yang sudah diganti ditolak. Status POS tidak berubah.
   Scan kembali ke Belum scan kalau dibatalkan Leader, nomor resinya diganti lewat Upload Ulang, atau resinya dilepas karena pesanan kembali ke processing. Riwayatnya di tabel `ScanEvent` (terlihat di Detail pesanan).
7. **Serah Terima Kurir** (`/serahterima`, angka di menunya = paket yang Menunggu Kurir; `src/lib/serahTerima.ts`, `/api/serahterima`): paket yang sudah di-scan dan menunggu kurir, dikelompokkan per ekspedisi. Paket dicentang lalu **Tandai Diambil Kurir** (`StagedOrder.diambilAt`, `diambilBy`). Hanya dicatat di WMS; status POS tidak berubah. Gudangnya sama dengan Scan Packing.
   Pesanan yang dibatalkan setelah di-scan tampil merah dan tidak bisa ditandai. Hanya Leader yang bisa membatalkan tanda. Paket yang sudah diambil hilang dari Sudah diproses di Generate Order (tetap ketemu lewat pencarian) dan resinya tidak bisa diganti.

## Sisi POS (branch git `wms-integration` di `D:\Coding\Oktober\pos`)

- `prisma/manual-migrations/20261202_add_wms_awb_columns.sql` — hanya **menambah** kolom `wms_awb_file_id`, `wms_awb_synced_at` ke `shipments`, `shipments_cso`, `shipments_crm`.
- `src/app/api/olahan/route.ts` — Data Pesanan ikut membaca `wms_awb_file_id` (dicek dulu kolomnya ada, jadi aman di database lama).
- `src/app/olahan/page.tsx` — tombol **Download Resi** di bawah nomor resi (tidak muncul lagi untuk resi baru, karena `wms_awb_file_id` tidak diisi sejak 2026-12-18).
- `src/app/api/olahan/resi/route.ts` — unduhan attachment (cek login POS → ambil file dari WMS pakai `WMS_SYNC_KEY`).
- POS butuh env tambahan: `WMS_URL` (mis. `http://127.0.0.1:3100`) dan `WMS_SYNC_KEY` (sama dengan WMS).

## Go-live ke data asli (urutan aman)

1. Backup database POS produksi.
2. Jalankan migrasi `20261202_add_wms_awb_columns.sql` di database POS produksi (hanya menambah kolom).
3. WMS: `POS_DB_NAME=<db produksi>` → uji Generate Order (hanya membaca).
4. Merge & deploy branch `wms-integration` POS, isi `WMS_URL` + `WMS_SYNC_KEY`.
5. Terakhir baru pakai approval stok. (`POS_SYNC_ENABLED` tidak dipakai lagi sejak 2026-12-18, boleh dihapus dari env.)

Syarat: database WMS dan POS harus berada di server MySQL yang sama (dipakai untuk transaksi atomik lintas database).

## Keterbatasan yang masih ada

- **Format resi Ninja asli belum diuji**: pembaca diuji dengan PDF label buatan (resi `NV…`). Perlu contoh PDF resi Ninja asli untuk memastikan.
- **OCR belum ada**: PDF hasil scan/gambar tercatat Upload Failed (minta file asli dari dashboard Ninja).
- **Buat Resi** butuh API resmi Ninja (akun + API key); tombolnya menjelaskan dependensi ini dan tidak membuat nomor fiktif.
- Status cetak = perintah cetak yang dijalankan user; browser tidak bisa memastikan kertas benar-benar tercetak.
