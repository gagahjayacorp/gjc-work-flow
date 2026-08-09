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
  const [pmin, setPmin] = useState("");
  const [pmax, setPmax] = useState("");
  const [filter, setFilter] = useState("");

  const load = () => api.get("/refills", { params: filter ? { status: filter } : {} }).then((r) => setList(r.data));
  useEffect(() => { load(); }, [filter]);
  useEffect(() => { if (!isWarehouse) api.get("/products").then((r) => setProducts(r.data)); }, [isWarehouse]);

  const submit = async () => {
    const items = Object.entries(qty).filter(([, v]) => Number(v) > 0).map(([product_id, v]) => ({ product_id, requested_qty: Number(v) }));
    if (items.length === 0) return toast.error("Isi minimal 1 barang");
    try {
      await api.post("/refills", { note, items });
      toast.success("Request refill diajukan ke gudang");
      setOpen(false); setNote(""); setQty({}); load();
    } catch (e) { toast.error(apiErr(e)); }
  };

  const filteredProducts = products
    .filter((p) => p.name.toLowerCase().includes(search.toLowerCase())
      && (pmin === "" || (p.price || 0) >= Number(pmin))
      && (pmax === "" || (p.price || 0) <= Number(pmax)))
    .sort((a, b) => a.name.localeCompare(b.name));
  const filters = [["", "Semua"], ["pending", "Menunggu"], ["shipped", "Serah Terima"], ["disputed", "Perlu Adjust"], ["completed", "Selesai"]];

  return (
    <div>
      <PageHeader title="Refill / Serah Terima" subtitle={isWarehouse ? "Proses request refill dari cabang & serah terima barang." : "Ajukan refill barang dari gudang & terima barang."}
        action={!isWarehouse && <button data-testid="new-refill-btn" onClick={() => setOpen(true)} className="h-10 px-4 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(352,72%,38%)] transition-colors"><Plus size={18} weight="bold" /> Ajukan Refill</button>} />

      <div className="flex flex-wrap gap-2 mb-4">
        {filters.map(([v, l]) => (
          <button key={v} onClick={() => setFilter(v)} data-testid={`filter-${v || "all"}`} className={`h-9 px-3 rounded-md text-sm font-medium transition-colors ${filter === v ? "bg-primary text-white" : "bg-white border border-border text-slate-600 hover:bg-slate-50"}`}>{l}</button>
        ))}
      </div>

      <div className="space-y-3">
        {list.map((r) => (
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
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl w-[95vw] grid-cols-[minmax(0,1fr)]">
          <DialogHeader><DialogTitle>Ajukan Refill</DialogTitle></DialogHeader>
          <div><label className="text-sm font-medium">Catatan (opsional)</label><input value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari produk..." className="w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
          <div className="flex gap-2">
            <input data-testid="refill-price-min" type="number" min="0" value={pmin} onChange={(e) => setPmin(e.target.value)} placeholder="Harga jual min" className="flex-1 min-w-0 h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
            <input data-testid="refill-price-max" type="number" min="0" value={pmax} onChange={(e) => setPmax(e.target.value)} placeholder="Harga jual max" className="flex-1 min-w-0 h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
          </div>
          <div className="max-h-72 overflow-auto border border-border rounded-md min-w-0 w-full">
            <table className="w-full text-sm min-w-[320px]">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 sticky top-0"><tr><th className="text-left px-3 py-2">Produk</th><th className="text-right px-3 py-2 w-28">Qty Minta</th></tr></thead>
              <tbody>
                {filteredProducts.map((p) => (
                  <tr key={p.id} className="border-t border-border">
                    <td className="px-3 py-1.5">{p.name}<span className="text-xs text-muted-foreground ml-1">· {rp(p.price)}</span></td>
                    <td className="px-3 py-1.5 text-right"><input data-testid={`refill-qty-${p.id}`} type="number" min="0" value={qty[p.id] || ""} onChange={(e) => setQty({ ...qty, [p.id]: e.target.value })} className="w-24 h-8 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <DialogFooter><button data-testid="submit-refill-btn" onClick={submit} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors">Ajukan ke Gudang</button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
