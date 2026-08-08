import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { PageHeader, StatCard, rp } from "@/components/ui-kit";
import { Package, Warehouse, ArrowsClockwise, Truck, TrendUp, Storefront, WarningCircle, Money, CheckCircle } from "@phosphor-icons/react";

export default function Dashboard() {
  const { role, isOwner, user } = useAuth();
  const nav = useNavigate();
  const [d, setD] = useState(null);
  useEffect(() => { api.get("/dashboard").then((r) => setD(r.data)); }, []);

  return (
    <div>
      <PageHeader title={`Halo, ${user?.name?.split(" ").slice(-1)[0] || ""}`} subtitle={role === "branch_staff" ? `Ringkasan aktivitas ${user?.branch_name}.` : "Ringkasan pergerakan barang & profit seluruh cabang."} />
      {!d ? <div className="text-muted-foreground">Memuat...</div> : (
        <>
          {role === "branch_staff" ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard label="SKU Aktif" value={d.total_skus} icon={Package} tone="blue" />
              <StatCard label="Stok Cabang" value={d.branch_total} icon={Storefront} />
              <StatCard label="Refill Diajukan" value={d.pending_refills} icon={ArrowsClockwise} tone="amber" />
              <StatCard label="Perlu Diterima" value={d.to_receive} icon={Truck} tone="blue" />
              <StatCard label="Terjual Hari Ini" value={d.sold_today} icon={TrendUp} tone="green" />
              <StatCard label="Omzet Hari Ini" value={rp(d.omzet_today)} icon={Money} tone="green" />
              <StatCard label="Profit Hari Ini" value={rp(d.profit_today)} icon={TrendUp} tone="green" />
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard label="SKU Aktif" value={d.total_skus} icon={Package} tone="blue" />
                <StatCard label="Stok Gudang" value={d.warehouse_total} icon={Warehouse} />
                <StatCard label="Refill Menunggu" value={d.pending_refills} icon={ArrowsClockwise} tone="amber" />
                <StatCard label="Sedang Serah Terima" value={d.in_transit} icon={Truck} tone="blue" />
                <StatCard label="Stok Menipis (≤5)" value={d.low_stock} icon={WarningCircle} tone="red" />
                <StatCard label="Terjual Hari Ini" value={d.sold_today} icon={TrendUp} tone="green" />
                {isOwner && <StatCard label="Omzet Hari Ini" value={rp(d.omzet_today)} icon={Money} tone="green" />}
                {isOwner && <StatCard label="Profit Hari Ini" value={rp(d.profit_today)} icon={TrendUp} tone="green" />}
              </div>

              <h2 className="font-head text-lg font-bold mt-8 mb-3">Ringkasan per Cabang</h2>
              <div className="bg-white border border-border rounded-md overflow-x-auto" data-testid="branch-summary">
                <table className="w-full text-sm min-w-[640px]">
                  <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider">
                    <tr>
                      <th className="text-left px-4 py-3">Cabang</th>
                      <th className="text-right px-4 py-3">Total Stok</th>
                      <th className="text-right px-4 py-3">Terjual</th>
                      {isOwner && <th className="text-right px-4 py-3">Omzet</th>}
                      {isOwner && <th className="text-right px-4 py-3">Profit</th>}
                      <th className="text-center px-4 py-3">Refill Aktif</th>
                      <th className="text-center px-4 py-3">Closing</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.branches.map((b) => (
                      <tr key={b.branch_id} onClick={() => nav("/branch-stock")} className="border-t border-border hover:bg-slate-50 transition-colors cursor-pointer" data-testid={`branch-summary-${b.branch_id}`}>
                        <td className="px-4 py-3 font-medium">{b.name}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{b.stock}</td>
                        <td className="px-4 py-3 text-right tabular-nums">{b.sold}</td>
                        {isOwner && <td className="px-4 py-3 text-right tabular-nums">{rp(b.omzet)}</td>}
                        {isOwner && <td className="px-4 py-3 text-right tabular-nums font-semibold text-green-700">{rp(b.profit)}</td>}
                        <td className="px-4 py-3 text-center">{b.active_refills > 0 ? <span className="inline-flex px-2 py-0.5 rounded-full text-xs bg-amber-100 text-amber-800">{b.active_refills} aktif</span> : <span className="text-muted-foreground">-</span>}</td>
                        <td className="px-4 py-3 text-center">{b.closed ? <span className="inline-flex items-center gap-1 text-green-700 text-xs font-semibold"><CheckCircle size={14} weight="bold" /> Sudah</span> : <span className="text-muted-foreground text-xs">Belum</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
