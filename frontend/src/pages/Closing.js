import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { PageHeader } from "@/components/ui-kit";
import { MagnifyingGlass, ClipboardText } from "@phosphor-icons/react";
import { toast } from "sonner";

export default function Closing() {
  const [products, setProducts] = useState([]);
  const [stock, setStock] = useState({});
  const [closing, setClosing] = useState({});
  const [q, setQ] = useState("");
  const [history, setHistory] = useState([]);
  const [tab, setTab] = useState("input");
  const [me, setMe] = useState(null);

  useEffect(() => {
    api.get("/auth/me").then((r) => {
      setMe(r.data);
      api.get(`/branch-stock/${r.data.branch_id}`).then((s) => {
        const m = {}; s.data.forEach((x) => (m[x.product_id] = x.qty)); setStock(m);
      });
    });
    api.get("/products").then((r) => setProducts(r.data));
    loadHistory();
  }, []);

  const loadHistory = () => api.get("/closings").then((r) => setHistory(r.data));

  const submit = async () => {
    const items = Object.entries(closing).filter(([, v]) => v !== "" && v != null).map(([product_id, v]) => ({ product_id, closing_qty: Number(v) }));
    if (items.length === 0) return toast.error("Isi minimal 1 sisa stok");
    try {
      const r = await api.post("/closings", { items });
      toast.success(`Closing tersimpan. Total terjual: ${r.data.total_sold}`);
      setClosing({}); loadHistory(); setTab("history");
    } catch (e) { toast.error(apiErr(e)); }
  };

  const filtered = products.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));

  return (
    <div>
      <PageHeader title="Closing Harian" subtitle="Lapor sisa stok real tiap SKU. Terjual = stok awal + refill − sisa stok akhir." />
      <div className="flex gap-2 mb-4">
        <button onClick={() => setTab("input")} data-testid="tab-input" className={`h-9 px-4 rounded-md text-sm font-semibold transition-colors ${tab === "input" ? "bg-primary text-white" : "bg-white border border-border text-slate-600 hover:bg-slate-50"}`}>Input Closing</button>
        <button onClick={() => setTab("history")} data-testid="tab-history" className={`h-9 px-4 rounded-md text-sm font-semibold transition-colors ${tab === "history" ? "bg-primary text-white" : "bg-white border border-border text-slate-600 hover:bg-slate-50"}`}>Riwayat</button>
      </div>

      {tab === "input" ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="relative flex-1 max-w-sm">
              <MagnifyingGlass size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari produk..." className="w-full h-10 pl-10 pr-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
            </div>
            <button data-testid="submit-closing-btn" onClick={submit} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(221,83%,45%)] transition-colors">Simpan Closing</button>
          </div>
          <div className="bg-white border border-border rounded-md overflow-hidden max-h-[65vh] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-slate-500 text-xs uppercase tracking-wider sticky top-0">
                <tr><th className="text-left px-4 py-3">Produk</th><th className="text-right px-4 py-3 w-28">Stok Sistem</th><th className="text-right px-4 py-3 w-32">Sisa Real</th><th className="text-right px-4 py-3 w-24">Terjual</th></tr>
              </thead>
              <tbody>
                {filtered.map((p) => {
                  const sys = stock[p.id] || 0;
                  const c = closing[p.id];
                  const sold = c !== "" && c != null ? sys - Number(c) : null;
                  return (
                    <tr key={p.id} className="border-t border-border hover:bg-slate-50 transition-colors">
                      <td className="px-4 py-2 font-medium">{p.name}</td>
                      <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">{sys}</td>
                      <td className="px-4 py-2 text-right"><input data-testid={`closing-qty-${p.id}`} type="number" min="0" value={c ?? ""} onChange={(e) => setClosing({ ...closing, [p.id]: e.target.value })} className="w-24 h-8 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></td>
                      <td className={`px-4 py-2 text-right font-head font-bold tabular-nums ${sold > 0 ? "text-green-700" : sold < 0 ? "text-red-600" : "text-muted-foreground"}`}>{sold ?? "-"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="space-y-3">
          {history.map((c) => (
            <div key={c.id} className="bg-white border border-border rounded-md p-5" data-testid={`closing-${c.id}`}>
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-3">
                  <span className="h-10 w-10 rounded-md bg-green-50 text-green-700 flex items-center justify-center"><ClipboardText size={20} weight="bold" /></span>
                  <div><div className="font-semibold">{c.date} {c.branch_name ? `• ${c.branch_name}` : ""}</div><div className="text-xs text-muted-foreground">{c.items.length} SKU dilaporkan</div></div>
                </div>
                <div className="text-right"><div className="text-xs uppercase tracking-wider text-muted-foreground">Total Terjual</div><div className="font-head text-2xl font-extrabold text-green-700">{c.total_sold}</div></div>
              </div>
              <div className="mt-3 grid sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                {c.items.map((it, i) => (
                  <div key={i} className="text-xs bg-slate-50 rounded px-2 py-1.5 flex justify-between"><span>{it.name}</span><span className="tabular-nums text-muted-foreground">awal {it.opening} +{it.refilled} → {it.closing} = <b className="text-green-700">{it.sold}</b></span></div>
                ))}
              </div>
            </div>
          ))}
          {history.length === 0 && <div className="text-center text-muted-foreground py-16 bg-white border border-border rounded-md">Belum ada riwayat closing.</div>}
        </div>
      )}
    </div>
  );
}
