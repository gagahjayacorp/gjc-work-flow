# PRD — StokFlow (Gagah Jaya Inventory Tool)

## Problem Statement (original, Bahasa Indonesia)
Usaha kecil: 1 gudang utama + admin gudang. Barang dari supplier masuk hanya lewat gudang utama, lalu didistribusikan ke 5 cabang (tiap cabang 1 staff). Stok cabang hanya bisa ditambah dari gudang. Kebutuhan krusial: monitoring pergerakan barang. ~130+ SKU. Stok awal cabang = stok akhir closing hari sebelumnya. Sepanjang hari cabang minta refill beberapa SKU (2-3x/hari). Saat closing, staff lapor sisa stok real per SKU. Sold = stok awal + total refill hari berjalan − sisa stok akhir. Lanjutan nanti: pembukuan omzet dst.

## Architecture
- Backend: FastAPI + MongoDB (motor), all routes under `/api`. Single `server.py`.
- Frontend: React (CRA/craco) + Tailwind + shadcn/ui + Phosphor icons + sonner.
- Auth: custom JWT (httpOnly cookies), bcrypt. Roles: `warehouse_admin`, `branch_staff`.
- Theme: light/clean, Manrope (headings) + Inter (body), primary blue.

## Personas
- Admin Gudang: kelola SKU, catat barang masuk, proses refill/serah terima, lihat semua cabang.
- Staff Cabang: ajukan refill, terima/konfirmasi serah terima, input closing harian, lihat cabang sendiri saja.

## Data Model (collections)
users, branches (branch-1..5), products, warehouse_stock {product_id, qty}, branch_stock {branch_id, product_id, qty}, inbounds, refills {status, items[{requested/shipped/received_qty}], history}, closings {items[{opening,refilled,closing,sold}], total_sold}.

## Refill handover flow
pending (staff ajukan) → shipped (admin set qty kirim, adjust bila kurang; STOK BELUM bergerak) → confirm (staff cek & konfirmasi → gudang −received, cabang +received, status completed) | dispute (staff lapor selisih → disputed → admin adjust & kirim ulang). Reject tersedia untuk pending.

## Closing calculation
opening = current_branch_stock − refilled_today; sold = current_branch_stock − closing_reported; branch_stock diset ke closing_reported.

## Implemented (2026-08-08)
- JWT auth + RBAC (admin all branches, staff own only) — verified.
- Produk/SKU CRUD, list alfabet case-insensitive.
- Barang Masuk (inbound) → nambah stok gudang.
- Stok Gudang & Stok Cabang views.
- Refill full handover flow + dispute loop + history — stock conservation verified.
- Closing harian dengan perhitungan Sold + riwayat.
- Dashboard stats per role.
- Seeded: admin, 5 staff, 5 branches, ~35 sample SKU.

## Backlog (next)
- P1: Import massal SKU via Excel/CSV (user punya 130+ di spreadsheet).
- P1: Pembukuan omzet / laporan penjualan (omzet dari sold × harga).
- P2: Harga jual & harga modal per SKU, margin.
- P2: Laporan/eksport (PDF/Excel) closing & pergerakan barang.
- P2: Grafik tren penjualan & stok menipis alert.
- P2: Manajemen user/cabang dari UI.
