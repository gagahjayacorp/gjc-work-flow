import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api, { apiErr } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { PageHeader, StatCard, rp } from "@/components/ui-kit";
import { Package, Warehouse, ArrowsClockwise, Truck, TrendUp, Storefront, WarningCircle, Money, CheckCircle, Scales, UploadSimple } from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

export default function Dashboard() {
  const { role, isOwner, user } = useAuth();
  const nav = useNavigate();
  const [d, setD] = useState(null);
  const [impOpen, setImpOpen] = useState(false);
  const [file, setFile] = useState(null);
  const [importing, setImporting] = useState(false);
  const load = () => api.get("/dashboard").then((r) => setD(r.data));
  useEffect(() => { load(); }, []);

  const doImport = async () => {
    if (!file) return toast.error("Pilih file Excel/CSV dulu");
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await api.post("/products/import", fd, { headers: { "Content-Type": "multipart/form-data" } });
      toast.success(`Import selesai: ${r.data.created} SKU baru, ${r.data.updated} diperbarui, ${r.data.skipped} dilewati`);
      setImpOpen(false); setFile(null); load();
    } catch (e) { toast.error(apiErr(e)); } finally { setImporting(false); }
  };

  return (
    <div>
      <PageHeader title={`Halo, ${user?.name?.split(" ").slice(-1)[0] || ""}`} subtitle={role === "branch_staff" ? `Ringkasan aktivitas ${user?.branch_name}.` : "Ringkasan pergerakan barang & profit seluruh cabang."}
        action={isOwner && <button data-testid="import-sku-btn" onClick={() => setImpOpen(true)} className="h-10 px-4 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(221,83%,45%)] transition-colors"><UploadSimple size={18} weight="bold" /> Import SKU</button>} />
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
                {isOwner && <StatCard label="Terjual Hari Ini" value={d.sold_today} icon={TrendUp} tone="green" />}
                {isOwner && <StatCard label="Omzet Hari Ini" value={rp(d.omzet_today)} icon={Money} tone="green" />}
                {isOwner && <StatCard label="Profit Hari Ini" value={rp(d.profit_today)} icon={TrendUp} tone="green" />}
                {isOwner && <StatCard label="Selisih Uang Hari Ini" value={rp(d.selisih_today)} icon={Scales} tone={(d.selisih_today || 0) === 0 ? "default" : "amber"} />}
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
                      {isOwner && <th className="text-right px-4 py-3">Profit</th>}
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
            </>
          )}
        </>
      )}

      <Dialog open={impOpen} onOpenChange={setImpOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Import SKU dari Excel / CSV</DialogTitle></DialogHeader>
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">Upload file dengan kolom: <b>Nama Produk</b>, <b>Harga Jual</b>, <b>Kategori</b>. SKU yang sudah ada akan diperbarui, yang baru ditambahkan. Data langsung tersinkron ke semua form.</p>
            <input data-testid="import-file-input" type="file" accept=".csv,.xlsx,.xls" onChange={(e) => setFile(e.target.files?.[0] || null)} className="w-full text-sm border border-input rounded-md p-2 file:mr-3 file:rounded file:border-0 file:bg-primary file:text-white file:px-3 file:py-1.5 file:font-medium" />
            <a href="data:text/csv;charset=utf-8,Nama Produk,Harga Jual,Kategori%0AContoh Produk A,5000,Minuman%0AContoh Produk B,12000,Makanan" download="template_sku.csv" className="text-primary text-xs hover:underline inline-block">Unduh template CSV</a>
          </div>
          <DialogFooter><button data-testid="import-submit-btn" onClick={doImport} disabled={importing} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(221,83%,45%)] transition-colors disabled:opacity-60">{importing ? "Mengimport..." : "Import Sekarang"}</button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
