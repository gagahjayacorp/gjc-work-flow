import { useEffect, useState } from "react";
import api from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { PageHeader } from "@/components/ui-kit";
import { exportStockXlsx } from "@/lib/excel";
import { MagnifyingGlass, DownloadSimple } from "@phosphor-icons/react";

export default function BranchStock() {
  const { isWarehouse, user } = useAuth();
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState(isWarehouse ? "" : user.branch_id);
  const [rows, setRows] = useState([]);
  const [q, setQ] = useState("");

  useEffect(() => {
    api.get("/branches").then((r) => { setBranches(r.data); if (!branchId && r.data[0]) setBranchId(r.data[0].id); });
  }, []);
  useEffect(() => { if (branchId) api.get(`/branch-stock/${branchId}`).then((r) => setRows(r.data)); }, [branchId]);

  const filtered = rows.filter((r) => r.name.toLowerCase().includes(q.toLowerCase()));
  const doExport = () => {
    const bn = branches.find((b) => b.id === branchId)?.name || "Cabang";
    exportStockXlsx(`Stok_${bn.replace(/\s+/g, "_")}_${new Date().toISOString().slice(0, 10)}.xlsx`, rows);
  };

  return (
    <div>
      <PageHeader title="Stok Cabang" subtitle="Stok terkini per cabang (data awal = stok akhir closing kemarin)."
        action={<button data-testid="export-branch-btn" onClick={doExport} className="h-10 px-4 rounded-md border border-border font-semibold flex items-center gap-2 hover:bg-slate-50 transition-colors"><DownloadSimple size={18} weight="bold" /> Export Excel</button>} />
      <div className="flex flex-wrap gap-3 mb-4">
        {isWarehouse && (
          <select data-testid="branch-select" value={branchId} onChange={(e) => setBranchId(e.target.value)} className="h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none">
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        )}
        <div className="relative flex-1 max-w-sm">
          <MagnifyingGlass size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari produk..." className="w-full h-10 pl-10 pr-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
        </div>
      </div>
      <div className="bg-white border border-border rounded-md overflow-hidden max-h-[70vh] overflow-y-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider sticky top-0">
            <tr><th className="text-left px-4 py-3">Produk</th><th className="text-right px-4 py-3">Stok</th><th className="text-left px-4 py-3 w-24">Satuan</th></tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.product_id} className="border-t border-border hover:bg-slate-50 transition-colors">
                <td className="px-4 py-3 font-medium">{r.name}</td>
                <td className="px-4 py-3 text-right font-head font-bold tabular-nums">{r.qty}</td>
                <td className="px-4 py-3 text-muted-foreground">{r.unit}</td>
              </tr>
            ))}
            {filtered.length === 0 && <tr><td colSpan={3} className="px-4 py-10 text-center text-muted-foreground">Belum ada stok di cabang ini.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
