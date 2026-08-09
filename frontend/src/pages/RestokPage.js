import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import api, { apiErr } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { PageHeader, StatusBadge, rp } from "@/components/ui-kit";
import { Plus, Sun, CaretRight } from "@phosphor-icons/react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";

export default function RestokPage() {
  const { isWarehouse } = useAuth();
  const nav = useNavigate();
  const [list, setList] = useState([]);
  const [filter, setFilter] = useState("");
  const [branches, setBranches] = useState([]);
  const [open, setOpen] = useState(false);
  const [branchId, setBranchId] = useState("");
  const [prefill, setPrefill] = useState(null);
  const [qty, setQty] = useState({});
  const [note, setNote] = useState("");
  const [search, setSearch] = useState("");
  const [pmin, setPmin] = useState("");
  const [pmax, setPmax] = useState("");
  const [onlyFilled, setOnlyFilled] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = () => api.get("/restocks", { params: filter ? { status: filter } : {} }).then((r) => setList(r.data));
  useEffect(() => { load(); }, [filter]);
  useEffect(() => { if (isWarehouse) api.get("/branches").then((r) => setBranches(r.data)); }, [isWarehouse]);

  const openNew = () => { setBranchId(""); setPrefill(null); setQty({}); setNote(""); setSearch(""); setPmin(""); setPmax(""); setOnlyFilled(false); setOpen(true); };

  const pickBranch = async (bid) => {
    setBranchId(bid); setPrefill(null); setQty({});
    if (!bid) return;
    try { const r = await api.get(`/restocks/prefill/${bid}`); setPrefill(r.data); }
    catch (e) { toast.error(apiErr(e)); }
  };

  const submit = async () => {
    const items = Object.entries(qty).filter(([, v]) => Number(v) > 0).map(([product_id, v]) => ({ product_id, shipped_qty: Number(v) }));
    if (!branchId) return toast.error("Pilih cabang dulu");
    if (items.length === 0) return toast.error("Isi minimal 1 Qty Kirim");
    setSaving(true);
    try {
      await api.post("/restocks", { branch_id: branchId, note, items });
      toast.success("Restok dikirim untuk serah terima ke cabang");
      setOpen(false); load();
    } catch (e) { toast.error(apiErr(e)); } finally { setSaving(false); }
  };

  const filters = [["", "Semua"], ["shipped", "Serah Terima"], ["disputed", "Perlu Adjust"], ["completed", "Selesai"]];
  const rows = (prefill?.products || [])
    .filter((p) => p.name.toLowerCase().includes(search.toLowerCase())
      && (pmin === "" || (p.price || 0) >= Number(pmin))
      && (pmax === "" || (p.price || 0) <= Number(pmax))
      && (!onlyFilled || Number(qty[p.product_id] || 0) > 0));

  return (
    <div>
      <PageHeader title="Restok Pagi" subtitle={isWarehouse ? "Kirim stok pajangan pagi ke cabang. Cabang tinggal konfirmasi terima — tanpa perlu request." : "Konfirmasi barang restok pagi yang dikirim gudang."}
        action={isWarehouse && <button data-testid="new-restock-btn" onClick={openNew} className="h-10 px-4 rounded-md bg-primary text-white font-semibold flex items-center gap-2 hover:bg-[hsl(352,72%,38%)] transition-colors"><Plus size={18} weight="bold" /> Restok Baru</button>} />

      <div className="flex flex-wrap gap-2 mb-4">
        {filters.map(([v, l]) => (
          <button key={v} onClick={() => setFilter(v)} data-testid={`restock-filter-${v || "all"}`} className={`h-9 px-3 rounded-md text-sm font-medium transition-colors ${filter === v ? "bg-primary text-white" : "bg-white border border-border text-slate-600 hover:bg-slate-50"}`}>{l}</button>
        ))}
      </div>

      <div className="space-y-3">
        {list.map((r) => (
          <button key={r.id} onClick={() => nav(`/restock/${r.id}`)} data-testid={`restock-${r.id}`} className="w-full text-left bg-white border border-border rounded-md p-4 hover:shadow-sm hover:-translate-y-[1px] transition-transform flex items-center gap-4">
            <span className="h-10 w-10 rounded-md bg-amber-50 text-amber-600 flex items-center justify-center shrink-0"><Sun size={20} weight="bold" /></span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap"><span className="font-semibold">{r.branch_name}</span><StatusBadge status={r.status} /></div>
              <div className="text-xs text-muted-foreground mt-0.5">{r.items.length} barang • dikirim {r.created_by} • {new Date(r.created_at).toLocaleString("id-ID")}</div>
            </div>
            <CaretRight size={18} className="text-muted-foreground shrink-0" />
          </button>
        ))}
        {list.length === 0 && <div className="text-center text-muted-foreground py-16 bg-white border border-border rounded-md">Belum ada restok.</div>}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl w-[95vw] grid-cols-[minmax(0,1fr)]">
          <DialogHeader><DialogTitle>Restok Pagi Baru</DialogTitle></DialogHeader>
          <div className="grid sm:grid-cols-2 gap-3">
            <div><label className="text-sm font-medium">Cabang Tujuan</label>
              <select data-testid="restock-branch-select" value={branchId} onChange={(e) => pickBranch(e.target.value)} className="mt-1 w-full h-10 px-3 rounded-md border border-input bg-white focus:ring-2 focus:ring-primary focus:outline-none">
                <option value="">-- Pilih Cabang --</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
            <div><label className="text-sm font-medium">Catatan (opsional)</label><input value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full h-10 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></div>
          </div>

          {prefill && (
            <>
              <div className="flex flex-wrap gap-2 items-center">
                <input data-testid="restock-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari produk..." className="flex-1 min-w-[140px] h-9 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
                <input data-testid="restock-price-min" type="number" min="0" value={pmin} onChange={(e) => setPmin(e.target.value)} placeholder="Harga min" className="w-28 h-9 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
                <input data-testid="restock-price-max" type="number" min="0" value={pmax} onChange={(e) => setPmax(e.target.value)} placeholder="Harga max" className="w-28 h-9 px-3 rounded-md border border-input focus:ring-2 focus:ring-primary focus:outline-none" />
                <label className="flex items-center gap-1.5 text-sm cursor-pointer whitespace-nowrap"><input data-testid="restock-only-filled" type="checkbox" checked={onlyFilled} onChange={(e) => setOnlyFilled(e.target.checked)} /> Hanya yang diisi</label>
              </div>
              <p className="text-xs text-muted-foreground">Sisa stok semalam diambil dari closing terakhir cabang{prefill.last_closing_date ? ` (${prefill.last_closing_date})` : " (belum ada closing)"}.</p>
              <div className="max-h-80 overflow-auto border border-border rounded-md min-w-0 w-full">
                <table className="w-full text-sm min-w-[360px]">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500 sticky top-0"><tr><th className="text-left px-3 py-2">Produk</th><th className="text-right px-3 py-2 w-28">Sisa Semalam</th><th className="text-right px-3 py-2 w-28">Qty Kirim</th></tr></thead>
                  <tbody>
                    {rows.map((p) => (
                      <tr key={p.product_id} className="border-t border-border">
                        <td className="px-3 py-1.5">{p.name}<span className="text-xs text-muted-foreground ml-1">· {rp(p.price)}</span></td>
                        <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{p.last_closing_qty}</td>
                        <td className="px-3 py-1.5 text-right"><input data-testid={`restock-qty-${p.product_id}`} type="number" min="0" value={qty[p.product_id] || ""} onChange={(e) => setQty({ ...qty, [p.product_id]: e.target.value })} className="w-24 h-8 px-2 text-right rounded border border-input focus:ring-2 focus:ring-primary focus:outline-none" /></td>
                      </tr>
                    ))}
                    {rows.length === 0 && <tr><td colSpan={3} className="px-3 py-8 text-center text-muted-foreground">Tidak ada produk sesuai filter.</td></tr>}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <DialogFooter><button data-testid="submit-restock-btn" onClick={submit} disabled={saving || !prefill} className="h-10 px-5 rounded-md bg-primary text-white font-semibold hover:bg-[hsl(352,72%,38%)] transition-colors disabled:opacity-60">{saving ? "Mengirim..." : "Kirim ke Cabang"}</button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
