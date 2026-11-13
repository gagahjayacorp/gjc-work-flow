import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { PageHeader, rp } from "@/components/ui-kit";
import { exportProductAnalysisXlsx } from "@/lib/excel";
import { FileXls } from "@phosphor-icons/react";
import { toast } from "sonner";

const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => `${today().slice(0, 7)}-01`;
const inputCls = "h-10 px-3 rounded-md border border-input bg-white focus:ring-2 focus:ring-primary focus:outline-none";

export default function ProductAnalysis() {
  const [start, setStart] = useState(monthStart());
  const [end, setEnd] = useState(today());
  const [branchId, setBranchId] = useState("");
  const [branches, setBranches] = useState([]);
  const [data, setData] = useState({ rows: [], closings: 0 });
  const [loading, setLoading] = useState(false);

  useEffect(() => { api.get("/branches").then((r) => setBranches(r.data)); }, []);
  useEffect(() => {
    if (!start || !end || start > end) return;
    setLoading(true);
    api.get("/reports/products", { params: { start, end, ...(branchId ? { branch_id: branchId } : {}) } })
      .then((r) => setData(r.data)).catch((e) => toast.error(apiErr(e))).finally(() => setLoading(false));
  }, [start, end, branchId]);

  const rows = data.rows;
  const total = rows.reduce((a, r) => ({ sold: a.sold + r.sold, omzet: a.omzet + r.omzet, hpp: a.hpp + r.hpp, gross_profit: a.gross_profit + r.gross_profit }), { sold: 0, omzet: 0, hpp: 0, gross_profit: 0 });
  const branchName = branches.find((b) => b.id === branchId)?.name || "Semua Cabang";
  const doExport = () => {
    if (rows.length === 0) return toast.error("Tidak ada data untuk diexport");
    exportProductAnalysisXlsx(rows, total, start, end, branchName);
  };

  return (
    <div>
      <PageHeader title="Analisa Produk" subtitle="Penjualan per produk dari closing cabang yang tersimpan. Omzet = unit terjual × harga jual, Gross Profit = Omzet − HPP." action={
        <button data-testid="pa-export-btn" onClick={doExport} className="h-10 px-4 rounded-md bg-green-700 text-white font-semibold flex items-center gap-2 hover:bg-green-800 transition-colors"><FileXls size={18} weight="bold" /> Export Excel</button>
      } />
      <div className="flex flex-wrap items-end gap-3 mb-4">
        <div><label className="text-xs font-medium text-muted-foreground block mb-1">Dari</label><input data-testid="pa-start" type="date" value={start} max={end} onChange={(e) => setStart(e.target.value)} className={inputCls} /></div>
        <div><label className="text-xs font-medium text-muted-foreground block mb-1">Sampai</label><input data-testid="pa-end" type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} className={inputCls} /></div>
        <div><label className="text-xs font-medium text-muted-foreground block mb-1">Cabang</label>
          <select data-testid="pa-branch" value={branchId} onChange={(e) => setBranchId(e.target.value)} className={inputCls}>
            <option value="">Semua Cabang</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
        <div className="text-xs text-muted-foreground pb-2" data-testid="pa-closing-count">{loading ? "Memuat..." : `${data.closings} closing • ${rows.length} produk`}</div>
      </div>
      <div className="bg-white border border-border rounded-md overflow-x-auto">
        <table className="w-full text-sm min-w-[640px]" data-testid="pa-table">
          <thead className="bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider">
            <tr><th className="text-left px-3 py-2 w-10">#</th><th className="text-left px-3 py-2">Nama Produk</th><th className="text-right px-3 py-2">Unit Terjual</th><th className="text-right px-3 py-2">Total Omzet</th><th className="text-right px-3 py-2">Total HPP</th><th className="text-right px-3 py-2">Gross Profit</th></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.product_id} className="border-t border-border hover:bg-slate-50 transition-colors" data-testid={`pa-row-${r.product_id}`}>
                <td className="px-3 py-2 text-muted-foreground tabular-nums">{i + 1}</td>
                <td className="px-3 py-2 font-medium">{r.name}</td>
                <td className="px-3 py-2 text-right tabular-nums font-semibold">{r.sold.toLocaleString("id-ID")}</td>
                <td className="px-3 py-2 text-right tabular-nums">{rp(r.omzet)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{rp(r.hpp)}</td>
                <td className={`px-3 py-2 text-right tabular-nums font-semibold ${r.gross_profit < 0 ? "text-red-600" : "text-green-700"}`}>{rp(r.gross_profit)}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={6} className="text-center text-muted-foreground py-12">{loading ? "Memuat..." : "Tidak ada data closing pada periode ini."}</td></tr>}
          </tbody>
          {rows.length > 0 && (
            <tfoot className="bg-slate-100 font-bold border-t-2 border-slate-300" data-testid="pa-total-row">
              <tr><td className="px-3 py-2" colSpan={2}>TOTAL</td><td className="px-3 py-2 text-right tabular-nums" data-testid="pa-total-sold">{total.sold.toLocaleString("id-ID")}</td><td className="px-3 py-2 text-right tabular-nums" data-testid="pa-total-omzet">{rp(total.omzet)}</td><td className="px-3 py-2 text-right tabular-nums" data-testid="pa-total-hpp">{rp(total.hpp)}</td><td className="px-3 py-2 text-right tabular-nums" data-testid="pa-total-gp">{rp(total.gross_profit)}</td></tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
