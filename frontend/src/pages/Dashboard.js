import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { PageHeader, StatCard, rp } from "@/components/ui-kit";
import { Package, Warehouse, ArrowsClockwise, Truck, TrendUp, Storefront, WarningCircle, Money, CheckCircle, Scales, ChartLineUp, Cake } from "@phosphor-icons/react";
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from "recharts";

export default function Dashboard() {
  const { role, isOwner, user } = useAuth();
  const nav = useNavigate();
  const [d, setD] = useState(null);
  const [summary, setSummary] = useState(null);
  const [trend, setTrend] = useState([]);
  const [trendBranch, setTrendBranch] = useState("");
  const [bdays, setBdays] = useState({ today: [], tomorrow: [] });
  const load = () => api.get("/dashboard").then((r) => setD(r.data));
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (isOwner) {
      api.get("/reports/profit-summary").then((r) => setSummary(r.data)).catch(() => {});
      api.get("/reports/birthdays").then((r) => setBdays(r.data)).catch(() => {});
    }
  }, [isOwner]);
  useEffect(() => {
    if (isOwner) api.get("/reports/trend", { params: { days: 14, ...(trendBranch ? { branch_id: trendBranch } : {}) } }).then((r) => setTrend(r.data)).catch(() => {});
  }, [isOwner, trendBranch]);

  return (
    <div>
      <PageHeader title={`Halo, ${user?.name?.split(" ").slice(-1)[0] || ""}`} subtitle={role === "branch_staff" ? `Ringkasan aktivitas ${user?.branch_name}.` : "Ringkasan pergerakan barang & profit seluruh cabang."} />
      {(() => {
        const bd = user?.birth_date;
        if (!bd) return null;
        const t = new Date();
        const isBday = Number(bd.slice(5, 7)) === t.getMonth() + 1 && Number(bd.slice(8, 10)) === t.getDate();
        if (!isBday) return null;
        return (
          <div data-testid="my-birthday-greeting" className="mb-6 rounded-lg bg-gradient-to-r from-[hsl(352,72%,45%)] to-[hsl(352,72%,32%)] text-white px-4 sm:px-6 py-4 flex items-start gap-3">
            <Cake size={26} weight="fill" className="shrink-0 mt-0.5" />
            <p className="text-sm sm:text-base font-semibold leading-relaxed">Halo {user?.name}, Selamat Ulang Tahun! 🎂 Sehat selalu, lancar rezekinya, dan terus tumbuh bersama keluarga besar Gagah Jaya. ❤️</p>
          </div>
        );
      })()}
      {isOwner && (bdays.today.length > 0 || bdays.tomorrow.length > 0) && (
        <div className="mb-6 space-y-2" data-testid="birthday-notif">
          {bdays.today.map((b, i) => (
            <div key={`t${i}`} className="flex items-center gap-3 bg-gradient-to-r from-[hsl(352,72%,45%)] to-[hsl(352,72%,32%)] text-white rounded-md px-4 py-3" data-testid="birthday-today">
              <Cake size={22} weight="fill" />
              <span className="text-sm font-semibold">Hari ini ulang tahun: {b.name}{b.label ? ` (${b.label})` : ""} 🎉</span>
            </div>
          ))}
          {bdays.tomorrow.map((b, i) => (
            <div key={`m${i}`} className="flex items-center gap-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-md px-4 py-3" data-testid="birthday-tomorrow">
              <Cake size={22} weight="bold" />
              <span className="text-sm font-semibold">Besok ulang tahun: {b.name}{b.label ? ` (${b.label})` : ""}</span>
            </div>
          ))}
        </div>
      )}
      {!d ? <div className="text-muted-foreground">Memuat...</div> : (
        <>
          {role === "branch_staff" ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard label="SKU Aktif" value={d.total_skus} icon={Package} tone="blue" testid="stat-sku" />
              <StatCard label="Stok Cabang" value={d.branch_total} icon={Storefront} onClick={() => nav("/branch-stock")} testid="stat-branch-stock" />
              <StatCard label="Refill Diajukan" value={d.pending_refills} icon={ArrowsClockwise} tone="amber" onClick={() => nav("/refills")} testid="stat-refill" />
              <StatCard label="Perlu Diterima" value={d.to_receive} icon={Truck} tone="blue" onClick={() => nav("/refills")} testid="stat-to-receive" />
              <StatCard label="Terjual Hari Ini" value={d.sold_today} icon={TrendUp} tone="green" testid="stat-sold" />
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard label="SKU Aktif" value={d.total_skus} icon={Package} tone="blue" onClick={() => nav("/products")} testid="stat-sku" />
                <StatCard label="Stok Gudang" value={d.warehouse_total} icon={Warehouse} onClick={() => nav("/warehouse")} testid="stat-warehouse" />
                <StatCard label="Refill Menunggu" value={d.pending_refills} icon={ArrowsClockwise} tone="amber" onClick={() => nav("/refills")} testid="stat-refill" />
                <StatCard label="Sedang Serah Terima" value={d.in_transit} icon={Truck} tone="blue" onClick={() => nav("/purchase-orders")} testid="stat-in-transit" />
                <StatCard label="Stok Menipis (≤5)" value={d.low_stock} icon={WarningCircle} tone="red" onClick={() => nav("/warehouse")} testid="stat-low-stock" />
                {isOwner && <StatCard label="Terjual Hari Ini" value={d.sold_today} icon={TrendUp} tone="green" onClick={() => nav("/profit")} testid="stat-sold" />}
                {isOwner && <StatCard label="Omzet Hari Ini" value={rp(d.omzet_today)} icon={Money} tone="green" onClick={() => nav("/profit")} testid="stat-omzet" />}
                {isOwner && <StatCard label="Gross Profit Hari Ini" value={rp(d.profit_today)} icon={TrendUp} tone="green" onClick={() => nav("/profit")} testid="stat-gross" />}
                {isOwner && <StatCard label="Margin Hari Ini" value={rp(d.gross_today)} icon={ChartLineUp} tone="green" onClick={() => nav("/profit")} testid="stat-margin" />}
                {isOwner && <StatCard label="Net Profit Hari Ini" value={rp(summary?.daily?.net_profit || 0)} icon={TrendUp} tone="green" onClick={() => nav("/profit")} testid="stat-net" />}
                {isOwner && <StatCard label="Selisih Uang Hari Ini" value={rp(d.selisih_today)} icon={Scales} tone={(d.selisih_today || 0) === 0 ? "default" : "amber"} onClick={() => nav("/audit")} testid="stat-selisih" />}
              </div>

              <h2 className="font-head text-lg font-bold mt-8 mb-3">Ringkasan per Cabang</h2>
              <div className="bg-white border border-border rounded-md overflow-x-auto" data-testid="branch-summary">
                <table className="w-full text-sm min-w-[640px]">
                  <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
                    <tr>
                      <th className="text-left px-4 py-3">Cabang</th>
                      <th className="text-right px-4 py-3">Total Stok</th>
                      {isOwner && <th className="text-right px-4 py-3">Terjual</th>}
                      {isOwner && <th className="text-right px-4 py-3">Omzet</th>}
                      {isOwner && <th className="text-right px-4 py-3">Gross Profit</th>}
                      {isOwner && <th className="text-right px-4 py-3">Selisih</th>}
                      <th className="text-center px-4 py-3">Refill Aktif</th>
                      {isOwner && <th className="text-center px-4 py-3">Closing</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {d.branches.map((b) => (
                      <tr key={b.branch_id} onClick={() => nav("/branch-stock")} className="border-t border-border hover:bg-slate-50 transition-colors cursor-pointer" data-testid={`branch-summary-${b.branch_id}`}>
                        <td className="px-4 py-3 font-medium">{b.name}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{b.stock}</td>
                        {isOwner && <td className="px-4 py-3 text-right tabular-nums">{b.sold}</td>}
                        {isOwner && <td className="px-4 py-3 text-right tabular-nums">{rp(b.omzet)}</td>}
                        {isOwner && <td className="px-4 py-3 text-right tabular-nums font-semibold text-green-700">{rp(b.profit)}</td>}
                        {isOwner && <td className={`px-4 py-3 text-right tabular-nums font-semibold ${(b.selisih || 0) === 0 ? "text-muted-foreground" : "text-amber-600"}`}>{rp(b.selisih)}</td>}
                        <td className="px-4 py-3 text-center">{b.active_refills > 0 ? <span className="inline-flex px-2 py-0.5 rounded-full text-xs bg-amber-100 text-amber-800">{b.active_refills} aktif</span> : <span className="text-muted-foreground">-</span>}</td>
                        {isOwner && <td className="px-4 py-3 text-center">{b.closed ? <span className="inline-flex items-center gap-1 text-green-700 text-xs font-semibold"><CheckCircle size={14} weight="bold" /> Sudah</span> : <span className="text-muted-foreground text-xs">Belum</span>}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {isOwner && summary && (
                <>
                  <h2 className="font-head text-lg font-bold mt-8 mb-3">Net Profit (Margin − Diskon − Operasional − OPEX)</h2>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {[["Harian", summary.daily], ["Mingguan (7 hari)", summary.weekly], ["Bulanan (bulan ini)", summary.monthly]].map(([lbl, s]) => (
                      <div key={lbl} className="bg-white border border-border rounded-md p-5" data-testid={`netprofit-${lbl.split(" ")[0].toLowerCase()}`}>
                        <div className="text-xs uppercase tracking-[0.15em] text-muted-foreground font-semibold">{lbl}</div>
                        <div className="font-head text-3xl font-extrabold mt-2 text-green-700">{rp(s.net_profit)}</div>
                        <div className="mt-3 space-y-1 text-xs text-muted-foreground">
                          <div className="flex justify-between"><span>Omzet</span><span className="tabular-nums">{rp(s.omzet)}</span></div>
                          <div className="flex justify-between"><span>Margin</span><span className="tabular-nums text-slate-700 font-semibold">{rp(s.gross_profit)}</span></div>
                          <div className="flex justify-between"><span>− Diskon</span><span className="tabular-nums">{rp(s.discount)}</span></div>
                          <div className="flex justify-between"><span>− Operasional (closing)</span><span className="tabular-nums">{rp(s.operational)}</span></div>
                          <div className="flex justify-between"><span>− OPEX (gaji dll)</span><span className="tabular-nums">{rp(s.opex)}</span></div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-between flex-wrap gap-3 mt-8 mb-3">
                    <h2 className="font-head text-lg font-bold">Tren 14 Hari (Omzet, Gross Profit, Selisih)</h2>
                    <select data-testid="trend-branch-select" value={trendBranch} onChange={(e) => setTrendBranch(e.target.value)} className="h-9 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none text-sm">
                      <option value="">Semua Cabang</option>
                      {d.branches.map((b) => <option key={b.branch_id} value={b.branch_id}>{b.name}</option>)}
                    </select>
                  </div>
                  <div className="bg-white border border-border rounded-md p-4" data-testid="trend-chart" style={{ height: 320 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={trend.map((t) => ({ ...t, d: t.date.slice(5) }))} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#eef2f7" />
                        <XAxis dataKey="d" tick={{ fontSize: 11 }} stroke="#94a3b8" />
                        <YAxis tick={{ fontSize: 11 }} stroke="#94a3b8" tickFormatter={(v) => v >= 1000 ? `${v / 1000}k` : v} />
                        <Tooltip formatter={(v) => rp(v)} />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Line type="monotone" dataKey="omzet" name="Omzet" stroke="#2563eb" strokeWidth={2} dot={false} />
                        <Line type="monotone" dataKey="net_profit" name="Gross Profit" stroke="#16a34a" strokeWidth={2} dot={false} />
                        <Line type="monotone" dataKey="selisih" name="Selisih" stroke="#d97706" strokeWidth={2} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
