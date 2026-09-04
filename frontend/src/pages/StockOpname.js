import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { PageHeader, rp } from "@/components/ui-kit";
import { toast } from "sonner";

export default function StockOpname() {
  const [products, setProducts] = useState([]);
  const [stock, setStock] = useState({});
  const [slopVals, setSlopVals] = useState({});
  const [bksVals, setBksVals] = useState({});
  const [q, setQ] = useState("");
  const [priceFilter, setPriceFilter] = useState("");
  const [saving, setSaving] = useState(false);
  const [logs, setLogs] = useState([]);

  const load = async () => {
    const [p, w, l] = await Promise.all([api.get("/products"), api.get("/warehouse/stock"), api.get("/warehouse/opname/logs")]);
    setProducts(p.data);
    const m = {}; w.data.forEach((x) => (m[x.product_id] = x.qty));
    setStock(m); setSlopVals({}); setBksVals({}); setLogs(l.data);
  };
  useEffect(() => { load(); }, []);

  const rows = products
    .filter((p) => p.name.toLowerCase().includes(q.toLowerCase()) && (priceFilter === "" || (p.price || 0) === Number(priceFilter)))
    .sort((a, b) => a.name.localeCompare(b.name));

  const isTouched = (id) => (slopVals[id] !== "" && slopVals[id] != null) || (bksVals[id] !== "" && bksVals[id] != null);
  const computeQty = (id) => (Number(slopVals[id]) || 0) * 10 + (Number(bksVals[id]) || 0);

  const save = async () => {
    const items = rows.filter((p) => isTouched(p.id)).map((p) => ({ product_id: p.id, qty: computeQty(p.id) }));
    if (items.length === 0) return toast.error("Belum ada perubahan qty");
    setSaving(true);
    try { await api.post("/warehouse/opname", { items }); toast.success(`Stok gudang disesuaikan (${items.length} SKU)`); load(); }
    catch (e) { toast.error(apiErr(e)); } finally { setSaving(false); }
  };

  return (
    <div>
      <PageHeader title="Penyesuaian Stok Gudang" subtitle="Stock opname: isi jumlah fisik dalam Slop + Bks. Total = (Qty Slop × 10) + Qty Bks." action={
        <button data-testid="save-opname-btn" onClick={save} disabled={saving} className="h-10 px-4 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors disabled:opacity-60">{saving ? "Menyimpan..." : "Simpan Penyesuaian"}</button>
      } />
      <div className="flex flex-wrap gap-2 mb-4">
        <input data-testid="opname-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari produk..." className="flex-1 min-w-[160px] h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
        <select data-testid="opname-price-filter" value={priceFilter} onChange={(e) => setPriceFilter(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-white focus:ring-2 focus:ring-primary focus:outline-none">
          <option value="">Semua Harga</option>
          {[...new Set(products.map((p) => p.price || 0))].sort((a, b) => a - b).map((pr) => <option key={pr} value={pr}>{rp(pr)}</option>)}
        </select>
      </div>
      <div className="bg-white border border-border rounded-md max-h-[65vh] overflow-y-auto">
        <div className="hidden sm:flex items-center gap-2 px-3 py-2 bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider sticky top-0 font-semibold z-10"><span className="flex-1">Produk</span><span className="w-14 text-right">Sistem</span><span className="w-20 text-right">Qty Slop</span><span className="w-20 text-right">Qty Bks</span><span className="w-16 text-right">Total</span></div>
        {rows.map((p) => {
          const cur = stock[p.id] ?? 0;
          const touched = isTouched(p.id);
          const total = computeQty(p.id);
          const changed = touched && total !== cur;
          return (
            <div key={p.id} className={`flex flex-col sm:flex-row sm:items-center gap-2 px-3 py-3 border-t border-border ${changed ? "bg-amber-50" : ""}`}>
              <div className="flex-1 min-w-0"><div className="font-medium break-normal">{p.name}</div><div className="text-xs text-muted-foreground">{rp(p.price)}</div></div>
              <div className="grid grid-cols-4 sm:flex sm:items-center gap-2">
                <div className="flex flex-col sm:block">
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground sm:hidden mb-1">Sistem</span>
                  <div className={`h-9 flex items-center sm:justify-end sm:w-14 tabular-nums ${cur < 0 ? "text-red-600 font-bold" : "text-muted-foreground"}`}>{cur}</div>
                </div>
                <div className="flex flex-col sm:block">
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground sm:hidden mb-1">Qty Slop</span>
                  <input data-testid={`opname-slop-${p.id}`} type="number" value={slopVals[p.id] ?? ""} placeholder="0" onChange={(e) => setSlopVals({ ...slopVals, [p.id]: e.target.value })} className="w-full sm:w-20 h-9 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
                </div>
                <div className="flex flex-col sm:block">
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground sm:hidden mb-1">Qty Bks</span>
                  <input data-testid={`opname-bks-${p.id}`} type="number" value={bksVals[p.id] ?? ""} placeholder="0" onChange={(e) => setBksVals({ ...bksVals, [p.id]: e.target.value })} className="w-full sm:w-20 h-9 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
                </div>
                <div className="flex flex-col sm:block">
                  <span className="text-[10px] uppercase tracking-wider text-muted-foreground sm:hidden mb-1">Total</span>
                  <div className={`h-9 flex items-center justify-end sm:w-16 tabular-nums font-semibold ${touched ? "text-primary" : "text-muted-foreground"}`}>{touched ? total : "-"}</div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <h2 className="font-head text-lg font-bold mt-8 mb-3">Riwayat Penyesuaian Stok</h2>
      <div className="space-y-3">
        {logs.length === 0 && <div className="text-center text-muted-foreground py-10 bg-white border border-border rounded-md">Belum ada riwayat penyesuaian.</div>}
        {logs.map((lg) => (
          <div key={lg.id} className="bg-white border border-border rounded-md p-4" data-testid={`opname-log-${lg.id}`}>
            <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
              <div className="text-sm font-semibold">oleh {lg.by} <span className="text-xs font-normal text-muted-foreground">({lg.role === "owner" ? "Owner" : "Admin Gudang"})</span></div>
              <div className="text-xs text-muted-foreground">{new Date(lg.at).toLocaleString("id-ID")}</div>
            </div>
            <div className="flex flex-wrap gap-2">
              {lg.items.map((it, i) => (
                <span key={i} className="text-xs bg-slate-100 rounded px-2 py-1">
                  {it.name}: <b className="tabular-nums">{it.old} → {it.new}</b>
                  <span className={`ml-1 tabular-nums ${it.delta >= 0 ? "text-green-700" : "text-red-600"}`}>({it.delta >= 0 ? "+" : ""}{it.delta})</span>
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
