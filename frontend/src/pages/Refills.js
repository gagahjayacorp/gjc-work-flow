import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api, { apiErr } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { PageHeader, StatusBadge, rp } from "@/components/ui-kit";
import { Plus, ArrowsClockwise, CaretRight } from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

export default function Refills() {
  const { isWarehouse } = useAuth();
  const nav = useNavigate();
  const [list, setList] = useState([]);
  const [products, setProducts] = useState([]);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [qty, setQty] = useState({});
  const [search, setSearch] = useState("");
  const [priceFilter, setPriceFilter] = useState("");
  const [filter, setFilter] = useState("");
  const [whStock, setWhStock] = useState({});
  const [branches, setBranches] = useState([]);
  const [dateFilter, setDateFilter] = useState("");
  const [branchFilter, setBranchFilter] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = () => api.get("/refills", { params: filter ? { status: filter } : {} }).then((r) => setList(r.data));
  useEffect(() => { load(); }, [filter]);
  useEffect(() => {
    if (!isWarehouse) {
      api.get("/products").then((r) => setProducts(r.data));
      api.get("/warehouse/availability").then((r) => setWhStock(r.data));
    } else {
      api.get("/branches").then((r) => setBranches(r.data));
    }
  }, [isWarehouse]);

  const visibleList = list.filter((r) =>
    (!dateFilter || (r.created_at || "").slice(0, 10) === dateFilter) &&
    (!branchFilter || r.branch_id === branchFilter));

  const submit = async () => {
    if (submitting) return;
    const items = Object.entries(qty).filter(([, v]) => Number(v) > 0).map(([product_id, v]) => ({ product_id, requested_qty: Number(v) }));
    if (items.length === 0) return toast.error("Isi minimal 1 barang");
    setSubmitting(true);
    try {
      await api.post("/refills", { note, items });
      toast.success("Request refill diajukan ke gudang");
      setOpen(false); setNote(""); setQty({}); load();
    } catch (e) { toast.error(apiErr(e)); } finally { setSubmitting(false); }
  };

  const filteredProducts = products
    .filter((p) => p.name.toLowerCase().includes(search.toLowerCase())
      && (priceFilter === "" || (p.price || 0) === Number(priceFilter)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const filters = [["", "Semua"], ["pending", "Menunggu"], ["shipped", "Serah Terima"], ["disputed", "Perlu Adjust"], ["completed", "Selesai"]];

  return (
    <div>
      <PageHeader title="Refill / Serah Terima" subtitle={isWarehouse ? "Proses request refill dari cabang & serah terima barang." : "Ajukan refill barang dari gudang & terima barang."}
        action={!isWarehouse && <button data-testid="new-refill-btn" onClick={() => setOpen(true)} className="h-10 px-4 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(352,72%,38%)] transition-colors"><Plus size={18} weight="bold" /> Ajukan Refill</button>} />

      <div className="flex flex-wrap gap-2 mb-3">
        {filters.map(([v, l]) => (
          <button key={v} onClick={() => setFilter(v)} data-testid={`filter-${v || "all"}`} className={`h-9 px-3 rounded-md text-sm font-medium transition-colors ${filter === v ? "bg-primary text-white" : "bg-white border border-border text-slate-600 hover:bg-slate-50"}`}>{l}</button>
        ))}
      </div>

      <div className="flex flex-wrap gap-2 mb-4 items-center">
        <input type="date" data-testid="refill-date-filter" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} className="h-9 px-3 rounded-md border border-input bg-white text-sm focus:ring-2 focus:ring-primary focus:outline-none" />
        {isWarehouse && (
          <select data-testid="refill-branch-filter" value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)} className="h-9 px-3 rounded-md border border-input bg-white text-sm focus:ring-2 focus:ring-primary focus:outline-none">
            <option value="">Semua Cabang</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        )}
        {(dateFilter || branchFilter) && <button data-testid="refill-clear-filter" onClick={() => { setDateFilter(""); setBranchFilter(""); }} className="h-9 px-3 rounded-md text-sm text-primary font-medium hover:bg-slate-50">Reset</button>}
      </div>

      <div className="space-y-3">
        {visibleList.map((r) => (
          <button key={r.id} onClick={() => nav(`/refills/${r.id}`)} data-testid={`refill-${r.id}`} className="w-full text-left bg-white border border-border rounded-md p-4 hover:shadow-sm hover:-translate-y-[1px] transition-transform flex items-center gap-4">
            <span className="h-10 w-10 rounded-md bg-blue-50 text-primary flex items-center justify-center shrink-0"><ArrowsClockwise size={20} weight="bold" /></span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold">{r.branch_name}</span>
                <StatusBadge status={r.status} />
              </div>
              <div className="text-xs text-muted-foreground mt-0.5">{r.items.length} barang • diajukan {r.created_by} • {new Date(r.created_at).toLocaleString("id-ID")}</div>
            </div>
            <CaretRight size={18} className="text-muted-foreground shrink-0" />
          </button>
        ))}
        {list.length === 0 && <div className="text-center text-muted-foreground py-16 bg-white border border-border rounded-md">Belum ada request refill.</div>}
        {list.length > 0 && visibleList.length === 0 && <div className="text-center text-muted-foreground py-16 bg-white border border-border rounded-md">Tidak ada refill pada filter ini.</div>}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl w-[95vw] grid-cols-[minmax(0,1fr)]">
          <DialogHeader><DialogTitle>Ajukan Refill</DialogTitle></DialogHeader>
          <div><label className="text-sm font-medium">Catatan (opsional)</label><input value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari produk..." className="w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
          <select data-testid="refill-price-filter" value={priceFilter} onChange={(e) => setPriceFilter(e.target.value)} className="w-full h-10 px-3 rounded-md border border-input bg-white focus:ring-2 focus:ring-primary focus:outline-none">
            <option value="">Semua Harga</option>
            {[...new Set(products.map((p) => p.price || 0))].sort((a, b) => a - b).map((pr) => <option key={pr} value={pr}>{rp(pr)}</option>)}
          </select>
          <div className="max-h-72 overflow-y-auto border border-border rounded-md">
            <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider sticky top-0 font-semibold z-10"><span className="flex-1">Produk</span><span className="w-20 text-right">Qty Minta</span></div>
            {filteredProducts.map((p) => {
              const avail = whStock[p.id] ?? 0;
              return (
                <div key={p.id} className="flex items-center gap-2 px-3 py-2 border-t border-border">
                  <div className="flex-1 min-w-0">
                    <div className="font-medium leading-tight break-words">{p.name}</div>
                    <div className="text-xs mt-0.5 flex items-center gap-2 flex-wrap">
                      <span className="text-muted-foreground">{rp(p.price)}</span>
                      <span className={`tabular-nums font-medium ${avail <= 0 ? "text-red-600" : "text-emerald-600"}`}>Stok gudang: {avail}</span>
                    </div>
                  </div>
                  <input data-testid={`refill-qty-${p.id}`} type="number" min="0" value={qty[p.id] || ""} onChange={(e) => setQty({ ...qty, [p.id]: e.target.value })} className="w-20 shrink-0 h-8 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
                </div>
              );
            })}
          </div>
          <DialogFooter><button data-testid="submit-refill-btn" onClick={submit} disabled={submitting} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors disabled:opacity-60 disabled:cursor-not-allowed">{submitting ? "Mengirim..." : "Ajukan ke Gudang"}</button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
