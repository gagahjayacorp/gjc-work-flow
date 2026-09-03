import * as XLSX from "xlsx";

// Export daftar stok ke file .xlsx (kolom: Nama SKU, Qty)
export function exportStockXlsx(filename, rows) {
  const data = rows.map((r) => ({ "Nama SKU": r.name, Qty: r.qty }));
  const ws = XLSX.utils.json_to_sheet(data);
  ws["!cols"] = [{ wch: 40 }, { wch: 10 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Stok");
  XLSX.writeFile(wb, filename);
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
    const qty = Number(qtyRaw);
    out.push({ name, qty: Number.isNaN(qty) ? 0 : Math.round(qty) });
  });
  return out;
}
