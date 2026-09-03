import { useEffect, useState } from "react";
import api from "@/lib/api";
import { PageHeader } from "@/components/ui-kit";
import { exportStockXlsx } from "@/lib/excel";
import { MagnifyingGlass, DownloadSimple } from "@phosphor-icons/react";

export default function WarehouseStock() {
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState("");

  useEffect(() => { api.get("/warehouse/stock").then((r) => setRows(r.data)); }, []);
  const filtered = rows.filter((r) => r.name.toLowerCase().includes(q.toLowerCase()));
  const doExport = () => exportStockXlsx(`Stok_Gudang_${new Date().toISOString().slice(0, 10)}.xlsx`, rows);

  return (
    <div>
      <PageHeader title="Stok Gudang Utama" subtitle="Stok tersedia di gudang untuk didistribusikan ke cabang."
        action={<button data-testid="export-warehouse-btn" onClick={doExport} className="h-10 px-4 rounded-md border border-border font-semibold flex items-center gap-2 hover:bg-slate-50 transition-colors"><DownloadSimple size={18} weight="bold" /> Export Excel</button>} />
      <div className="relative mb-4 max-w-sm">
        <MagnifyingGlass size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input data-testid="warehouse-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari produk..." className="w-full h-10 pl-10 pr-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
      </div>
      <div className="bg-white border border-border rounded-md overflow-hidden max-h-[70vh] overflow-y-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider sticky top-0">
            <tr><th className="text-left px-4 py-3">Produk</th><th className="text-right px-4 py-3">Stok</th><th className="text-left px-4 py-3 w-24">Satuan</th></tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.product_id} className="border-t border-border hover:bg-slate-50 transition-colors" data-testid={`wh-row-${r.product_id}`}>
                <td className="px-4 py-3 font-medium">{r.name}</td>
                <td className={`px-4 py-3 text-right font-head font-bold tabular-nums ${r.qty <= 5 ? "text-red-600" : ""}`}>{r.qty}</td>
                <td className="px-4 py-3 text-muted-foreground">{r.unit}</td>
              </tr>
            ))}
            {filtered.length === 0 && <tr><td colSpan={3} className="px-4 py-10 text-center text-muted-foreground">Belum ada stok. Catat barang masuk dulu.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
