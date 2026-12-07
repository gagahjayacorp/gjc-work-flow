import * as XLSX from "xlsx";

// Export daftar harga ke file .xlsx (kolom: Nama Produk, Kategori, SKU, Satuan, Harga Beli, Harga Jual)
export function exportPriceListXlsx(rows) {
  const data = rows.map((r) => ({
    "Nama Produk": r.name,
    Kategori: r.category || "",
    SKU: r.sku_code || "",
    Satuan: r.unit || "",
    "Harga Beli": r.cost_price || 0,
    "Harga Jual": r.price || 0,
  }));
  const ws = XLSX.utils.json_to_sheet(data);
  ws["!cols"] = [{ wch: 36 }, { wch: 16 }, { wch: 14 }, { wch: 10 }, { wch: 14 }, { wch: 14 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Daftar Harga");
  XLSX.writeFile(wb, "Daftar-Harga.xlsx");
}

// Export Analisa Produk: semua kolom tabel + baris TOTAL
export function exportProductAnalysisXlsx(rows, total, start, end, branchName) {
  const data = rows.map((r, i) => ({ No: i + 1, "Nama Produk": r.name, "Unit Terjual": r.sold, "Total Omzet": Math.round(r.omzet), "Total HPP": Math.round(r.hpp), "Gross Profit": Math.round(r.gross_profit) }));
  data.push({ No: "", "Nama Produk": "TOTAL", "Unit Terjual": total.sold, "Total Omzet": Math.round(total.omzet), "Total HPP": Math.round(total.hpp), "Gross Profit": Math.round(total.gross_profit) });
  const ws = XLSX.utils.json_to_sheet(data);
  ws["!cols"] = [{ wch: 5 }, { wch: 40 }, { wch: 13 }, { wch: 16 }, { wch: 16 }, { wch: 16 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Analisa Produk");
  const tag = branchName && branchName !== "Semua Cabang" ? `_${branchName.replace(/[^\w-]+/g, "-")}` : "";
  XLSX.writeFile(wb, `Analisa-Produk_${start}_sd_${end}${tag}.xlsx`);
}

// Export daftar stok ke file .xlsx (kolom: Nama SKU, Qty)
export function exportStockXlsx(filename, rows) {
  const data = rows.map((r) => ({ "Nama SKU": r.name, Qty: r.qty }));
  const ws = XLSX.utils.json_to_sheet(data);
  ws["!cols"] = [{ wch: 40 }, { wch: 10 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Stok");
  XLSX.writeFile(wb, filename);
}

// Export detail closing 1 cabang: semua SKU + ringkasan
export function exportClosingDetailXlsx(c) {
  const items = [...(c.items || [])].sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  const data = items.map((it) => ({
    "Nama Produk": it.name,
    "Stok Awal": it.opening || 0,
    Restok: it.restocked || 0,
    Refill: it.refilled || 0,
    "Sisa Fisik": it.closing || 0,
    Terjual: it.sold || 0,
    "Harga Jual": it.price || 0,
    Omzet: it.omzet || 0,
  }));
  const ws = XLSX.utils.json_to_sheet(data);
  const ops = c.operational_items && c.operational_items.length ? c.operational_items : [{ note: "Operasional", amount: c.operational_cost || 0 }];
  const summary = [
    [],
    ["RINGKASAN"],
    ["Total Terjual", c.total_sold || 0],
    ["Total Omzet", c.total_omzet || 0],
    ["Total Cash", c.total_cash || 0],
    ["Total QRIS", c.total_qris || 0],
    ["Bundling 25k (paket)", c.bundling_25 || 0, (c.bundling_25 || 0) * 1000],
    ["Bundling 28k (paket)", c.bundling_29 || 0, (c.bundling_29 || 0) * 2000],
    ["Diskon Partai", c.diskon_partai || 0],
    ...ops.map((o) => [`Operasional: ${o.note || "-"}`, o.amount || 0]),
    ["Total Operasional", c.operational_cost || 0],
    ["Selisih", c.selisih || 0],
  ];
  XLSX.utils.sheet_add_aoa(ws, summary, { origin: -1 });
  ws["!cols"] = [{ wch: 32 }, { wch: 11 }, { wch: 9 }, { wch: 9 }, { wch: 10 }, { wch: 9 }, { wch: 12 }, { wch: 13 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Closing");
  XLSX.writeFile(wb, `Closing_${(c.branch_name || "Cabang").replace(/\s+/g, "_")}_${c.date}.xlsx`);
}

// Baca file Excel/CSV: ambil kolom pertama (nama SKU) & kedua (qty). Lewati baris header.
export async function readStockRows(file) {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array" });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const raw = XLSX.utils.sheet_to_json(ws, { header: 1, blankrows: false });
  const out = [];
  raw.forEach((r, i) => {
    if (!r || r.length === 0) return;
    const name = String(r[0] ?? "").trim();
    if (!name) return;
    const qtyRaw = r[1];
    if (i === 0) {
      const nl = name.toLowerCase();
      const ql = String(qtyRaw ?? "").toLowerCase();
      if (nl.includes("sku") || nl.includes("nama") || nl.includes("produk") || ql === "qty" || ql.includes("stok")) return;
    }
    let s = typeof qtyRaw === "string" ? qtyRaw.trim() : qtyRaw;
    if (typeof s === "string" && /^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
    const qty = s === "" || s == null ? NaN : Number(s);
    out.push({ name, qty: Number.isNaN(qty) ? null : Math.round(qty) });
  });
  return out;
}
