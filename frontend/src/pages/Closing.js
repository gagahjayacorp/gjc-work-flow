import { useEffect, useState, useRef } from "react";
import api, { apiErr } from "@/lib/api";
import { PageHeader, rp, MoneyInput } from "@/components/ui-kit";
import { MagnifyingGlass, ClipboardText, Trash } from "@phosphor-icons/react";
import { toast } from "sonner";
import { OperationalRows } from "@/components/OperationalRows";
import { findUnloadedProducts, scrollToInput } from "@/lib/productCheck";
import { AlertDialog, AlertDialogTrigger, AlertDialogContent, AlertDialogHeader, AlertDialogFooter, AlertDialogTitle, AlertDialogDescription, AlertDialogAction, AlertDialogCancel } from "@/components/ui/alert-dialog";

export default function Closing() {
  const [products, setProducts] = useState([]);
  const [showMissing, setShowMissing] = useState(false);
  const [listError, setListError] = useState("");
  const [stock, setStock] = useState({});
  const [basis, setBasis] = useState({});
  const [closing, setClosing] = useState({});
  const [q, setQ] = useState("");
  const [priceFilter, setPriceFilter] = useState("");
  const [operational, setOperational] = useState("");
  const [opItems, setOpItems] = useState([{ amount: "", note: "" }]);
  const [cash, setCash] = useState("");
  const [qris, setQris] = useState("");
  const [bundle25, setBundle25] = useState("");
  const [bundle29, setBundle29] = useState("");
  const [partai, setPartai] = useState("");
  const [history, setHistory] = useState([]);
  const [tab, setTab] = useState("input");
  const [alreadyClosed, setAlreadyClosed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [draftKey, setDraftKey] = useState(null);
  const loadedRef = useRef(false);

  useEffect(() => {
    api.get("/auth/me").then((r) => {
      localStorage.removeItem(`closing_draft_${r.data.id}`);
      const key = `closing_draft_${r.data.id}_${r.data.branch_id || "none"}`;
      api.get(`/closings/running`).then((s) => {
        const bm = {}; const m = {};
        Object.entries(s.data).forEach(([pid, v]) => { bm[pid] = v; m[pid] = v.running; });
        setBasis(bm); setStock(m);
      });
      try {
        const raw = localStorage.getItem(key);
        if (raw) {
          const d = JSON.parse(raw);
          if (d.closing) setClosing(d.closing);
          if (d.cash != null) setCash(d.cash);
          if (d.qris != null) setQris(d.qris);
          if (d.bundle25 != null) setBundle25(d.bundle25);
          if (d.bundle29 != null) setBundle29(d.bundle29);
          if (d.partai != null) setPartai(d.partai);
          if (d.operational != null) setOperational(d.operational);
          if (Array.isArray(d.opItems) && d.opItems.length) setOpItems(d.opItems);
        }
      } catch (e) { /* ignore corrupt draft */ }
      loadedRef.current = true;
      setDraftKey(key);
    });
    api.get("/products").then((r) => setProducts(r.data)).catch(() => setListError("Daftar produk gagal dimuat (koneksi terputus atau sesi habis). Refresh halaman sebelum submit closing. Isian Anda tersimpan otomatis."));
    api.get("/closings/my-status").then((r) => setAlreadyClosed(r.data.done));
    loadHistory();
  }, []);

  // Auto-save draft to localStorage
  useEffect(() => {
    if (!draftKey || !loadedRef.current) return;
    const opHasData = opItems.some((r) => (r.amount !== "" && r.amount != null) || (r.note || ""));
    const hasData = Object.values(closing).some((v) => v !== "" && v != null) || cash || qris || bundle25 || bundle29 || partai || opHasData;
    if (hasData) localStorage.setItem(draftKey, JSON.stringify({ closing, cash, qris, bundle25, bundle29, partai, opItems }));
    else localStorage.removeItem(draftKey);
  }, [closing, cash, qris, bundle25, bundle29, partai, opItems, draftKey]);

  const clearForm = () => {
    setClosing({}); setCash(""); setQris(""); setBundle25(""); setBundle29(""); setPartai(""); setOperational(""); setOpItems([{ amount: "", note: "" }]);
    if (draftKey) localStorage.removeItem(draftKey);
    toast.success("Form dibersihkan");
  };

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
  const totalOperational = opItems.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const profit = totals.omzet - totalDiscount - totalOperational;
  const moneyIn = (Number(cash) || 0) + (Number(qris) || 0) + totalDiscount + totalOperational;
  const selisih = moneyIn - totals.omzet;

  const submit = async () => {
    if (alreadyClosed) return toast.error("Anda sudah melakukan closing untuk hari ini");
    if (submitting) return;
    if (listError) return toast.error(listError);
    const missing = [...products].sort((a, b) => a.name.localeCompare(b.name)).filter((p) => closing[p.id] === "" || closing[p.id] == null);
    if (missing.length > 0) {
      setShowMissing(true); setQ(""); setPriceFilter("");
      scrollToInput(`closing-qty-${missing[0].id}`);
      return toast.error(`Masih ada ${missing.length} item yang belum diisi. Isi semua sisa stok (isi 0 jika habis) sebelum submit.`);
    }
    if (cash === "" || qris === "") return toast.error("Total Cash & QRIS wajib diisi (isi 0 jika tidak ada)");
    setSubmitting(true);
    try {
      const unloaded = await findUnloadedProducts(products.map((p) => p.id));
      if (unloaded.length > 0) {
        const msg = `Ada ${unloaded.length} produk aktif yang belum tampil di form (${unloaded.slice(0, 3).map((p) => p.name).join(", ")}${unloaded.length > 3 ? ", ..." : ""}). Refresh halaman lalu isi produk tersebut. Isian Anda tersimpan otomatis.`;
        setListError(msg); setSubmitting(false);
        return toast.error(msg);
      }
    } catch (e) {
      setSubmitting(false);
      return toast.error("Tidak bisa memeriksa daftar produk (koneksi terputus atau sesi habis). Refresh halaman lalu coba lagi.");
    }
    const items = products.map((p) => ({ product_id: p.id, closing_qty: Number(closing[p.id]) }));
    try {
      const operational_items = opItems.map((r) => ({ amount: Number(r.amount) || 0, note: (r.note || "").trim() }));
      const r = await api.post("/closings", { items, total_cash: Number(cash) || 0, total_qris: Number(qris) || 0, bundling_25: Number(bundle25) || 0, bundling_29: Number(bundle29) || 0, diskon_partai: Number(partai) || 0, operational_cost: totalOperational, operational_items });
      const sel = Math.round(Number(r.data.selisih) || 0);
      const selTxt = `Rp${sel > 0 ? "+" : ""}${sel.toLocaleString("id-ID")}`;
      if (Math.abs(sel) <= 15000) toast.success(`Closing Tersimpan. Selisih: ${selTxt}`);
      else toast.warning(`Closing Tersimpan. Selisih: ${selTxt}. Silahkan Konfirmasi ke Owner`, { duration: 10000 });
      setAlreadyClosed(true);
      if (draftKey) localStorage.removeItem(draftKey);
      setClosing({}); setBundle25(""); setBundle29(""); setPartai(""); setOperational(""); setOpItems([{ amount: "", note: "" }]); setCash(""); setQris(""); loadHistory(); setTab("history");
    } catch (e) { if (e?.response?.status === 409) setListError(apiErr(e)); toast.error(apiErr(e)); } finally { setSubmitting(false); }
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
          {listError && (
            <div data-testid="closing-list-error" className="bg-red-50 border border-red-200 text-red-700 rounded-md px-4 py-3 mb-4 text-sm flex flex-wrap items-center gap-3">
              <span className="flex-1 min-w-[200px]">{listError}</span>
              <button data-testid="closing-reload-btn" onClick={() => window.location.reload()} className="h-9 px-4 rounded-md bg-red-600 text-white font-semibold hover:bg-red-700 transition-colors">Refresh Halaman</button>
            </div>
          )}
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
            <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider sticky top-0 font-semibold z-10"><span className="flex-1">Produk (Awal · Restok · Refill · Transfer · Terjual)</span><span className="w-20 text-right">Sisa Fisik</span></div>
            {rows.map((p) => {
              const sys = stock[p.id] || 0;
              const b = basis[p.id] || { opening: 0, refilled: 0, restocked: 0, transferred: 0 };
              const c = closing[p.id];
              const has = c !== "" && c != null;
              const sold = has ? sys - Number(c) : null;
              return (
                <div key={p.id} className="flex items-center gap-2 px-3 py-2 border-t border-border hover:bg-slate-50 transition-colors">
                  <div className="flex-1 min-w-0">
                    <div className="font-medium leading-tight break-words">{p.name}</div>
                    <div className="text-xs text-muted-foreground">{rp(p.price)} · Awal {b.opening} · Restok {b.restocked} · Refill {b.refilled}{b.transferred ? <> · <span className="text-sky-700">Transfer -{b.transferred}</span></> : null} · Terjual <span className={sold > 0 ? "text-green-700 font-semibold" : sold < 0 ? "text-red-600 font-semibold" : ""}>{sold ?? "-"}</span></div>
                  </div>
                  <input data-testid={`closing-qty-${p.id}`} type="number" min="0" inputMode="numeric" value={c ?? ""} onChange={(e) => setClosing({ ...closing, [p.id]: e.target.value })} className={`w-20 shrink-0 h-9 px-2 text-right rounded border focus:ring-2 focus:ring-primary focus:outline-none ${showMissing && !has ? "border-red-500 bg-red-50" : "border-input"}`} />
                </div>
              );
            })}
          </div>

          <div className="mt-4 grid md:grid-cols-2 gap-4">
            <div className="bg-white border border-border rounded-md p-4 space-y-3">
              <h3 className="font-head font-bold text-sm">Setoran Uang & Diskon</h3>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="text-sm font-medium">Total Cash (Rp)</label><MoneyInput data-testid="total-cash-input" value={cash} onChange={setCash} placeholder="0" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
                <div><label className="text-sm font-medium">Total QRIS (Rp)</label><MoneyInput data-testid="total-qris-input" value={qris} onChange={setQris} placeholder="0" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
                <div><label className="text-sm font-medium">Bundling 25k (jml paket)</label><input data-testid="bundling-25-input" type="number" min="0" value={bundle25} onChange={(e) => setBundle25(e.target.value)} placeholder="0" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
                <div><label className="text-sm font-medium">Bundling 28k (jml paket)</label><input data-testid="bundling-29-input" type="number" min="0" value={bundle29} onChange={(e) => setBundle29(e.target.value)} placeholder="0" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
                <div><label className="text-sm font-medium">Diskon Partai (Rp)</label><MoneyInput data-testid="diskon-partai-input" value={partai} onChange={setPartai} placeholder="0" className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
              </div>
              <div className="pt-1">
                <label className="text-sm font-medium">Biaya Operasional</label>
                <p className="text-xs text-muted-foreground mb-2">Isi nominal & keterangan tiap pengeluaran; total dijumlahkan otomatis.</p>
                <OperationalRows items={opItems} onChange={setOpItems} />
                <div className="mt-2 text-sm font-semibold" data-testid="op-total">Total Operasional: {rp(totalOperational)}</div>
              </div>
            </div>
            <div className="bg-primary text-white rounded-md p-5 flex flex-col justify-between">
              <div className="text-white/80 text-sm">Lengkapi semua kolom di kiri, lalu kirim closing. Rincian hasil perhitungan (diskon, barang terjual, omzet, profit) hanya bisa dilihat Owner.</div>
              <div className="mt-4">
                {alreadyClosed && <div data-testid="already-closed-msg" className="text-sm font-medium text-white bg-white/15 rounded-md px-3 py-2 mb-3">Anda sudah melakukan closing untuk hari ini</div>}
                <div className="flex justify-end">
                  <button data-testid="submit-closing-btn" onClick={submit} disabled={alreadyClosed || submitting || !!listError} className="h-11 px-5 rounded-md bg-white text-primary font-bold hover:bg-white/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed">{alreadyClosed ? "Sudah Closing Hari Ini" : submitting ? "Menyimpan..." : "Kirim Closing"}</button>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 pt-4 border-t border-border flex items-center justify-between flex-wrap gap-3">
            <span className="text-xs text-muted-foreground">Data otomatis tersimpan sementara di perangkat ini agar tidak hilang saat refresh.</span>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <button data-testid="clear-draft-btn" className="h-9 px-3 rounded-md border border-red-200 text-red-600 text-sm font-medium flex items-center gap-1.5 hover:bg-red-50 transition-colors"><Trash size={15} weight="bold" /> Bersihkan Form</button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Bersihkan Form?</AlertDialogTitle>
                  <AlertDialogDescription>Apakah Anda yakin ingin menghapus semua data yang sudah diisi?</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel data-testid="clear-draft-cancel">Batal</AlertDialogCancel>
                  <AlertDialogAction data-testid="clear-draft-confirm" onClick={clearForm} className="bg-red-600 hover:bg-red-700">Ya, Hapus</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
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
