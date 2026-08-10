import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { PageHeader, rp } from "@/components/ui-kit";
import { toast } from "sonner";

export default function StockOpname() {
  const [products, setProducts] = useState([]);
  const [stock, setStock] = useState({});
  const [vals, setVals] = useState({});
  const [q, setQ] = useState("");
  const [priceFilter, setPriceFilter] = useState("");
  const [saving, setSaving] = useState(false);
  const [logs, setLogs] = useState([]);

  const load = async () => {
    const [p, w, l] = await Promise.all([api.get("/products"), api.get("/warehouse/stock"), api.get("/warehouse/opname/logs")]);
    setProducts(p.data);
    const m = {}; w.data.forEach((x) => (m[x.product_id] = x.qty));
    setStock(m); setVals({}); setLogs(l.data);
  };
  useEffect(() => { load(); }, []);

  const rows = products
    .filter((p) => p.name.toLowerCase().includes(q.toLowerCase()) && (priceFilter === "" || (p.price || 0) === Number(priceFilter)))
    .sort((a, b) => a.name.localeCompare(b.name));

  const save = async () => {
    const items = Object.entries(vals).filter(([, v]) => v !== "" && v != null).map(([product_id, v]) => ({ product_id, qty: Number(v) }));
    if (items.length === 0) return toast.error("Belum ada perubahan qty");
    setSaving(true);
    try { await api.post("/warehouse/opname", { items }); toast.success(`Stok gudang disesuaikan (${items.length} SKU)`); load(); }
    catch (e) { toast.error(apiErr(e)); } finally { setSaving(false); }
  };

  return (
    <div>
      <PageHeader title="Penyesuaian Stok Gudang" subtitle="Stock opname: setel ulang qty stok gudang pusat bila ada selisih fisik (mis. angka minus)." action={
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
        <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider sticky top-0 font-semibold z-10"><span className="flex-1">Produk</span><span className="w-16 text-right">Sistem</span><span className="w-24 text-right">Qty Fisik</span></div>
        {rows.map((p) => {
          const cur = stock[p.id] ?? 0;
          const v = vals[p.id];
          const changed = v !== "" && v != null && Number(v) !== cur;
          return (
            <div key={p.id} className={`flex items-center gap-2 px-3 py-2 border-t border-border ${changed ? "bg-amber-50" : ""}`}>
              <div className="flex-1 min-w-0"><div className="font-medium break-words">{p.name}</div><div className="text-xs text-muted-foreground">{rp(p.price)}</div></div>
              <div className={`w-16 text-right tabular-nums ${cur < 0 ? "text-red-600 font-bold" : "text-muted-foreground"}`}>{cur}</div>
              <input data-testid={`opname-qty-${p.id}`} type="number" value={v ?? ""} placeholder={String(cur)} onChange={(e) => setVals({ ...vals, [p.id]: e.target.value })} className="w-24 shrink-0 h-9 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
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
