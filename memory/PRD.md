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

## Backlog / Next
- P1: Notifikasi realtime saat ada refill request / barang sampai.
- P1: Import massal SKU via Excel/CSV (130+ produk).
- P2: Export laporan profit (PDF/Excel), grafik tren omzet.
- P2: Harga modal (HPP) untuk profit kotor akurat; multi-warehouse.
