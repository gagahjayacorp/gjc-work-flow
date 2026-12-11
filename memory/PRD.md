# StokFlow — PRD

## Problem Statement
Tools monitoring pergerakan barang untuk usaha kecil: 1 gudang utama + 5 cabang. Barang masuk dari supplier hanya lewat gudang utama, lalu didistribusikan ke cabang via proses refill + serah terima. Stok awal cabang = stok akhir closing hari sebelumnya. Sold = stok awal + total refill hari ini − sisa stok closing. Lanjutan: pembukuan omzet & profit.

## Architecture
- Backend: FastAPI + MongoDB (motor). JWT httpOnly cookie auth (bcrypt).
- Frontend: React (CRA + craco), Tailwind, shadcn/ui, Phosphor icons, sonner. Light "Terang & bersih" theme.
- Roles (RBAC): owner, warehouse_admin (Admin Gudang), branch_staff (Staff Cabang).

## User Personas
- Owner: lihat semua cabang + gudang + laporan profit harian.
- Admin Gudang: kelola SKU, barang masuk, stok gudang, proses & kirim refill.
- Staff Cabang: ajukan refill, konfirmasi terima, input closing harian (hanya cabang sendiri).

## Core Requirements (static)
- Barang masuk supplier -> gudang utama.
- Refill handover: staff request -> admin ship (bisa adjust qty) -> staff konfirmasi terima (atau dispute -> admin adjust ulang) -> stok pindah HANYA saat konfirmasi. Multi refill/hari didukung.
- Closing harian: input sisa stok fisik; Sold, Omzet (sold*harga), Profit (omzet - diskon - operasional) dihitung otomatis.
- Produk: kategori + harga jual; tiap varian = SKU unik. List alfabet (collation case-insensitive).

## Implemented (2026-08-08)
- Auth 3 role + seed (owner, admin gudang, 5 staff cabang).
- Produk/SKU CRUD + kategori + harga + search/filter kategori.
- Barang masuk (inbound) -> nambah stok gudang.
- Stok gudang & stok cabang (RBAC).
- Refill full handover flow + riwayat proses + status badge.
- Closing harian (mobile-friendly, search + filter kategori, omzet/profit live) + riwayat.
- Dashboard Owner (stat + ringkasan per cabang + profit) & Admin Gudang & Staff.
- Laporan Profit harian per cabang (owner).
- Tested: backend 22/23 (1 minor sort, fixed via collation), frontend 100% flows.

## Implemented (2026-08-08 — update 2)
- Import SKU (Owner): upload Excel/CSV (Nama Produk, Harga Jual, Kategori) -> POST /api/products/import, upsert by name, auto-sync ke semua form.
- Closing detail: input Total Cash, Total QRIS, Potongan Diskon, Biaya Operasional (wajib).
- Audit Selisih = (Cash+QRIS+Diskon+Operasional) − Omzet. Tampil di dashboard Owner (stat + kolom per cabang) & Laporan Profit.
- Koreksi Owner: PUT /api/closings/{id} (owner-only) edit Sisa Stok Fisik -> recompute Terjual, Omzet, Profit, Selisih (edited_by tercatat).
- Tested iteration_3: 9 pytest baru pass; UI Koreksi dialog verified live-recompute. (Catatan: edit closing TIDAK menyesuaikan branch_stock — sesuai spec, hanya recompute metrik.)

## Implemented (2026-08-08 — update 3)
- Riwayat RBAC: branch_staff hanya lihat daftar tanggal closing terkirim (tanpa angka keuangan/profit; backend strip di GET /api/closings). warehouse_admin diblok dari /api/closings (403) & dashboard tanpa data keuangan/closing cabang (hanya stok + refill aktif). owner full.
- Diskon closing 3 kolom: Bundling 25k (paket×1000), Bundling 29k (paket×1000), Diskon Partai (nominal). Total diskon = jumlah ketiganya, jadi pengurang omzet (discount). Breakdown disimpan (bundling_25, bundling_29, diskon_partai).

## Implemented (2026-08-08 — update 4)
- Admin Gudang dashboard khusus: nav dibatasi (Dashboard, Refill/Serah Terima, Stok Gudang, Barang Masuk, Produk). Tanpa Stok Cabang/keuangan; /api/closings 403; dashboard cabang cuma stok + refill aktif. Akun demo: gudang@gagahjaya.com/gudang123.
- Privasi Cabang: 'Estimasi Profit' + Omzet/Selisih/kolom Omzet dihapus dari form & dashboard Staff. Staff hanya lihat qty terjual + form input.
- Import SKU kolom lengkap: SKU, NAMA PRODUK, SATUAN, HARGA BELI, HARGA JUAL, STOK MINIMUM (+Kategori opsional). Produk kini punya cost_price & min_stock.
- Gross Profit = (terjual×harga jual) − (terjual×harga beli), dihitung otomatis per item & total di closing.
- OPEX Owner: halaman Biaya Operasional (input gaji/biaya + keterangan + tanggal), /api/opex CRUD.
- Net Profit Harian/Mingguan/Bulanan = Gross − Diskon − Operasional(closing) − OPEX. Ditampilkan di dashboard Owner (/api/reports/profit-summary).
- Grafik tren 14 hari (Omzet, Profit, Selisih) per cabang (recharts) + selector cabang (/api/reports/trend).
- Low stock pakai min_stock per produk. Semua terverifikasi via curl (gross 18000, net turun setelah OPEX, import 6 kolom, admin 403).
- Catatan interpretasi: Admin Gudang tetap punya akses Stok Gudang & Produk karena diperlukan untuk kelola barang masuk & pengiriman (bukan data keuangan).

## Implemented (2026-08-08 — update 5)
- Import SKU dipindah dari dashboard Owner ke halaman Produk / SKU (owner + admin gudang).
- Multi-select SKU (checkbox + select-all) + bulk delete via POST /api/products/bulk-delete (hapus produk + stok terkait). Staff diblok 403.
- Form Closing cabang kembali menampilkan Omzet: kolom Omzet per SKU + "Omzet Hari Berjalan" di ringkasan. Profit & Selisih tetap disembunyikan dari staff.

## Implemented (2026-08-08 — update 6)
- Manajemen User (Owner only, /users): CRUD Admin Gudang & Staff Cabang, set/ubah password, penugasan Staff ke cabang. Akun Owner terkunci (tak bisa diedit/hapus). Validasi: staff wajib cabang, email unik, password ≥4.
- Manajemen Cabang (Owner only, /branches): tambah/ubah/hapus cabang. Hapus diblok jika masih ada user tertugas.
- Laporan Profit: section "Barang Minus" — daftar cabang, tanggal, barang, stok awal, refill, sisa fisik, dan jumlah minus (sold<0) bila sisa fisik melebihi ketersediaan. Section otomatis tersembunyi bila tak ada data minus.
- RBAC: menu & route /users /branches hanya untuk Owner (admin gudang & staff diblok). Terverifikasi testing agent (iteration_4, 100% fitur baru lulus).

## Implemented (2026-08-08 — update 7: Modul Keuangan Owner)
- **Reset All Data** (Owner, /finance): hapus closing, refill, barang masuk, OPEX, stok gudang & cabang, pembelian, arus kas; produk/user/cabang tetap. Konfirmasi ketik "RESET".
- **Saldo Usaha Utama** (/finance): dihitung dinamis = saldo awal + closing(Cash+QRIS) + uang masuk manual − OPEX − pembayaran supplier. Otomatis ikut berubah saat closing direvisi Owner. Set saldo awal (modal awal) + input uang masuk manual (Transfer/Setoran Modal/Lainnya).
- **Ringkasan real-time**: uang masuk vs keluar harian & bulanan di dashboard keuangan.
- **Pembelian Supplier** (/purchases): form Bayar Lunas / Bayar DP; pembayaran langsung memotong saldo. DP mencatat Sisa Pembayaran + tombol "Bayar Sisa" (pelunasan bertahap). Kartu total belanja/dibayar/sisa hutang.
- **Laporan Keuangan** (/finance-report): rekap uang masuk vs keluar per bulan + rincian kategori + buku kas lengkap termasuk detail pembayaran supplier.
- Semua modul keuangan dibatasi Owner (branch_staff & warehouse_admin diblok di sidebar + route + API require_owner). Backend curl-verified; frontend testing agent 100% (iteration_5, setelah fix bug compile cform).

## Implemented (2026-08-09 — update 8: Restok Pagi + Filter Harga)
- **Hapus Kategori** dari Produk/SKU; ganti filter kategori dengan **Filter by Harga Jual** (input min–max) di Produk, Ajukan Refill, & Closing.
- **Sortir semua form** (Produk, Refill, Closing, Restok) by Harga Jual (kecil→besar) lalu alfabetik nama.
- **Modul Restok Pagi** (Owner & Admin Gudang): pilih cabang → 3 kolom (semua SKU aktif | Sisa Stok Semalam read-only dari closing terakhir cabang | Qty Kirim). Alur = kirim → Staff Cabang konfirmasi terima → stok cabang bertambah (tanpa request). Staff Cabang punya menu Restok hanya untuk konfirmasi (tanpa tombol buat).
- **Toggle qty>0** ("Hanya yang diisi" saat kirim; "Tampilkan hanya barang yang dikirim" saat serah terima) untuk hindari scroll 130+ SKU.
- `restocks` ikut dihapus saat Reset All Data. Backend curl-verified; frontend testing agent 100% (iteration_6).

## Implemented (2026-08-09 — update 9: Mobile-friendly + Tema Logo)
- **Tema warna** diganti ke **crimson merah** sesuai logo GJC (CSS var --primary 352 72% 45%); semua tombol/hover/sidebar aktif & kartu ikut berubah.
- **Fix overflow mobile**: tabel detail Refill & Restok (dulu `overflow-hidden`, kolom Qty Diterima kepotong) kini `overflow-x-auto` + min-width → bisa digeser. Tabel Closing: kolom "Omzet" nyasar dihapus (header=body), tetap scroll.
- **Dialog mobile fit**: DialogContent (Ajukan Refill & Restok Baru) pakai `grid-cols-[minmax(0,1fr)] w-[95vw]` + wrapper list `min-w-0 overflow-auto` → muat penuh di layar HP 390px, input harga & Qty terjangkau. Diverifikasi testing agent 100% (iteration_9).
- Padding kontainer utama tetap 16px di HP (teks tidak mepet).

## Implemented (2026-08-09 — update 10: List Produk Fit 1 Layar HP)
- Semua daftar input produk diubah dari tabel lebar → **baris fleksibel**: nama produk fleksibel (boleh wrap) + info kecil (harga/Sistem/Terjual/Sisa Semalam/Diminta-Dikirim-Diterima) sebagai subjudul + input qty menempel di kanan.
- Berlaku di: Closing, Ajukan Refill, Restok Pagi, Refill Detail (history/serah terima), Restok Detail. **Tidak ada lagi scroll kiri-kanan** di HP (scrollWidth == clientWidth 390). Diverifikasi testing agent 100% (iteration_10); RefillDetail/RestokDetail dikonfirmasi via code-review (DB preview kosong).

## Implemented (2026-08-10 — update 11: Audit, Penjualan Langsung, Filter Harga Dropdown)
- **Urutan alfabetik** dipaksa di semua form + halaman review (Refill/Restok detail, Audit) — tidak lagi ikut urutan pengisian.
- **Laporan Audit Closing** (/audit, Owner): ringkasan qty/selisih per cabang, daftar barang terjual (alfabetik, expandable), dan dialog **Koreksi** stok/omzet (PUT /closings) dengan preview hitung ulang.
- **Penjualan Langsung Gudang** (/direct-sales, Owner + Admin Gudang): catat penjualan dari gudang pusat → stok gudang otomatis berkurang & uang masuk ke Saldo Usaha Utama (kategori "Penjualan Langsung" di ledger). Owner bisa hapus (mengembalikan stok). Backend curl-verified (−qty stok, +total saldo, delete revert).
- **Filter harga = dropdown** (nilai unik Harga Jual SKU aktif) menggantikan input Min–Max di Products, Closing, Refill, Restok, Penjualan Langsung. Pilih 1 harga → hanya produk harga itu.
- Diverifikasi testing agent 100% (iteration_11). Catatan: stok gudang agregat negatif (−38) = isu data lama (bukan dari batch ini) — bisa diaudit terpisah bila perlu.

## Implemented (2026-08-10 — update 12: Opname, Koreksi Refill/Restok, Diskon Penjualan Langsung)
- **Penyesuaian Stok Gudang** (/opname, Owner + Admin Gudang): stock opname setel-ulang qty stok gudang per SKU (memperbaiki stok minus). Search + filter harga dropdown.
- **Koreksi Refill/Restok selesai** (Owner/Admin Gudang di halaman detail): ubah qty diterima pada transaksi berstatus Selesai → selisih otomatis dikembalikan ke stok gudang & disesuaikan di cabang (mis. 5→3 = +2 ke gudang). Endpoint PUT /refills|/restocks/{id}/correct.
- **Penjualan Langsung**: tambah kolom **Diskon** (total = subtotal − diskon); menu kini **Owner-only** (dihapus dari Admin Gudang; API require_owner).
- Diverifikasi testing agent 100% (iteration_12); backend curl-verified (opname set/restore, koreksi delta +1, diskon 20k−3k=17k, admin-gudang direct-sales 403). Testing agent memperbaiki 1 duplicate import ClipboardText di Layout.js.

## Implemented (2026-08-10 — update 13: Format uang & logika diskon closing)
- Semua tampilan uang (`rp` helper) kini **tanpa desimal** (dibulatkan).
- **Barang Masuk (Inbound)** dikonfirmasi menambah stok gudang otomatis (curl + testing agent verified; user sebelumnya bingung karena baseline stok negatif dari over-receiving lama — bisa dirapikan via Penyesuaian Stok).
- **Diskon Closing** diperbarui: **Bundling 15k** (dulu 25k) = Rp1.000/paket; **Bundling 28k** (dulu 29k) = Rp2.000/paket; Total Diskon = (qty 15k×1000) + (qty 28k×2000) + Diskon Partai. Frontend & backend selaras; diverifikasi testing agent 100% (iteration_13). Catatan: key API internal tetap bundling_25 (=15k) & bundling_29 (=28k).

## Implemented (2026-06 — update 14: Slop Barang Masuk, Koreksi Inbound, Log Opname, Breakdown Diskon)
- **Barang Masuk per slop**: input qty di form Inbound kini dalam satuan **slop** (1 slop = 10 bks, konstanta SLOP_PER). Boleh pecahan (step 0.5), mis. 1,5 slop → +15 bks. Backend simpan `qty` (slop) + `pcs` (bks), stok gudang bertambah sebesar pcs. Kartu riwayat menampilkan "X slop = +Y bks".
- **Koreksi Barang Masuk**: tombol "Koreksi" per kartu inbound → PUT /api/inbounds/{id}/correct. Ubah qty (slop), selisih pcs otomatis disesuaikan ke stok gudang (delta saja); set 0 = hapus barang & kembalikan stok. Badge "dikoreksi" muncul.
- **Log Riwayat Penyesuaian Stok**: POST /api/warehouse/opname kini mencatat ke koleksi `opname_logs` (items old→new+delta, by, role, at). GET /api/warehouse/opname/logs. Section "Riwayat Penyesuaian Stok" di halaman /opname.
- **Breakdown Diskon** di Laporan Keuangan Owner (/finance-report): /api/finance/ledger mengembalikan `discount_breakdown` (Bundling 15k=qty×1000, Bundling 28k=qty×2000, Partai, Total) per bulan terpilih. Kartu "Rincian Diskon Closing Cabang" (tanpa desimal).
- `opname_logs` ikut dihapus saat Reset All Data. Diverifikasi testing agent 100% backend+frontend (iteration_14).

## Implemented (2026-06 — update 15: Buku Kas detail, Price List, Stok Gudang di Refill, Opname 2-kolom)
- **Buku Kas lebih detail**: /api/finance/ledger tiap entri closing punya `detail` (cash, qris, bundling_15=qty×1000, bundling_28=qty×2000, partai). Tabel Buku Kas di Laporan Keuangan menampilkan kolom Cash, QRIS, Bundling 15k, Bundling 28k, Diskon Partai. Keterangan closing = nama cabang saja (tanpa "— Cash + QRIS"). Diskon Penjualan Langsung Gudang dihitung di kolom Diskon Partai.
- **Menu Daftar Harga (Price List)** (`/price-list`, semua role): daftar semua SKU + Harga Jual, quick search + filter harga (dropdown), read-only.
- **Stok gudang di form Ajukan Refill**: endpoint baru GET /api/warehouse/availability (semua role) → {product_id: qty}. Form refill menampilkan "Stok gudang: N" (hijau bila >0, merah bila ≤0) di bawah nama & sebelah harga, agar staff tahu ketersediaan.
- **Penyesuaian Stok Gudang 2 kolom input**: Qty Slop + Qty Bks, total = (Qty Slop × 10) + Qty Bks; kolom Total live-preview, nilai total disimpan sebagai stok.

## Implemented (2026-06 — update 16: Audit rumus stok + kolom Restok di laporan)
- **Audit logika stok (gudang & cabang) — hasil: rumus inti sudah benar.** Barang masuk supplier slop×10=bks; penjualan langsung/refill/restok/koreksi memotong stok gudang dalam bks; `Terjual cabang = stok tersedia − sisa fisik` (stok tersedia = sisa closing kemarin + restok + total refill).
- **Fix rincian laporan**: Restok Pagi dulu diam-diam tergabung ke kolom "Stok Awal". Kini closing menyimpan `restocked` terpisah; opening = sisa closing kemarin murni. Laporan Profit & tabel Barang Minus menampilkan kolom terpisah dengan urutan: **Stok Awal → Restok → Total Refill → Sisa Fisik → Terjual**. Rumus koreksi closing (edit Owner) ikut menghitung restok.
- **Terverifikasi 1 siklus penuh (curl e2e, produk+cabang+staff uji, lalu dibersihkan)**: inbound 10 slop→100 bks; opening 20 + restok 30 + refill (10+15=25) − sisa 5 = **terjual 70**, omzet Rp1.050.000. Stok gudang terpotong tepat (100−30−10−15=45). Semua PASS ✅.

## Implemented (2026-06 — update 17: Filter tanggal/cabang Refill+Restok, Form PO Supplier)
- **Filter Refill & Restok**: filter Pilih Tanggal (semua role) + filter Pilih Cabang (Owner & Admin Gudang saja), client-side by `created_at`/`branch_id`. Tombol Reset + empty-state.
- **Form PO ke Supplier** (`/supplier-po`, Owner & Admin Gudang): Tanggal PO, Supplier, semua SKU + sisa stok gudang, kolom QTY PO (satuan slop, boleh pecahan), subtotal = QTY×harga beli/bks×10, estimasi Total PO di bawah. **Tidak disimpan ke sistem** — Export Excel (CSV) & Cetak PDF (window.print), cetakan hanya menampilkan No, Nama Produk, QTY PO (tanpa detail keuangan). Kalkulasi terverifikasi (1,5 slop×Rp10.000×10 = Rp150.000).

## Implemented (2026-06 — update 18: Validasi closing 1×/hari per akun)
- **Batasan closing**: satu akun staff hanya bisa closing **1× per hari** (di-scope per akun via `created_by_id`, fallback `created_by`). Akun staff lain di cabang yang sama tetap bisa closing 1× di tanggal yang sama.
- Backend: POST /closings menolak duplikat (HTTP 400 "Anda sudah melakukan closing untuk hari ini") + menyimpan `created_by_id`. Endpoint baru GET /closings/my-status → `{done, date}`.
- Frontend Closing: tombol jadi "Kirim Closing"; saat sudah closing hari ini tombol **disable** ("Sudah Closing Hari Ini") + pesan "Anda sudah melakukan closing untuk hari ini".
- **Terverifikasi e2e (curl, akun+cabang uji, lalu dibersihkan)**: A closing#1=200, A closing#2=400, B (akun beda, cabang sama)=200. PASS ✅.

## Implemented (2026-06 — update 19: Auto-Save Draft + Bersihkan Form di Closing)
- **Auto-Save Draft**: semua input form closing (sisa stok, cash, qris, bundling, partai, opex) otomatis tersimpan ke `localStorage` (key per akun: `closing_draft_{user_id}`) — tidak hilang saat refresh/pindah app. Draft dimuat kembali saat buka form.
- **Tombol "Bersihkan Form"**: ditempatkan di bawah, jauh dari tombol Kirim, dengan konfirmasi AlertDialog ("Apakah Anda yakin ingin menghapus semua data yang sudah diisi?") — data hanya terhapus jika klik "Ya, Hapus".
- **Draft bersih otomatis**: dihapus dari localStorage setelah closing berhasil di-submit (juga saat form kosong). Frontend-only, compile bersih.

## Implemented (2026-06 — update 20: Laporan Nett Profit per cabang)
- **Laporan Nett Profit** (`/net-profit`, Owner): profit **terpisah per cabang** dengan rumus `Nett Profit = (Cash + QRIS) − HPP Barang Terjual − Diskon − Operasional` (pakai uang masuk aktual, bukan omzet estimasi).
- Filter: preset **Hari Ini / Minggu Ini / Bulan Ini** + rentang tanggal custom (start–end), dan filter **per cabang** (Semua / spesifik). Backend `GET /reports/net-profit?start&end&branch_id`.
- Tabel per cabang (Cash, QRIS, Uang Masuk, HPP, Diskon, Operasional, Nett Profit) + baris TOTAL + kartu total periode.
- **Terverifikasi e2e (2 cabang uji, lalu dibersihkan)**: A (180rb−120rb hpp−5rb disc−10rb ops)=Rp45.000 ✓; B (100rb−120rb hpp)=−Rp20.000 ✓; filter per cabang=1 row ✓. PASS ALL.

## Implemented (2026-06 — update 21: Fix redirect ke app.emergent.sh di HP)
- **Root cause**: Service Worker/PWA lama yang ter-cache di HP me-redirect ke domain platform (incognito normal karena tanpa SW/cache).
- **Fix (terverifikasi testing agent iter_15, 100%)**:
  1. Script pembersih di `index.html` (paling atas <head>): unregister semua Service Worker + hapus semua Cache API pada setiap load — perangkat yang terdampak otomatis pulih setelah 1× buka.
  2. `manifest.json` v=4: `start_url` & `scope` dikunci ke `https://stock-tracker-2200.emergent.host/`, display standalone, name "GJC Work Flow".
  3. Cookie sesi backend `samesite="lax"` + `secure=True` (set & delete) — auth tetap jalan (login persist, /me=200). Catatan: edge proxy preview menulis ulang jadi `None; Partitioned` (normal untuk preview).
- Script platform `emergent-main.js` TIDAK dihapus (berjalan juga di incognito → bukan penyebab redirect). Untuk hal platform, support arahkan email ke support@emergent.sh.

## Implemented (2026-06 — update 22: Audit stok + fix sinkronisasi revisi closing)
- **BUG FIX (kritis)**: `edit_closing` (Owner "Koreksi Data", PUT /closings/{id}) sebelumnya TIDAK menyinkronkan stok cabang — stok tetap di angka closing pertama. Sekarang memanggil `set_branch_stock` per item → stok cabang mengikuti angka revisi terbaru.
- **Audit hasil**: formula `Terjual = Stok Awal + Refill + Restok − Sisa Fisik` & `Stok Akhir(cabang)=Sisa Fisik` konsisten di semua sektor; Net Profit (per-closing & laporan) otomatis dihitung ulang pasca revisi (omzet/diskon/operasional); semua transaksi pakai `uuid4` (closing/refill/restock/direct_sale/inbound); refill double-submit sudah dijaga.
- **Terverifikasi (curl e2e, data uji dibersihkan)**: closing sisa10→stok cabang 10; revisi Owner sisa4→stok cabang **4** (sinkron), sold 20→26, omzet 260rb, net per-closing 96rb, laporan net profit cash-based 36rb. PASS ALL.

## Implemented (2026-06 — update 23: Fix duplikasi closing di laporan)
- **BUG FIX (kritis)**: data closing per (cabang, tanggal, akun) yang punya >1 record di DB terbaca dobel di laporan → total omzet/cash/QRIS/profit berlipat. Ditambahkan helper `dedup_closings` (server.py L411-419): grup per (branch_id, date, created_by_id||created_by), ambil record TERBARU (edited_at||created_at terbesar).
- Dipakai di 8 jalur baca: GET /closings, /reports/net-profit, /reports/profit-summary, /reports/trend, dashboard staff & owner, /finance/ledger, saldo usaha utama.
- **Terverifikasi testing_agent iterasi 18 (100%, 7 tes)**: 2 record sintetis (cash 100k lama vs 200k baru, date 2099-12-31) → laporan hanya pakai 200k (bukan 300k/dobel); skenario normal tidak ada data hilang. Data uji dibersihkan.

## Implemented (2026-06 — update 24: Restok 2 tahap eksplisit + guard konflik closing)
- **Tahap 1 "Disiapkan"** (status `prepared`): Admin Gudang/Owner menyiapkan restok → stok gudang & cabang TIDAK berubah (create_restock tidak menyentuh stok). Badge baru "Disiapkan" (indigo), toleran record lama `shipped`.
- **Tahap 2 Konfirmasi terima** (Staff Cabang): baru stok gudang berkurang (shipped) & stok cabang bertambah (received_qty), `completed_date` = tanggal konfirmasi (efektif ikut waktu serah terima). Restok jadi bagian stok awal hari serah terima.
- **Guard konflik closing**: konfirmasi restok DIBLOKIR (HTTP 400) bila cabang sudah membuat closing pada tanggal efektif tsb — pesan "sudah membuat closing untuk hari ini, konfirmasi besok pagi". Melindungi data closing yang sudah tersimpan.
- Alur dispute→reship tetap; regresi closing OK (restocked terpisah, tidak double-count). Terverifikasi testing_agent iterasi 19 (5/5). ⚠️ Perlu Republish/Deploy agar aktif di live.

## Implemented (2026-06 — update 25: Stok Gudang & Cabang tampilkan semua SKU aktif)
- **Fix `stock_with_products`**: dulu hanya iterasi record stok yang ada (SKU tanpa record tidak muncul). Kini iterasi **semua produk aktif** (qty diambil dari record, default 0 bila belum ada). Dipakai bersama GET /warehouse/stock & GET /branch-stock/{id} → konsisten.
- Terverifikasi curl: 38 SKU aktif = 38 baris di Stok Gudang & Stok Cabang, urut alfabet, qty 0 saat belum ada data. ⚠️ Perlu Republish/Deploy agar aktif di live.

## Implemented (2026-06 — update 26: Closing berbasis snapshot + window timestamp)
- **Stok Awal = snapshot closing terakhir** (item.closing dari closing terbaru cabang, urut created_at desc; 0 bila belum ada). TIDAK dihitung ulang dari stok live → tidak bergeser oleh transaksi apapun setelah closing disubmit (drift-free).
- **Window per closing**: refill & restok dihitung hanya bila `completed_at` jatuh di (created_at closing sebelumnya, created_at closing sekarang]. Stok Berjalan = Stok Awal + Refill(window) + Restok(window); Terjual = Berjalan − Sisa Fisik.
- Helper `closing_basis()` dipakai `create_closing` & endpoint baru `GET /closings/running` (form closing kini tarik "Stok Berjalan" dari sini, bukan stok live). `edit_closing` tetap pakai snapshot opening/refill/restok tersimpan. Reports & dashboard baca angka tersimpan → konsisten.
- Terverifikasi testing_agent iterasi 20 (6/6): opening tidak drift walau closing lama dikoreksi atau ada restok baru; window tidak dobel-hitung. ⚠️ Perlu Republish/Deploy agar aktif di live.

## Implemented (2026-06 — update 27: Restok di Audit + relabel terminologi profit)
- **AuditReport**: monitoring "Barang Terjual" kini `Awal · Restok · Refill · Sisa`; dialog Koreksi Stok/Omzet header `Awal · Restok · Refill` + formula preview Terjual = Awal+Restok+Refill−Sisa (konsisten dgn ProfitReport & backend edit_closing). Label Bundling 15k→25k di form closing & Buku Kas (key internal `bundling_15` tetap, nominal 1000/2000).
- **Form closing** per produk: `Awal · Restok · Refill · Terjual` (dari /closings/running).
- **Relabel terminologi profit** (display-only, konsisten di closing/audit/profit/dashboard):
  - Margin = Omzet − HPP (dulu "Gross Profit"; field total_gross_profit/d.gross_today/s.gross_profit).
  - Gross Profit = Margin − Diskon − Operasional Harian (dulu "Profit"; field closing.profit/d.profit_today).
  - Net Profit = Gross Profit − OPEX (tetap "Net Profit"; di luar scope rename).

## Implemented (2026-06 — update 28: Biaya Operasional multi-baris + breakdown Audit)
- **Form closing** Biaya Operasional kini multi-baris dinamis (komponen `OperationalRows`): tiap baris {Nominal, Keterangan}, min 1 baris, tombol "Tambah Operasional" tanpa batas, "Total Operasional" dijumlahkan otomatis dan dipakai untuk Selisih & kalkulasi (bukan per baris).
- Backend: `OpItem` + `operational_items` di ClosingBody/EditBody; `operational_cost` = sum(operational_items). Backward-compat: `operational_cost` tunggal dibungkus jadi 1 baris. Dialog Koreksi (Audit & Profit) juga multi-baris → rincian tidak hilang saat Owner koreksi.
- **Laporan Audit** menampilkan breakdown per cabang (di bawah Terjual/Omzet, di atas Selisih): Bundling 25k (paket=nominal), Bundling 28k (paket=nominal), Diskon Partai, Total Operasional + rincian per baris bila >1.
- Terverifikasi testing_agent iterasi 21 (backend 4/4, frontend 100%). ⚠️ Perlu Republish/Deploy agar aktif di live.

## Implemented (2026-06 — update 29: Fix logika stok/closing/konkurensi)
- **#1**: Hapus batasan "sudah closing hari ini" di receive restok — restok/refill bisa diterima kapan saja (window closing-ke-closing, bukan per hari).
- **#2**: Receive restok & refill kini ATOMIK — status di-claim via `update_one({id,status in prepared/shipped})`; stok hanya ditambah bila claim berhasil (cegah double-receive/race). Item sudah diproses → HTTP 409.
- **#3**: Edit closing kirim `bundling_25`/`bundling_29`/`diskon_partai` terpisah; total diskon dihitung ulang (b25*1000 + b29*2000 + partai) & semua field disimpan. Dialog koreksi (Audit & Profit) kini 3 field diskon terpisah.
- **#4**: Form "Perlu Adjust" admin gudang menampilkan qty yang diubah staff (received_qty), bukan shipped_qty awal.
- **#5 (utama)**: Edit closing hanya mengubah stok live cabang bila closing yang diedit adalah closing TERAKHIR cabang (`is_latest`). Bila bukan terakhir, catatan tetap ter-update tapi stok live TIDAK disentuh.
- Terverifikasi testing_agent iterasi 22 (backend 6/6, frontend #4 OK, data uji dibersihkan). ⚠️ Perlu Republish/Deploy agar aktif di live.

## Implemented (2026-06 — update 30: Set Stok Awal + Export Stok Excel)
- **Set Stok Awal** (Owner, /set-initial-stock): isi stok live absolut untuk Gudang Pusat / tiap Cabang tanpa membuat dokumen restok/closing. Dua mode: Manual per SKU (semua SKU aktif + input qty, simpan sekaligus) & Import Excel (.xlsx/.csv 2 kolom nama+qty; cocokkan nama; tampilkan daftar tidak cocok sebelum simpan). Endpoint `POST /api/stock/set-initial` (require_owner, qty di-clamp ≥0).
- **Export Stok Excel**: tombol di Stok Gudang & Stok Cabang (per cabang) → unduh .xlsx (kolom Nama SKU, Qty) semua SKU aktif. Client-side via SheetJS (`xlsx`), util `src/lib/excel.js`.
- Terverifikasi testing_agent iterasi 23 (backend 7/7, frontend 100%). Menu hanya untuk Owner; non-owner 403. ⚠️ Perlu Republish/Deploy agar aktif di live.

## Implemented (2026-06 — update 31: Separator ribuan + fix #4 intermiten)
- **Separator ribuan** di form closing: Total Cash, Total QRIS, Diskon Partai, & Nominal Biaya Operasional pakai komponen `MoneyInput` (tampil "100.000", simpan digit murni). Mencegah salah input (100.000 vs 1.000.000).
- **Fix #4 (intermiten)**: Form "Perlu Adjust" (restok disputed) admin gudang kini DETERMINISTIK menampilkan received_qty (qty staff), bukan shipped_qty. RestokDetail seed `vals` via `useEffect([r])` status-aware (disputed/completed→received, prepared→shipped) + onChange functional setter. Terverifikasi testing_agent iterasi 24 (4x reload konsisten).
- ⚠️ Perlu Republish/Deploy agar aktif di live.

## Implemented (2026-06 — update 32: Fallback stok awal ke branch_stock setelah reset)
- **closing_basis()** & **restock_prefill()**: bila belum ada closing sebelumnya (mis. setelah reset / Set Stok Awal), Stok Awal / qty terakhir kini diambil dari `branch_stock.qty` (bukan default 0). Form closing (opening/running) & form restok (sisa semalam) langsung membaca stok yang sudah diset.
- Terverifikasi curl: set-initial branch-5 (tanpa closing) → prefill membaca 77 & 33 dari branch_stock. ⚠️ Perlu Republish/Deploy agar aktif di live.

## Implemented (2026-06 — update 33: Set Stok Awal pakai closing sintetis)
- Dibatalkan fallback update-32 (opening dari branch_stock). `closing_basis()` & `restock_prefill()` kembali ke logika asli: selalu baca dari closing terakhir.
- **Set Stok Awal (target Cabang)** kini menyimpan 1 **closing sintetis** ke koleksi `closings`: items[].closing = qty input, created_at = waktu set, flag `synthetic: True`. Jadi titik referensi `closing_basis`/`restock_prefill` (opening & prefill terbaca dari nilai Set Stok Awal; window restok/refill dihitung dari waktu set ke depan). `branch_stock.qty` tetap diupdate.
- Closing sintetis DIKECUALIKAN dari semua laporan operasional via filter di `dedup_closings` (audit/profit/net-profit/trend/dashboard/finance). Target Gudang tetap set warehouse_stock saja (tanpa closing).
- Terverifikasi curl (branch-5): prefill baca 77/33 dari sintetis; profit-summary tak terpengaruh; residu uji dibersihkan. ⚠️ Perlu Republish/Deploy agar aktif di live.

## Implemented (2026-06 — update 34: Perbaikan UI (dialog, mobile, separator, export closing))
- **#1** Dialog Koreksi Closing (Audit & Profit) kini scrollable (max-h-92vh overflow-y-auto) → tombol Simpan selalu terlihat & bisa diklik.
- **#2** Nama produk di tabel mobile (PO Supplier, Penyesuaian Stok Gudang) pakai `break-normal` → tidak lagi terpotong per huruf.
- **#3** Separator ribuan otomatis (komponen `MoneyInput`, tampil 2.693.000, simpan angka murni) di semua field nominal: koreksi Audit/Profit (Cash/QRIS/Diskon Partai), Products (Harga Beli/Jual), Purchases (Total/DP/Bayar), Finance (Nominal/Saldo), OPEX, Operasional closing.
- **#4** Tombol Export per baris cabang di Laporan Audit → unduh Excel detail closing (semua SKU aktif: Nama/Stok Awal/Restok/Refill/Sisa Fisik/Terjual/Harga Jual/Omzet + ringkasan Terjual/Omzet/Cash/QRIS/rincian Diskon & Operasional/Selisih). Helper `exportClosingDetailXlsx`.
- Terverifikasi testing_agent iterasi 25 (frontend 100%). ⚠️ Perlu Republish/Deploy agar aktif di live.

## Implemented (2026-06 — update 35: Mobile opname card + Laporan Profit summary + hapus Nett Profit)
- **#1** Penyesuaian Stok Gudang (StockOpname.js): layout mobile diubah jadi kartu per produk (nama di atas, lalu Sistem/Qty Slop/Qty Bks/Total tersusun grid 4 kolom). Tabel horizontal tetap untuk desktop (header `hidden sm:flex`). Fix angka SISTEM menimpa nama produk.
- **#2** Laporan Profit (ProfitReport.js): di bawah tabel cabang ditambah section ringkasan 3 baris — Total Gross Profit semua cabang, Total OPEX Eksternal (dari koleksi opex sesuai tanggal filter aktif), Net Profit Bisnis (Gross − OPEX). Judul & menu di-rename "Laporan Profit".
- **#3** Menu & halaman "Laporan Nett Profit" dihapus total (sidebar Layout.js, route /net-profit di App.js, file NetProfitReport.js dihapus).
- Task gabung PO+Pembelian Supplier DIBATALKAN atas permintaan user.
- Terverifikasi via screenshot (mobile opname & profit summary). ⚠️ Perlu Republish/Deploy agar aktif di live.

## Implemented (2026-06 — update 36: Laporan Profit range tanggal + baris Penjualan Langsung Gudang + OPEX period allocation)
- **#1 Range tanggal**: Filter Laporan Profit diganti dari 1 tanggal → range (dari s/d). Semua data (closing cabang, penjualan langsung, OPEX) mengikuti range. Backend `/closings`, `/direct-sales`, `/opex` menerima param `start`&`end`.
- **#2 Baris Penjualan Langsung Gudang**: Ditambah di tabel cabang (badge GUDANG), kolom sama (Terjual/Omzet/Cash/QRIS/Diskon/Operasional/Gross Profit/Selisih/Status). Gross Profit = Omzet − HPP − Diskon (HPP dihitung frontend dari cost_price produk). Sudah masuk Total Gross Profit & Net Profit Bisnis.
- **#3 OPEX period allocation**: Model OPEX kini punya `start_date`+`end_date`. Alokasi proporsional per hari overlap dengan range Laporan Profit. Migrasi legacy OPEX otomatis di startup: start_date=tanggal input, end_date=akhir bulan. OpexPage form pakai Tanggal Mulai & Selesai, tabel tampilkan periode.
- TIDAK mengubah kalkulasi stok/omzet/gross profit/closing cabang (sesuai instruksi).
- Terverifikasi: curl (default end_of_month, range overlap, migrasi) + screenshot (range 07-01..07-05 → OPEX proporsional Rp1.000.000 = 3.1jt×5/31 + 1jt×5/10 ✓). Data uji dibersihkan. ⚠️ Perlu Republish/Deploy agar aktif di live.

## Implemented (2026-06 — update 37: OPEX field Tujuan + filter Cabang di Laporan Profit)
- **#1 Field Tujuan OPEX**: Form Biaya Operasional kini punya dropdown "Tujuan" (Head Office + per cabang), default Head Office. Disimpan sbg `target` (id/head_office) + `target_name`. Tabel OPEX tampilkan badge Tujuan. Migrasi legacy OPEX otomatis di startup: target=head_office/"Head Office" — diverifikasi terbaca benar.
- **#2 Filter Cabang di Laporan Profit**: Dropdown Semua Cabang + per cabang. Semua Cabang → tampilan & kalkulasi seperti sebelumnya (semua OPEX masuk Net Profit). Cabang tertentu → tabel hanya baris cabang itu (tanpa Penjualan Langsung Gudang), OPEX yang dipotong hanya yang ter-tag cabang tsb (Head Office tidak dipotong). Alokasi proporsional per hari overlap tetap. `/closings` di-scope via param branch_id.
- TIDAK mengubah kalkulasi stok/omzet/gross profit/selisih/closing cabang.
- Terverifikasi: curl (target field, migrasi default) + screenshot (Semua=OPEX 6,2jt; Cabang 1=OPEX 3,1jt, HO dikecualikan ✓). Data uji dibersihkan. ⚠️ Perlu Republish/Deploy agar aktif di live.

## Implemented (2026-06 — update 38: Tracking Saldo Cash & Rekening)
- Split balance jadi 2 akun: **Cash** & **Rekening** (bank). Owner aktifkan via Saldo page (set saldo awal Cash+Rekening). Tracking mulai dari aktivasi — TIDAK migrasi data historis.
- Metode pembayaran (Cash/Transfer) di: Penjualan Langsung Gudang (in), OPEX (out), Pembayaran Supplier (out, di form buat & bayar sisa). Cash→saldo Cash, Transfer→saldo Rekening.
- **Setor Tunai**: pindah dana Cash→Rekening (Cash −, Rekening +).
- Closing cabang otomatis: Cash→saldo Cash, QRIS→saldo Rekening (hanya closing yang dibuat setelah fitur aktif; edit closing lama tidak inject saldo).
- **Penyesuaian Saldo**: owner set nilai saldo yang benar → sistem catat selisih sbg move "Penyesuaian Saldo".
- Saldo page tampilkan: Total (Cash+Rekening), breakdown Cash | Rekening.
- Backend: koleksi `balance_moves` + settings key `balance`. Endpoint /api/finance/balances, /balances/init, /balances/adjust, /setor-tunai, /balance-moves. Helper `add_balance_move` gated pada aktivasi; delete transaksi → clear moves (idempotent per ref).
- TIDAK mengubah kalkulasi stok/omzet/gross profit/selisih/closing.
- Terverifikasi: testing_agent iteration_26 (backend 14/14 pass, frontend 100%, no bugs). Preview direset ke INACTIVE. ⚠️ Perlu Republish/Deploy; owner aktifkan saldo di production.

## Implemented (2026-06 — update 39: Gabung PO/Barang Masuk/Pembelian → "PO & Barang Masuk")
- Menu baru **PO & Barang Masuk** (section Stok & Produk, roles owner+warehouse_admin) menggantikan 3 menu lama (Barang Masuk, PO ke Supplier, Pembelian Supplier) yang dihapus dari sidebar & routes.
- Backend koleksi baru `purchase_orders` + lifecycle: create/edit (owner, saat open), receive (staff input qty datang → awaiting_confirm; parsial tetap open), confirm (owner: qty staff prefilled + harga/bks editable + tambah item baru → stok gudang +qty*10, product cost_price auto-update, fully→received), correct (koreksi absolut setelah received), pay (Cash/Transfer → balance move), close, delete (reverse stok).
- Staff Gudang: hanya lihat PO status open, TANPA harga/nilai/pembayaran (di-strip via `_strip_po_for_staff`). Export Excel PO (format sama seperti sebelumnya). Status: Open/Menunggu Konfirmasi/Diterima/Ditutup + badge bayar (Belum Bayar/DP/Lunas).
- Data historis lama tetap terbaca via panel "Riwayat (Arsip)" di halaman baru (fetch /inbounds & /finance/purchases read-only). Endpoint & halaman lama tidak dihapus dari backend.
- Fix: confirm dialog prefill qty=0 untuk item yang belum diterima staff (hindari inflasi stok tak sengaja).
- TIDAK mengubah kalkulasi stok/omzet/gross profit/selisih/closing.
- Terverifikasi: curl E2E backend (create→receive→confirm parsial→stok+cost→pay transfer→delete reverse, semua benar) + testing_agent iteration_27 (frontend 100%, kedua role, no bugs). Preview direset. ⚠️ Perlu Republish/Deploy.

## Implemented (2026-06 — update 40: Profil staff + notif ulang tahun + ubah password)
- **Profil staff** di Manajemen User: field Tanggal Lahir, Tanggal Join, No. HP, Email, Gaji, Catatan (opsional). Tersimpan di users collection; tabel menampilkan HP/Tgl Lahir/Gaji, dialog edit lengkap. Tidak mengubah sistem login/role/akses.
- **Notif ulang tahun (Owner only)** di Dashboard: banner H-1 ("Besok ulang tahun: X (label)") & hari H ("Hari ini ulang tahun: X (label)"). Endpoint /api/reports/birthdays cocokkan month-day dari birth_date.
- **Ubah Password mandiri** (semua role): tombol "Ubah Password" di sidebar footer → dialog (password lama + baru + konfirmasi). Endpoint POST /api/auth/change-password (verifikasi password lama via bcrypt). Owner tetap bisa set password staff langsung dari Manajemen User (field password di update_user, sudah ada).
- Auth: bcrypt (sesuai playbook), tidak mengubah login/JWT/cookie/seed.
- **Ucapan ulang tahun pribadi (update 41)**: pada hari H, user yang berulang tahun melihat banner ucapan di atas dashboard sendiri ("Halo X, Selamat Ulang Tahun! 🎂 ..."). Semua role, responsif. `public_user` & `/auth/me` kini menyertakan `birth_date`.

## Implemented (2026-06 — update 42: Mobile fixes + dashboard cards clickable)
- **Laporan Profit mobile**: tabel cabang jadi card per cabang (2 kolom: Terjual/Omzet/Cash/QRIS/Diskon/Operasional/Gross Profit/Selisih + Status), tabel tetap untuk desktop (`hidden sm:block`). Ringkasan Total GP/OPEX/Net Profit responsif (px & shrink-0).
- **Dashboard StatCard**: font angka responsif (`text-xl sm:text-2xl lg:text-3xl`) + `break-words leading-tight` agar nominal ratusan juta/miliaran tidak terpotong di mobile.
- **StatCard clickable**: prop `onClick`+`testid`; cursor-pointer + hover lift saat bisa diklik. Mapping: SKU→/products, Stok Gudang/Stok Menipis→/warehouse, Refill→/refills, Serah Terima→/purchase-orders, Terjual/Omzet/GP/Margin/Net→/profit, Selisih→/audit. Hanya diklik jika role punya akses (branch_staff: SKU & Terjual non-clickable, Stok Cabang→/branch-stock, Refill/Perlu Diterima→/refills). Desktop tak berubah selain hover.
- Terverifikasi screenshot mobile (390px) + klik Omzet→/profit.
- Terverifikasi curl: profil tersimpan, birthdays today, owner-set pw login OK, self change-password (wrong current ditolak, correct sukses, login pw baru OK) + screenshot UI. ⚠️ Perlu Republish/Deploy.

## Implemented (2026-06 — update 43: Revert tabel profit mobile + font responsif kartu uang)
- **Laporan Profit mobile**: dikembalikan ke tabel horizontal-scroll (bukan card 2 kolom). Wrapper `overflow-x-auto`, tabel `min-w-[720px]`, scroll mulus ke kanan. Desktop tak berubah.
- **Kartu ringkasan atas Laporan Profit** (Total Omzet/Selisih/Gross Profit) & **Saldo Usaha Utama arus kas** (Masuk/Keluar Hari Ini & Bulan Ini): font `text-xl sm:text-2xl` + `break-words leading-tight` → angka besar tidak terpotong di mobile; desktop tetap.
- Terverifikasi screenshot mobile (390px): tabel scroll (kolom kanan tampil), kartu uang utuh.

## Implemented (2026-06 — update 44: Logo baru GJC (transparan) + semua icon aplikasi)
- Logo baru dari user diproses: background gelap dihapus (rembg u2net) → cutout transparan tajam, hanya emblem + tulisan "GJC Work Flow". Disimpan `public/gjc-logo.png`.
- Semua icon PWA/aplikasi di-regenerate dari logo baru: favicon.ico (16-64), favicon-16/32.png, apple-touch-icon.png (180), icon-192.png, icon-512.png (padded square, transparan).
- Referensi kode di-bump cache-bust: `/gjc-logo.png?v=4` (Login.js, Layout.js), index.html icon links `?v=4`, manifest icons `?v=4`. Nama tetap "GJC Work Flow".
- Terverifikasi screenshot login (logo transparan tampil rapi). Update v6: pakai versi Gemini (kedua sayap utuh) di-cutout via rembg alpha-matting pada latar terang → edge tajam, logo utuh. Bump `?v=6`.
- Update v7: logo in-app diperbesar (sidebar h-14, login h-20); icon di-regenerate mengisi ~95% ruang.
- Update v8: PWA icon full-bleed (bg dark #16161a, logo ~90%, `purpose: any maskable`) → hilang border putih & logo besar; `background_color` manifest → #16161a untuk splash gelap dengan logo besar + nama "GJC Work Flow". Bump `?v=8`. Catatan: `gjc-logo.png` in-app tetap transparan.

## Backlog / Next
- P1: Sticky search bar di form Closing (cari cepat di antara 130+ SKU).
- P1: Export Laporan Profit Harian, OPEX & Laporan Keuangan ke PDF/Excel.
- P2: Breakdown 3 jenis diskon (Bundling 25k, Bundling 29k, Partai) di laporan Owner.
- P2: Grafik tren arus kas (masuk vs keluar) harian/bulanan di dashboard keuangan.
- P2: "Isi qty standar" sekali klik di form Restok Pagi (auto-fill target pajangan).
- P3: Virtualisasi list 130+ SKU (perf) & samakan branch-select Restok ke shadcn Select.
- P1: Import massal SKU via Excel/CSV (130+ produk).
- P2: Export laporan profit (PDF/Excel), grafik tren omzet.
- P2: Harga modal (HPP) untuk profit kotor akurat; multi-warehouse.

---

## CHANGELOG — 2026-06 (Audit & Perbaikan Menyeluruh Logika Saldo)
Semua transaksi uang kini menggerakkan Saldo Cash/Rekening secara konsisten saat dibuat/diedit/dihapus (delete = reversal via clear_balance_moves + re-add).
- Closing: hanya Total Cash → Cash, Total QRIS → Rekening (operasional & diskon TIDAK memotong saldo). Validasi anti-duplikat diperketat per (cabang+tanggal, non-synthetic). Endpoint `POST /api/admin/cleanup-duplicate-closings` (hapus duplikat, simpan terbaru).
- OPEX: `PUT /api/opex/{id}` (edit + reversal saldo). Delete sudah reversal.
- Penjualan Langsung: `PUT /api/direct-sales/{id}` (edit + reversal stok gudang & saldo).
- PO DP/Pelunasan: tiap payment punya `id` + `kind` (DP PO/Pelunasan PO), ref saldo `po-pay-{id}`. `PUT/DELETE /api/purchase-orders/{pid}/pay/{payId}`. Migrasi startup backfill id untuk payment lama (aman: hanya bila 0 legacy move atau jumlah move == jumlah payment).
- Setor Tunai: `GET/PUT/DELETE /api/finance/setor-tunai[/{ref}]` (atomic 2 akun).
- Uang Masuk/Keluar Manual: `GET/POST/PUT/DELETE /api/finance/manual-moves` (kategori "Uang Masuk/Keluar Manual"), menggerakkan Saldo Cash/Rekening.
- Card "Saldo Usaha Utama" DIHAPUS dari halaman Keuangan (Saldo & Arus Kas).
- Halaman baru "Mutasi Saldo" (`GET /api/finance/mutasi`): filter akun (cash/bank/all) + rentang tanggal, kolom Waktu/Akun/Jenis/Keterangan/Nominal/Saldo-Setelahnya, urut terbaru→terlama, running balance per akun dari saldo awal.
- Verifikasi: 32 assertion curl backend PASS; testing_agent frontend 8 flow 100% PASS (iteration_28.json).
- Frontend: FinancePage.js (rewrite), MutasiSaldo.js (baru), OpexPage.js, DirectSalePage.js, PurchaseOrders.js, Layout.js (menu Mutasi Saldo), App.js (route /mutasi).

## CHANGELOG — 2026-06 (Fix validasi duplikat closing + investigasi KFT)
- Validasi anti-duplikat closing dikembalikan ke per (cabang + tanggal + akun): dedup_closings, create_closing, my-status, dan cleanup-duplicate-closings semuanya pakai key (branch_id, date, created_by_id/created_by). Dua akun berbeda boleh closing di cabang+tanggal sama.
- Investigasi production (read-only via deployer): closing KFT yang hilang TIDAK recoverable — tidak ada duplikat (branch,date), tidak ada soft-delete/arsip/backup (hard delete). Harus input ulang manual. Referensi: closing KFT terakhir 2026-09-11 (Cash 1.688.000 / QRIS 269.000).
- REKOMENDASI belum dikerjakan (menunggu persetujuan user): ubah cleanup duplikat jadi soft-delete/arsip agar tidak hilang permanen.

## CHANGELOG — 2026-06 (Soft-delete arsip closing duplikat + deploy)
- Tombol "Bersihkan Closing Duplikat" kini SOFT-DELETE: duplikat dipindah ke koleksi `closings_archive` beserta balance_moves-nya (tidak dihapus permanen). Endpoint: POST /admin/cleanup-duplicate-closings (mengarsip), GET /admin/archived-closings, POST /admin/archived-closings/{id}/restore, DELETE /admin/archived-closings/{id}.
- Restore mengembalikan closing ke koleksi aktif + re-insert balance moves (saldo pulih). Teruji: 6 assertion curl PASS + UI dialog "Arsip Closing" di FinancePage.
- Deploy semua perubahan diinisiasi (async).

## CHANGELOG — 2026-06 (Perluas cakupan Reset All Data + deploy)
- POST /admin/reset-data kini juga menghapus koleksi `purchase_orders` dan `closings_archive` (sebelumnya terlewat). Reset penuh membersihkan semua transaksi + stok, menonaktifkan saldo, mempertahankan master (branches, products, users, settings).
- Reset harus dijalankan user via tombol "Reset All Data" (Zona Berbahaya) di production — main agent tidak bisa menulis ke production.
- Deploy diinisiasi (async).

## CHANGELOG — 2026-06 (5 perbaikan logika inventory)
- Fix1 RefillDetail.js: saat status "disputed", form admin gudang prefill qty dari received_qty (angka yang disesuaikan staff), bukan shipped_qty awal.
- Fix2 create_closing: barrier — tolak simpan closing bila cabang punya refill (pending/shipped/disputed) atau restok (prepared/shipped/disputed) yang belum completed/rejected. Pesan jelas via toast.
- Fix3 create_closing & edit_closing: item sold<0 diberi flag discrepancy=true + discrepancy_qty=|sold| (sold tetap disimpan). closing.discrepancy_items = jumlah item selisih. AuditReport tampilkan badge merah + label "Selisih" per item untuk Owner.
- Fix4 set_initial_stock: guard — jika ada refill/restok completed diterima setelah closing operasional (non-synthetic) terakhir, kembalikan 409 minta konfirmasi; SetInitialStock.js retry dengan confirm=true via window.confirm. Guard dijalankan sebelum menimpa stok.
- Fix5: perilaku window dipertahankan (opsi 5a) — synthetic set-stok-awal tetap jadi acuan opening & batas window. Diverifikasi konsisten.
- Verifikasi: skrip backend PASS + testing_agent iteration_29.json 100% (4 fix + regresi). Belum di-deploy.

## CHANGELOG — 2026-06 (Fix tampilan qty RefillDetail pasca Kirim Barang)
- RefillDetail.js: kolom read-only qty & label header kini mencerminkan shipped_qty saat status shipped (bukan reset ke requested_qty). Prioritas: received_qty (disputed/completed) → shipped_qty (shipped/disputed/completed) → requested_qty. Berlaku juga setelah Adjust & Kirim Ulang. RestokDetail sudah benar (tidak diubah). Diverifikasi via screenshot Owner (status shipped menampilkan Dikirim=2, bukan Diminta=5).

## CHANGELOG — 2026-06 (Splash screen kustom Gagah Jaya)
- Splash in-app di public/index.html: background merah #C8102E, konten tengah (Powered By putih kecil → logo Gagah Jaya → Tumbuh Bersama putih sedang), responsif via clamp(), auto-hilang setelah React mount (poll #root children, min 1.2s, fallback 8s).
- Logo Gagah Jaya diunduh ke public/gagah-jaya-logo.png; background putih/checkerboard yang ter-bake dihapus via flood-fill (scipy.ndimage) jadi transparan agar menyatu dengan merah. Cache ?v=2.
- manifest theme_color & background_color diselaraskan ke #C8102E; meta theme-color #C8102E.
- Catatan: perubahan public/index.html perlu restart frontend agar aktif.

## CHANGELOG — 2026-06 (Native splash = in-app splash)
- Android: icon-192/512/apple-touch-icon regen = logo Gagah Jaya (82%) di atas merah #C8102E, purpose "any maskable", manifest ?v=12. Splash Android (icon + background_color merah) kini menampilkan logo Gagah Jaya di latar merah.
- iOS: dibuat 8 apple-touch-startup-image di public/splash/ (merah + POWERED BY + logo + Tumbuh Bersama, Liberation Sans) untuk resolusi iPhone umum; link media-query ditambahkan di index.html (?v=1). Terverifikasi HTTP 200.
- Konsekuensi: ikon home-screen PWA jadi badge Gagah Jaya merah (agar splash Android cocok). Perubahan index.html/manifest butuh restart frontend (sudah) & deploy agar aktif di production.

## CHANGELOG — 2026-06 (Ganti logo & icon ke GJC Work Flow transparan)
- Sumber: PNG transparan (tanpa rembg) → gjc-logo.png (1322x1190). Digenerate: favicon.ico/16/32, icon-192/512, apple-touch-icon (scale ~0.98/1.0, max fill).
- Login (desktop kecil, mobile besar) & Layout sidebar pakai gjc-logo.png?v=8. index.html favicon ?v=13, manifest icons ?v=13 purpose "any".
- TIDAK diubah: in-app splash (index.html, gagah-jaya-logo.png) & native splash iOS (apple-splash-*.png) — tetap "Powered By / Gagah Jaya / Tumbuh Bersama". background_color splash tetap merah.
- Diverifikasi via screenshot login desktop+mobile & icon-512.

## CHANGELOG — 2026-06 (Rumus Omzet Real / Gross Profit berbasis CASH+QRIS)
- Rumus baru di seluruh app: **Omzet (ditampilkan)** = CASH + QRIS + Total Diskon + Operasional Harian (Omzet Real). **Gross Profit** = CASH + QRIS − HPP. **Net Profit** = Gross Profit − Diskon − Operasional − OPEX (direbase ke gross baru). **Selisih** = Omzet Real − Omzet System (Omzet System = terjual×harga jual, disimpan di field `total_omzet_system` sebagai pembanding).
- Backend `create_closing` & `edit_closing` (server.py): `total_omzet`=Omzet Real, `total_omzet_system`=Σ(sold×price), `total_gross_profit`=`profit`=cash+qris−hpp, `net_profit`=gross−disc−ops, `selisih`=real−system. HPP, input CASH/QRIS/Diskon/Operasional, dan logika stok/sold TIDAK diubah.
- Migrasi satu kali (settings key `omzet_real_v1`) menghitung ulang semua closings + closings_archive lama ke rumus baru. Synthetic (Set Stok Awal) dilewati. Terverifikasi numerik akurat pada data historis.
- Omzet per-item di Laporan Audit tetap = terjual×harga jual (informasi); hanya total yang pakai Omzet Real.
- Frontend: label "Margin" → "Gross Profit" di seluruh app; kartu "Margin Hari Ini" di Dashboard dihapus (redundan dgn Gross Profit); preview koreksi di ProfitReport.js & AuditReport.js disesuaikan (omzet=real, profit=cash+qris−hpp, selisih=real−system).
- Diverifikasi via curl (profit-summary, dashboard) + screenshot Laporan Profit & Dashboard. Perubahan ada di preview; perlu redeploy agar aktif di production.
- Tambahan: kolom **Omzet System** (`total_omzet_system`) & **Total HPP** (`total_hpp`) di tabel Laporan Profit (per cabang + total + baris Penjualan Langsung Gudang). Terverifikasi via screenshot.

## CHANGELOG — 2026-06 (Anti-double closing: partial unique index + tombol disable)
- Backend server.py: validasi duplikat closing diganti dari cek-lalu-simpan → **partial unique index** pada `closings` untuk `(branch_id, date, created_by_id)` dengan `partialFilterExpression={"synthetic": False}` (MongoDB tidak izinkan `$exists:false`, jadi closing operasional kini set `synthetic: False` eksplisit + backfill data lama). Insert dibungkus try/except `DuplicateKeyError` → HTTP 400 "Anda sudah melakukan closing untuk cabang ini pada tanggal tersebut". Index dibuat di seed() dengan try/except agar startup tidak crash bila ada duplikat lama. Closing synthetic (Set Stok Awal) tetap boleh ganda.
- Frontend Closing.js: state `submitting`; tombol "Kirim Closing" disabled + label "Menyimpan..." sejak klik pertama sampai respons server → cegah double submit.
- Terverifikasi: insert ganda operasional ditolak (DuplicateKeyError), synthetic ganda diizinkan, frontend compiled. Perlu redeploy agar aktif di production.

## CHANGELOG — 2026-06 (Dedupe closing produksi + baris TOTAL Laporan Profit)
- Backend seed() (jalan otomatis saat startup, termasuk production saat deploy): migrasi satu kali `closing_dedupe_v1` — untuk tiap (branch_id, date, created_by_id) non-synthetic dengan >1 dokumen, simpan `created_at` terkecil & hapus sisanya beserta `balance_moves` yang `ref`-nya mengarah ke closing yang dihapus. Ditempatkan SEBELUM pembuatan unique index agar index bisa terbentuk di production yang punya duplikat. Idempoten (guarded settings key).
- Frontend ProfitReport.js: baris `<tfoot>` TOTAL (`data-testid=profit-total-row`) menjumlahkan semua kolom numerik (Terjual, Omzet Real, Omzet System, HPP, Cash, QRIS, Diskon, Operasional, Gross Profit, Selisih).
- Terverifikasi preview: migrasi jalan (no-op, tak ada dup), index aktif, footer TOTAL akurat (Omzet 320rb, Omzet System 310rb, HPP 155rb, Gross Profit 135rb, Selisih 10rb). Dedupe produksi aktif saat redeploy.


## CHANGELOG — 2026-10-13 (Transfer Stok Cabang → Gudang)
- Koleksi baru `transfers` (status: pending | completed | rejected | cancelled, items: qty kirim, received_qty, diff, history).
- Endpoint: GET /api/transfers/available (staff), POST /api/transfers (staff, validasi qty ≤ tersedia = stok berjalan − transfer selesai − transfer pending), GET /api/transfers, PUT /api/transfers/{id}/confirm (owner/admin gudang, received_qty bisa diedit, selisih dicatat + has_discrepancy), /reject (wajib catatan), /cancel (staff, hanya pending).
- Stok berpindah HANYA saat konfirmasi: stok cabang −qty kirim, stok gudang +qty diterima. Klaim status atomik (anti double-confirm).
- Closing: diblokir bila ada transfer pending. Terjual = Awal + Refill + Restok − Transfer Keluar − Sisa; item menyimpan `transferred_out`; transfer bukan omzet. Window transfer berbasis `created_at` closing sebelumnya, jadi koreksi closing lama tidak membatalkan transfer. edit_closing & preview koreksi AuditReport ikut memakai rumus baru.
- Frontend: halaman /transfers (menu "Transfer ke Gudang", semua role), TransferRequestDialog, TransferDetailDialog; Closing.js menampilkan "Transfer -N".
- Testing agent iteration_30: backend 11/11 PASS, UI smoke owner PASS. Alur UI staff belum diuji lewat browser (tidak ada akun staff di preview).

## Backlog
- P1: Export laporan OPEX & Keuangan ke PDF/Excel
- P2: Sticky search form closing; Panel Riwayat Koreksi; warning Recharts mobile dashboard; refactor server.py



## CHANGELOG — 2026-11-11 (Perbaikan Data GJC KFT)
- closing_basis: closing sebelumnya = closing dengan created_at < end_ts (bisa dipakai untuk menghitung ulang closing lama).
- _apply_correction (restok): ditolak bila sudah ada closing non-sintetis dengan created_at >= completed_at restok. Pesan: koreksi lewat edit closing di Laporan Audit.
- POST /api/admin/closings/{cid}/recompute?apply= (Owner): baca ulang Restok (opsional Stok Awal) lalu timpa sold, omzet, HPP dan semua total. Cash/QRIS, Omzet Real dan mutasi saldo tetap. Disimpan di recompute_history.
- POST /api/admin/restocks/{id-prefix}/reconcile?apply= (Owner): delta = restok di closing (sebelum recompute) − restok hasil baca ulang, ditambahkan ke branch_stock. Produk yang sudah di-closing lagi setelah corrected_at dilewati. Klaim atomik, hanya bisa sekali.
- UI: panel "Perbaikan Data" di Laporan Audit (Lihat Dulu → Terapkan).
- iteration_31: backend 14/14, frontend PASS. Belum dijalankan di production.

## CHANGELOG — Penjualan Langsung: Metode Pembayaran & Piutang Tempo
- payment_method: cash | transfer | tempo. Cash → balance move Cash; Transfer → Rekening; Tempo → tanpa balance move, piutang (buyer_name wajib, due_date opsional, payments[], paid_amount, payment_status paid|unpaid).
- POST /api/direct-sales/{id}/payments (Owner): cicilan boleh, nominal ≤ sisa, tanggal ≥ tanggal penjualan, akun Cash/Transfer → balance move ref "{id}:pay" kategori "Pembayaran Piutang".
- Edit: Tempo yang sudah ada pembayaran tidak bisa diubah ke Langsung, dan total tidak boleh di bawah yang sudah dibayar. Hapus juga menghapus mutasi pembayaran.
- Saldo & Arus Kas: penjualan Tempo masuk per pembayaran. Laporan Profit tetap dihitung saat posting (accrual).
- UI: tombol metode 3 pilihan, badge Lunas/Belum Lunas, tombol Input Pembayaran (Owner), riwayat pembayaran, total piutang bulan ini.
- iteration_32: backend 12/12, frontend PASS.

## CHANGELOG — Analisa Produk
- GET /api/reports/products?start&end&branch_id (Owner): agregasi item closing non-sintetis (dedup) per produk: sold, omzet = sold × harga jual saat closing, hpp = sold × cost saat closing, gross_profit = omzet − hpp. Diurutkan dari unit terjual terbanyak.
- Halaman /product-analysis (menu Analisa Produk, Owner): filter tanggal + cabang, baris TOTAL, Export Excel (Analisa-Produk_{start}_sd_{end}[_Cabang].xlsx).

## CHANGELOG — Penjualan Langsung: Disc/pcs & perbaikan form
- Diskon level transaksi dihapus untuk penjualan baru (discount = 0). Item menyimpan price, disc, net_price, dan subtotal = (price − disc) × qty. subtotal = total = jumlah subtotal item. Disc harus angka valid, 0 ≤ disc ≤ harga.
- Edit penjualan memakai harga tersimpan per item, bukan harga katalog terbaru.
- Dialog form max-h 92vh dan bisa di-scroll. Daftar produk punya kolom Qty Jual, Disc/pcs dan Total.
- Detail History berbentuk tabel: Nama Item, Harga/pcs, Disc/pcs, Harga Jual/pcs, Qty, Total. Diskon transaksi data lama ditampilkan sebagai catatan.
- iteration_34: backend 19/19, frontend PASS.

## CHANGELOG — Closing wajib isi semua produk + fallback Stok Awal
- Closing.js: submit ditolak bila ada produk aktif yang kosong. Pesan menyebut jumlah item kosong dan input yang kosong diberi border merah. Form mengirim semua produk aktif.
- create_closing: 400 bila ada produk aktif yang tidak dikirim. set_branch_stock baru dijalankan setelah insert berhasil, jadi closing duplikat yang ditolak tidak lagi menimpa stok.
- closing_basis: Stok Awal = closing_qty closing sebelumnya. Produk yang tidak ada di closing sebelumnya = 0 (fallback branch_stock dihapus atas permintaan user).
- Review iteration_1 mencatat temuan lama lain (backlog): edit_closing reset stok live, koreksi tidak merambat ke closing berikutnya, logout tidak mencabut token, PO terbaca staff, seed reset password owner, refresh token tidak dipakai, ledger tanpa pembayaran PO, kolom Cash penjualan langsung di Laporan Profit.

## CHANGELOG — Celah produk tidak terisi (Closing & Set Stok Awal)
- Closing.js: submit yang diblokir karena item kosong mereset pencarian dan filter harga, lalu scroll + fokus ke item kosong pertama. Bila daftar produk gagal dimuat, atau ada produk aktif baru yang belum tampil (dicek ulang ke /products saat submit), muncul banner merah dengan tombol Refresh dan submit dinonaktifkan. Draft tersimpan di localStorage.
- SetInitialStock.js: manual menolak simpan bila ada qty kosong (reset pencarian, scroll, border merah). Import wajib memuat semua produk aktif dengan qty terisi, kalau belum muncul daftar produk yang kurang dan tombol simpan nonaktif. Cek produk baru saat simpan, abaikan respons stok yang terlambat saat target diganti, dan preview lama dihapus saat upload file baru.
- excel.js: qty kosong/tidak valid = null (bukan 0). Teks "1.000" dibaca 1000.
- Backend /stock/set-initial: 400 bila ada produk aktif yang tidak dikirim.
- lib/productCheck.js: findUnloadedProducts, scrollToInput.


## CHANGELOG — Closing: validasi produk nonaktif & draft per cabang
- create_closing: 409 bila ada product_id yang dikirim tidak aktif atau tidak ada. Pesan meminta refresh. Frontend menampilkan banner Refresh dan submit dinonaktifkan.
- Draft closing di localStorage memakai key `closing_draft_{userId}_{branchId}`. Key lama `closing_draft_{userId}` dihapus saat form dibuka.

## CHANGELOG — PO Ditutup bisa dibayar & Sisa Pelunasan
- PurchaseOrders.js: tombol Bayar tampil bila payment_status != paid, apa pun statusnya, termasuk Ditutup. Backend tidak diubah karena endpoint pay memang tidak memblokir PO closed.
- DirectSalePage.js: baris "Sisa Pelunasan" di bawah Riwayat Pembayaran untuk penjualan Tempo yang belum lunas (ds-remaining-{id}).






