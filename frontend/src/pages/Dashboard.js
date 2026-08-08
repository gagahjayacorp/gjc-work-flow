import { useEffect, useState } from "react";
import api from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { PageHeader, StatCard } from "@/components/ui-kit";
import { Package, Warehouse, ArrowsClockwise, Truck, TrendUp, Storefront, WarningCircle } from "@phosphor-icons/react";

export default function Dashboard() {
  const { isAdmin, user } = useAuth();
  const [d, setD] = useState(null);

  useEffect(() => { api.get("/dashboard").then((r) => setD(r.data)); }, []);

  return (
    <div>
      <PageHeader title={`Halo, ${user?.name?.split(" ")[0] || ""}`} subtitle={isAdmin ? "Ringkasan pergerakan barang seluruh cabang & gudang." : `Ringkasan aktivitas ${user?.branch_name}.`} />
      {!d ? (
        <div className="text-muted-foreground">Memuat...</div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" data-testid="dashboard-stats">
          <StatCard label="SKU Aktif" value={d.total_skus} icon={Package} tone="blue" />
          {isAdmin ? (
            <>
              <StatCard label="Total Stok Gudang" value={d.warehouse_total} icon={Warehouse} />
              <StatCard label="Refill Menunggu" value={d.pending_refills} icon={ArrowsClockwise} tone="amber" />
              <StatCard label="Sedang Serah Terima" value={d.in_transit} icon={Truck} tone="blue" />
              <StatCard label="Stok Menipis (≤5)" value={d.low_stock} icon={WarningCircle} tone="red" />
              <StatCard label="Terjual Hari Ini" value={d.sold_today} icon={TrendUp} tone="green" />
            </>
          ) : (
            <>
              <StatCard label="Total Stok Cabang" value={d.branch_total} icon={Storefront} />
              <StatCard label="Refill Diajukan" value={d.pending_refills} icon={ArrowsClockwise} tone="amber" />
              <StatCard label="Perlu Diterima" value={d.to_receive} icon={Truck} tone="blue" />
              <StatCard label="Terjual Hari Ini" value={d.sold_today} icon={TrendUp} tone="green" />
            </>
          )}
        </div>
      )}
    </div>
  );
}
