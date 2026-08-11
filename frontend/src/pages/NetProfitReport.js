import { useEffect, useState, useCallback } from "react";
import api from "@/lib/api";
import { PageHeader, rp } from "@/components/ui-kit";
import { ChartLineUp, TrendUp } from "@phosphor-icons/react";

const iso = (d) => d.toISOString().slice(0, 10);
function presetRange(kind) {
  const now = new Date();
  if (kind === "day") return [iso(now), iso(now)];
  if (kind === "week") {
    const day = (now.getDay() + 6) % 7; // Monday=0
    const mon = new Date(now); mon.setDate(now.getDate() - day);
    const sun = new Date(mon); sun.setDate(mon.getDate() + 6);
    return [iso(mon), iso(sun)];
  }
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return [iso(first), iso(last)];
}

export default function NetProfitReport() {
  const [preset, setPreset] = useState("month");
  const [range, setRange] = useState(presetRange("month"));
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState("");
  const [data, setData] = useState(null);

  useEffect(() => { api.get("/branches").then((r) => setBranches(r.data)); }, []);

  const load = useCallback(() => {
    api.get("/reports/net-profit", { params: { start: range[0], end: range[1], branch_id: branchId || undefined } })
      .then((r) => setData(r.data));
  }, [range, branchId]);
  useEffect(() => { load(); }, [load]);

  const applyPreset = (kind) => { setPreset(kind); setRange(presetRange(kind)); };
  const setStart = (v) => { setPreset("custom"); setRange([v, range[1]]); };
  const setEnd = (v) => { setPreset("custom"); setRange([range[0], v]); };

  const presets = [["day", "Hari Ini"], ["week", "Minggu Ini"], ["month", "Bulan Ini"]];
  const t = data?.totals;

  return (
    <div>
      <PageHeader title="Laporan Nett Profit" subtitle="Profit terpisah per cabang. Rumus: (Cash + QRIS) − Harga Beli Barang Terjual − Diskon − Operasional." />

      <div className="flex flex-wrap gap-2 mb-3">
        {presets.map(([k, l]) => (
          <button key={k} data-testid={`np-preset-${k}`} onClick={() => applyPreset(k)} className={`h-9 px-3 rounded-md text-sm font-medium transition-colors ${preset === k ? "bg-primary text-white" : "bg-white border border-border text-slate-600 hover:bg-slate-50"}`}>{l}</button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 mb-5 items-center">
        <input type="date" data-testid="np-start" value={range[0]} onChange={(e) => setStart(e.target.value)} className="h-9 px-3 rounded-md border border-input bg-white text-sm focus:ring-2 focus:ring-primary focus:outline-none" />
        <span className="text-muted-foreground text-sm">s/d</span>
        <input type="date" data-testid="np-end" value={range[1]} onChange={(e) => setEnd(e.target.value)} className="h-9 px-3 rounded-md border border-input bg-white text-sm focus:ring-2 focus:ring-primary focus:outline-none" />
        <select data-testid="np-branch" value={branchId} onChange={(e) => setBranchId(e.target.value)} className="h-9 px-3 rounded-md border border-input bg-white text-sm focus:ring-2 focus:ring-primary focus:outline-none">
          <option value="">Semua Cabang</option>
          {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
      </div>

      {t && (
        <div className="bg-primary text-white rounded-md p-5 mb-5 flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-2"><TrendUp size={22} weight="bold" /><span className="font-semibold">Total Nett Profit ({data.rows.length} cabang)</span></div>
          <div className="text-right"><div className="text-white/70 text-xs uppercase tracking-wider">Periode {range[0]} s/d {range[1]}</div><div className="font-head text-3xl font-extrabold tabular-nums" data-testid="np-total">{rp(t.net_profit)}</div></div>
        </div>
      )}

      <div className="bg-white border border-border rounded-md overflow-x-auto">
        <table className="w-full text-sm min-w-[880px]">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
            <tr>
              <th className="text-left px-4 py-3">Cabang</th>
              <th className="text-right px-3 py-3">Cash</th>
              <th className="text-right px-3 py-3">QRIS</th>
              <th className="text-right px-3 py-3">Uang Masuk</th>
              <th className="text-right px-3 py-3">HPP Terjual</th>
              <th className="text-right px-3 py-3">Diskon</th>
              <th className="text-right px-3 py-3">Operasional</th>
              <th className="text-right px-4 py-3">Nett Profit</th>
            </tr>
          </thead>
          <tbody>
            {data?.rows.map((r) => (
              <tr key={r.branch_id} className="border-t border-border hover:bg-slate-50 transition-colors" data-testid={`np-row-${r.branch_id}`}>
                <td className="px-4 py-3 font-medium">{r.branch_name}<div className="text-xs text-muted-foreground font-normal">{r.closings} closing • {r.sold} pcs terjual</div></td>
                <td className="px-3 py-3 text-right tabular-nums">{rp(r.cash)}</td>
                <td className="px-3 py-3 text-right tabular-nums">{rp(r.qris)}</td>
                <td className="px-3 py-3 text-right tabular-nums font-semibold text-green-700">{rp(r.money_in)}</td>
                <td className="px-3 py-3 text-right tabular-nums text-muted-foreground">−{rp(r.hpp)}</td>
                <td className="px-3 py-3 text-right tabular-nums text-muted-foreground">−{rp(r.discount)}</td>
                <td className="px-3 py-3 text-right tabular-nums text-muted-foreground">−{rp(r.operational)}</td>
                <td className={`px-4 py-3 text-right tabular-nums font-bold ${r.net_profit >= 0 ? "text-primary" : "text-red-600"}`} data-testid={`np-net-${r.branch_id}`}>{rp(r.net_profit)}</td>
              </tr>
            ))}
            {data && data.rows.length === 0 && <tr><td colSpan={8} className="px-4 py-12 text-center text-muted-foreground"><ChartLineUp size={28} className="mx-auto mb-2 opacity-40" />Belum ada data closing pada periode ini.</td></tr>}
          </tbody>
          {t && data.rows.length > 0 && (
            <tfoot className="bg-slate-50 font-semibold border-t-2 border-border">
              <tr>
                <td className="px-4 py-3">TOTAL</td>
                <td className="px-3 py-3 text-right tabular-nums">{rp(t.cash)}</td>
                <td className="px-3 py-3 text-right tabular-nums">{rp(t.qris)}</td>
                <td className="px-3 py-3 text-right tabular-nums text-green-700">{rp(t.money_in)}</td>
                <td className="px-3 py-3 text-right tabular-nums">−{rp(t.hpp)}</td>
                <td className="px-3 py-3 text-right tabular-nums">−{rp(t.discount)}</td>
                <td className="px-3 py-3 text-right tabular-nums">−{rp(t.operational)}</td>
                <td className="px-4 py-3 text-right tabular-nums text-primary">{rp(t.net_profit)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
