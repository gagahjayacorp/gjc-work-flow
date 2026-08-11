import { useEffect, useState } from "react";
import api, { apiErr } from "@/lib/api";
import { PageHeader, rp } from "@/components/ui-kit";
import { MagnifyingGlass, ClipboardText } from "@phosphor-icons/react";
import { toast } from "sonner";

export default function Closing() {
  const [products, setProducts] = useState([]);
  const [stock, setStock] = useState({});
  const [closing, setClosing] = useState({});
  const [q, setQ] = useState("");
  const [priceFilter, setPriceFilter] = useState("");
  const [operational, setOperational] = useState("");
  const [cash, setCash] = useState("");
  const [qris, setQris] = useState("");
  const [bundle25, setBundle25] = useState("");
  const [bundle29, setBundle29] = useState("");
  const [partai, setPartai] = useState("");
  const [history, setHistory] = useState([]);
  const [tab, setTab] = useState("input");
  const [alreadyClosed, setAlreadyClosed] = useState(false);

  useEffect(() => {
    api.get("/auth/me").then((r) => {
      api.get(`/branch-stock/${r.data.branch_id}`).then((s) => {
        const m = {}; s.data.forEach((x) => (m[x.product_id] = x.qty)); setStock(m);
      });
    });
    api.get("/products").then((r) => setProducts(r.data));
    api.get("/closings/my-status").then((r) => setAlreadyClosed(r.data.done));
    loadHistory();
  }, []);

  const loadHistory = () => api.get("/closings").then((r) => setHistory(r.data));

  const priceOf = (id) => products.find((p) => p.id === id)?.price || 0;

  const rows = products
    .filter((p) => p.name.toLowerCase().includes(q.toLowerCase())
      && (priceFilter === "" || (p.price || 0) === Number(priceFilter)))
    .sort((a, b) => a.name.localeCompare(b.name));

  const totals = Object.entries(closing).reduce((acc, [id, v]) => {
    if (v === "" || v == null) return acc;
    const sold = (stock[id] || 0) - Number(v);
    acc.sold += sold; acc.omzet += sold * priceOf(id); acc.count += 1;
    return acc;
  }, { sold: 0, omzet: 0, count: 0 });
  const totalDiscount = (Number(bundle25) || 0) * 1000 + (Number(bundle29) || 0) * 2000 + (Number(partai) || 0);
  const profit = totals.omzet - totalDiscount - (Number(operational) || 0);
  const moneyIn = (Number(cash) || 0) + (Number(qris) || 0) + totalDiscount + (Number(operational) || 0);
  const selisih = moneyIn - totals.omzet;

  const submit = async () => {
    if (alreadyClosed) return toast.error("Anda sudah melakukan closing untuk hari ini");
    const items = Object.entries(closing).filter(([, v]) => v !== "" && v != null).map(([product_id, v]) => ({ product_id, closing_qty: Number(v) }));
    if (items.length === 0) return toast.error("Isi minimal 1 sisa stok");
    if (cash === "" || qris === "" || operational === "") return toast.error("Total Cash, QRIS & Biaya Operasional wajib diisi (isi 0 jika tidak ada)");
    try {
      const r = await api.post("/closings", { items, total_cash: Number(cash) || 0, total_qris: Number(qris) || 0, bundling_25: Number(bundle25) || 0, bundling_29: Number(bundle29) || 0, diskon_partai: Number(partai) || 0, operational_cost: Number(operational) || 0 });
      toast.success(`Closing tersimpan. Profit: ${rp(r.data.profit)} • Selisih: ${rp(r.data.selisih)}`);
      setAlreadyClosed(true);
      setClosing({}); setBundle25(""); setBundle29(""); setPartai(""); setOperational(""); setCash(""); setQris(""); loadHistory(); setTab("history");
    } catch (e) { toast.error(apiErr(e)); }
  };

  return (
    <div>
      <PageHeader title="Closing Harian" subtitle="Input sisa stok fisik tiap SKU. Terjual & profit dihitung otomatis." />
      <div className="flex gap-2 mb-4">
        <button onClick={() => setTab("input")} data-testid="tab-input" className={`h-9 px-4 rounded-md text-sm font-semibold transition-colors ${tab === "input" ? "bg-primary text-white" : "bg-white border border-border text-slate-600 hover:bg-slate-50"}`}>Input Closing</button>
        <button onClick={() => setTab("history")} data-testid="tab-history" className={`h-9 px-4 rounded-md text-sm font-semibold transition-colors ${tab === "history" ? "bg-primary text-white" : "bg-white border border-border text-slate-600 hover:bg-slate-50"}`}>Riwayat</button>
      </div>

      {tab === "input" ? (
        <>
          <div className="flex flex-wrap gap-3 mb-4">
            <div className="relative flex-1 max-w-sm min-w-[180px]">
              <MagnifyingGlass size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input data-testid="closing-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari produk..." className="w-full h-10 pl-10 pr-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
            </div>
            <select data-testid="closing-price-filter" value={priceFilter} onChange={(e) => setPriceFilter(e.target.value)} className="h-10 px-3 rounded-md border border-input bg-white focus:ring-2 focus:ring-primary focus:outline-none">
              <option value="">Semua Harga</option>
              {[...new Set(products.map((p) => p.price || 0))].sort((a, b) => a - b).map((pr) => <option key={pr} value={pr}>{rp(pr)}</option>)}
            </select>
          </div>

          <div className="bg-white border border-border rounded-md max-h-[55vh] overflow-y-auto">
            <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider sticky top-0 font-semibold z-10"><span className="flex-1">Produk (Sistem · Terjual)</span><span className="w-20 text-right">Sisa Fisik</span></div>
            {rows.map((p) => {
              const sys = stock[p.id] || 0;
              const c = closing[p.id];
              const has = c !== "" && c != null;
              const sold = has ? sys - Number(c) : null;
              return (
                <div key={p.id} className="flex items-center gap-2 px-3 py-2 border-t border-border hover:bg-slate-50 transition-colors">
                  <div className="flex-1 min-w-0">
                    <div className="font-medium leading-tight break-words">{p.name}</div>
                    <div className="text-xs text-muted-foreground">{rp(p.price)} · Sistem {sys} · Terjual <span className={sold > 0 ? "text-green-700 font-semibold" : sold < 0 ? "text-red-600 font-semibold" : ""}>{sold ?? "-"}</span></div>
                  </div>
                  <input data-testid={`closing-qty-${p.id}`} type="number" min="0" inputMode="numeric" value={c ?? ""} onChange={(e) => setClosing({ ...closing, [p.id]: e.target.value })} className="w-20 shrink-0 h-9 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
                </div>
              );
            })}
          </div>

          <div className="mt-4 grid md:grid-cols-2 gap-4">
            <div className="bg-white border border-border rounded-md p-4 space-y-3">
              <h3 className="font-head font-bold text-sm">Setoran Uang & Diskon</h3>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="text-sm font-medium">Total Cash (Rp)</label><input data-testid="total-cash-input" type="number" min="0" value={cash} onChange={(e) => setCash(e.target.value)} placeholder="0" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
                <div><label className="text-sm font-medium">Total QRIS (Rp)</label><input data-testid="total-qris-input" type="number" min="0" value={qris} onChange={(e) => setQris(e.target.value)} placeholder="0" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
                <div><label className="text-sm font-medium">Bundling 15k (jml paket)</label><input data-testid="bundling-25-input" type="number" min="0" value={bundle25} onChange={(e) => setBundle25(e.target.value)} placeholder="0" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
                <div><label className="text-sm font-medium">Bundling 28k (jml paket)</label><input data-testid="bundling-29-input" type="number" min="0" value={bundle29} onChange={(e) => setBundle29(e.target.value)} placeholder="0" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
                <div><label className="text-sm font-medium">Diskon Partai (Rp)</label><input data-testid="diskon-partai-input" type="number" min="0" value={partai} onChange={(e) => setPartai(e.target.value)} placeholder="0" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
                <div><label className="text-sm font-medium">Biaya Operasional (Rp)</label><input data-testid="operational-input" type="number" min="0" value={operational} onChange={(e) => setOperational(e.target.value)} placeholder="0" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
              </div>
              <div className="text-xs text-muted-foreground bg-slate-50 rounded px-3 py-2" data-testid="total-diskon">Total Diskon: <b className="text-slate-900">{rp(totalDiscount)}</b> <span className="text-[11px]">= Bundling 15k {rp((Number(bundle25) || 0) * 1000)} + Bundling 28k {rp((Number(bundle29) || 0) * 2000)} + Partai {rp(Number(partai) || 0)}</span></div>
            </div>
            <div className="bg-primary text-white rounded-md p-5 flex flex-col justify-between">
              <div>
                <div className="text-white/70 text-xs uppercase tracking-wider">Total Barang Terjual (qty)</div>
                <div className="font-head text-4xl font-extrabold" data-testid="closing-total-terjual">{totals.sold}</div>
                <div className="mt-3"><span className="text-white/70 text-xs uppercase tracking-wider">Omzet Hari Berjalan</span><div className="font-head text-2xl font-extrabold" data-testid="closing-omzet">{rp(totals.omzet)}</div></div>
                <div className="text-white/70 text-xs mt-2">Rincian profit &amp; selisih hanya bisa dilihat Owner.</div>
              </div>
              <div className="mt-4 pt-4 border-t border-white/20">
                {alreadyClosed && <div data-testid="already-closed-msg" className="text-sm font-medium text-white bg-white/15 rounded-md px-3 py-2 mb-3">Anda sudah melakukan closing untuk hari ini</div>}
                <div className="flex justify-end">
                  <button data-testid="submit-closing-btn" onClick={submit} disabled={alreadyClosed} className="h-11 px-5 rounded-md bg-white text-primary font-bold hover:bg-white/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed">{alreadyClosed ? "Sudah Closing Hari Ini" : "Kirim Closing"}</button>
                </div>
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-3">
          <div className="text-sm text-muted-foreground bg-blue-50 border border-blue-100 rounded-md px-4 py-3">Sebagai staff cabang, kamu hanya bisa melihat daftar tanggal closing yang sudah terkirim. Detail keuangan &amp; profit hanya bisa dilihat Owner.</div>
          {history.map((c) => (
            <div key={c.id} className="bg-white border border-border rounded-md p-4 flex items-center justify-between" data-testid={`closing-${c.id}`}>
              <div className="flex items-center gap-3">
                <span className="h-10 w-10 rounded-md bg-green-50 text-green-700 flex items-center justify-center"><ClipboardText size={20} weight="bold" /></span>
                <div><div className="font-semibold">{c.date}</div><div className="text-xs text-muted-foreground">{c.sku_count} SKU dilaporkan • oleh {c.created_by}</div></div>
              </div>
              <span className="inline-flex px-2.5 py-1 rounded-full text-xs font-semibold bg-green-100 text-green-800">Terkirim</span>
            </div>
          ))}
          {history.length === 0 && <div className="text-center text-muted-foreground py-16 bg-white border border-border rounded-md">Belum ada riwayat closing.</div>}
        </div>
      )}
    </div>
  );
}
