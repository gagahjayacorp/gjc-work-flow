import { useEffect, useState } from "react";
import api from "@/lib/api";
import { PageHeader, rp } from "@/components/ui-kit";
import { ChartLineUp, TrendUp, Money, Receipt } from "@phosphor-icons/react";

export default function ProfitReport() {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [rows, setRows] = useState([]);
  const [branches, setBranches] = useState([]);

  useEffect(() => { api.get("/branches").then((r) => setBranches(r.data)); }, []);
  useEffect(() => { api.get("/closings", { params: { date } }).then((r) => setRows(r.data)); }, [date]);

  const byBranch = {};
  rows.forEach((c) => {
    const b = byBranch[c.branch_id] || { name: c.branch_name, omzet: 0, discount: 0, operational: 0, profit: 0, sold: 0, closed: false };
    b.omzet += c.total_omzet; b.discount += c.discount; b.operational += c.operational_cost; b.profit += c.profit; b.sold += c.total_sold; b.closed = true;
    byBranch[c.branch_id] = b;
  });
  const list = branches.map((br) => byBranch[br.id] || { name: br.name, omzet: 0, discount: 0, operational: 0, profit: 0, sold: 0, closed: false });
  const tot = list.reduce((a, b) => ({ omzet: a.omzet + b.omzet, discount: a.discount + b.discount, operational: a.operational + b.operational, profit: a.profit + b.profit, sold: a.sold + b.sold }), { omzet: 0, discount: 0, operational: 0, profit: 0, sold: 0 });

  return (
    <div>
      <PageHeader title="Laporan Profit Harian" subtitle="Rekap omzet & profit per cabang." action={
        <input data-testid="profit-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
      } />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="bg-white border border-border rounded-md p-5"><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-[0.15em] text-muted-foreground font-semibold">Total Terjual</span><span className="h-9 w-9 rounded-md bg-slate-100 text-slate-700 flex items-center justify-center"><TrendUp size={18} weight="bold" /></span></div><div className="font-head text-2xl font-extrabold mt-3">{tot.sold}</div></div>
        <div className="bg-white border border-border rounded-md p-5"><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-[0.15em] text-muted-foreground font-semibold">Total Omzet</span><span className="h-9 w-9 rounded-md bg-blue-50 text-primary flex items-center justify-center"><Money size={18} weight="bold" /></span></div><div className="font-head text-2xl font-extrabold mt-3">{rp(tot.omzet)}</div></div>
        <div className="bg-white border border-border rounded-md p-5"><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-[0.15em] text-muted-foreground font-semibold">Diskon + Ops</span><span className="h-9 w-9 rounded-md bg-amber-50 text-[hsl(38,92%,40%)] flex items-center justify-center"><Receipt size={18} weight="bold" /></span></div><div className="font-head text-2xl font-extrabold mt-3">{rp(tot.discount + tot.operational)}</div></div>
        <div className="bg-primary text-white rounded-md p-5"><div className="flex items-center justify-between"><span className="text-xs uppercase tracking-[0.15em] text-white/70 font-semibold">Total Profit</span><span className="h-9 w-9 rounded-md bg-white/20 flex items-center justify-center"><ChartLineUp size={18} weight="bold" /></span></div><div className="font-head text-2xl font-extrabold mt-3">{rp(tot.profit)}</div></div>
      </div>

      <div className="bg-white border border-border rounded-md overflow-x-auto">
        <table className="w-full text-sm min-w-[720px]">
          <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
            <tr><th className="text-left px-4 py-3">Cabang</th><th className="text-right px-4 py-3">Terjual</th><th className="text-right px-4 py-3">Omzet</th><th className="text-right px-4 py-3">Diskon</th><th className="text-right px-4 py-3">Operasional</th><th className="text-right px-4 py-3">Profit</th><th className="text-center px-4 py-3">Status</th></tr>
          </thead>
          <tbody>
            {list.map((b, i) => (
              <tr key={i} className="border-t border-border hover:bg-slate-50 transition-colors" data-testid={`profit-row-${i}`}>
                <td className="px-4 py-3 font-medium">{b.name}</td>
                <td className="px-4 py-3 text-right tabular-nums">{b.sold}</td>
                <td className="px-4 py-3 text-right tabular-nums">{rp(b.omzet)}</td>
                <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{rp(b.discount)}</td>
                <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{rp(b.operational)}</td>
                <td className="px-4 py-3 text-right tabular-nums font-bold text-green-700">{rp(b.profit)}</td>
                <td className="px-4 py-3 text-center">{b.closed ? <span className="text-green-700 text-xs font-semibold">Closing ✓</span> : <span className="text-muted-foreground text-xs">Belum closing</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
